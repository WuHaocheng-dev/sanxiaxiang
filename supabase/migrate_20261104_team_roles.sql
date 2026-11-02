-- ============================================================================
-- 2026-11-04 队伍权限体系重建（队长 / 副队长 / 队员 + 入队审批 + 转让 + 解散）
-- ----------------------------------------------------------------------------
-- 要解决的实测问题：
--   ① 「设为副队」点了必报错 —— role 的 CHECK 只允许 leader/member，'co_leader' 写不进去。
--   ② 队长无法转让 —— 队长想毕业/换人时，队伍直接变成"没人管"，成员只能各自退队。
--   ③ 入队无需审批 —— 队伍是熟人协作单元（8~15 人），陌生人直接占坑且无法拒绝。
--   ④ 队内公告无处可放 —— 集合时间、装备清单只能靠群聊，换个人就断档。
--   ⑤ 任何人可绕过前端直接往 team_members 插自己（RLS 只校验 user_id=auth.uid()），
--      审批形同虚设，必须收回 INSERT 权限改走 RPC。
--
-- 权限模型（单一事实来源）：
--   leader     队长   teams.creator_id 唯一持有；转让=事务换人；可解散、可移任何人
--   co_leader  副队长 队长任命；可审批入队、可移普通队员；不能罢免其他副队长
--   member     队员   可退出、可看公告与队内联系方式
--   status: pending（待审） / active（在队）
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. 列扩展
-- ---------------------------------------------------------------------------
alter table public.teams add column if not exists join_policy text not null default 'open';
alter table public.teams add column if not exists announcement text;
alter table public.teams add column if not exists skill_needs text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.teams'::regclass and conname = 'teams_join_policy_check'
  ) then
    alter table public.teams
      add constraint teams_join_policy_check check (join_policy in ('open', 'approval'));
  end if;
end $$;

alter table public.team_members add column if not exists status text not null default 'active';
alter table public.team_members add column if not exists note text;
alter table public.team_members add column if not exists decided_at timestamptz;
alter table public.team_members add column if not exists decided_by uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.team_members'::regclass and conname = 'team_members_status_check'
  ) then
    alter table public.team_members
      add constraint team_members_status_check check (status in ('pending', 'active'));
  end if;
end $$;

-- 关键修复①：允许 co_leader
alter table public.team_members drop constraint if exists team_members_role_check;
alter table public.team_members
  add constraint team_members_role_check check (role in ('leader', 'co_leader', 'member'));

create index if not exists team_members_team_status_idx
  on public.team_members (team_id, status);

-- ---------------------------------------------------------------------------
-- 2. 身份判定函数（SECURITY DEFINER：绕过 RLS，避免策略自引用导致无限递归）
-- ---------------------------------------------------------------------------
create or replace function public.is_team_leader(p_team_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.teams t
     where t.id = p_team_id and t.creator_id = auth.uid()
  );
$$;

create or replace function public.is_team_staff(p_team_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
           select 1 from public.teams t
            where t.id = p_team_id and t.creator_id = auth.uid()
         )
      or exists (
           select 1 from public.team_members m
            where m.team_id = p_team_id
              and m.user_id = auth.uid()
              and m.status = 'active'
              and m.role in ('leader', 'co_leader')
         );
$$;

create or replace function public.is_team_member(p_team_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.team_members m
     where m.team_id = p_team_id
       and m.user_id = auth.uid()
       and m.status = 'active'
  );
$$;

grant execute on function public.is_team_leader(bigint) to authenticated, anon;
grant execute on function public.is_team_staff(bigint) to authenticated;
grant execute on function public.is_team_member(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. RLS 收紧
--    待审名单不再对陌生人可见（谁能看：本人 + 队长/副队长）
-- ---------------------------------------------------------------------------
drop policy if exists team_members_select_public on public.team_members;
create policy team_members_select_scoped on public.team_members
  for select using (
    status = 'active'
    or user_id = auth.uid()
    or public.is_team_staff(team_id)
  );

-- 写操作全部走 RPC：直接 UPDATE 会让副队把自己改成 leader
drop policy if exists team_members_update_leader on public.team_members;
drop policy if exists team_members_insert_auth on public.team_members;

revoke insert, update on public.team_members from authenticated, anon;

-- 退出：本人可退；队长/副队可移出（具体谁能移谁由 RPC 二次校验，这里只封边界）
drop policy if exists team_members_delete_self on public.team_members;
create policy team_members_delete_scoped on public.team_members
  for delete using (
    user_id = auth.uid()
    or public.is_team_staff(team_id)
  );

-- teams：读出全部（公开大厅），写入仅队长（公告等敏感字段走 RPC）
drop policy if exists teams_update_leader on public.teams;
create policy teams_update_leader on public.teams
  for update using (
    auth.uid() = creator_id
    or exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role in ('moderator', 'admin')
    )
  );

-- ---------------------------------------------------------------------------
-- 4. RPC：加入 / 审批 / 角色 / 转让 / 退出 / 解散 / 改资料
-- ---------------------------------------------------------------------------
create or replace function public.team_join(p_team_id bigint, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_team public.teams;
  v_count int;
  v_existing public.team_members;
  v_status text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'NEED_AUTH', 'message', '登录后才能加入队伍');
  end if;

  select * into v_team from public.teams where id = p_team_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '队伍不存在或已解散');
  end if;
  if v_team.status = 'closed' then
    return jsonb_build_object('ok', false, 'code', 'CLOSED', 'message', '这支队伍已结项，暂不接收新成员');
  end if;

  select * into v_existing
    from public.team_members where team_id = p_team_id and user_id = v_uid;

  if found and v_existing.status = 'active' then
    return jsonb_build_object('ok', true, 'status', 'active', 'message', '你已经在这支队伍里了');
  end if;
  if found and v_existing.status = 'pending' then
    return jsonb_build_object('ok', true, 'status', 'pending', 'message', '申请已提交，等队长确认');
  end if;

  select count(*) into v_count
    from public.team_members where team_id = p_team_id and status = 'active';
  if v_count >= coalesce(v_team.max_members, 12) then
    return jsonb_build_object('ok', false, 'code', 'FULL', 'message', '队伍已满员，可以私信队长问问有没有空位');
  end if;

  v_status := case when v_team.join_policy = 'approval' then 'pending' else 'active' end;

  insert into public.team_members (team_id, user_id, role, status, note)
  values (p_team_id, v_uid, 'member', v_status, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (team_id, user_id) do update
    set status = excluded.status,
        note = excluded.note,
        role = 'member';

  -- 满员后自动改状态，避免大厅还显示"招募中"却进不来
  if v_status = 'active' then
    update public.teams
       set status = 'full'
     where id = p_team_id
       and v_count + 1 >= coalesce(max_members, 12)
       and status in ('forming', 'active');
  end if;

  return jsonb_build_object(
    'ok', true,
    'status', v_status,
    'message', case when v_status = 'pending'
                    then '申请已提交，队长确认后你就能进队'
                    else '已加入队伍，队长可以在成员列表看到你' end
  );
end;
$$;

create or replace function public.team_review_join(p_member_id bigint, p_approve boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_m public.team_members;
  v_team public.teams;
  v_count int;
begin
  select * into v_m from public.team_members where id = p_member_id;
  if not found then
    return jsonb_build_object('ok', false, 'message', '这条申请不存在或已处理');
  end if;
  if v_m.status <> 'pending' then
    return jsonb_build_object('ok', false, 'message', '这条申请已经处理过了');
  end if;

  select * into v_team from public.teams where id = v_m.team_id;
  if not public.is_team_staff(v_m.team_id) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '只有队长和副队长能审批入队申请');
  end if;

  if not p_approve then
    delete from public.team_members where id = p_member_id;
    return jsonb_build_object('ok', true, 'status', 'rejected', 'message', '已拒绝该申请');
  end if;

  select count(*) into v_count
    from public.team_members
   where team_id = v_m.team_id and status = 'active';
  if v_count >= coalesce(v_team.max_members, 12) then
    return jsonb_build_object('ok', false, 'code', 'FULL', 'message', '队伍已满员，先移出一位再通过申请');
  end if;

  update public.team_members
     set status = 'active', decided_at = now(), decided_by = auth.uid()
   where id = p_member_id;

  if v_count + 1 >= coalesce(v_team.max_members, 12) then
    update public.teams set status = 'full' where id = v_m.team_id;
  end if;

  return jsonb_build_object('ok', true, 'status', 'active', 'message', '已通过，对方现在能看到队内信息');
end;
$$;

create or replace function public.team_set_member_role(
  p_team_id bigint, p_user_id uuid, p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_role not in ('co_leader', 'member') then
    return jsonb_build_object('ok', false, 'message', '只能设为副队长或队员（队长需走转让）');
  end if;
  if not public.is_team_leader(p_team_id) then
    if public.is_team_staff(p_team_id) then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '只有队长能调整队内职务');
    end if;
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '你不是这支队伍的队长');
  end if;
  if p_user_id = auth.uid() then
    return jsonb_build_object('ok', false, 'message', '不能改自己的职务；要把队长交给别人请用「转让队长」');
  end if;

  update public.team_members
     set role = p_role
   where team_id = p_team_id and user_id = p_user_id and status = 'active';

  if not found then
    return jsonb_build_object('ok', false, 'message', '这位同学不在队里，可能已经退出了');
  end if;
  return jsonb_build_object('ok', true, 'message', case when p_role = 'co_leader' then '已设为副队长' else '已取消副队长' end);
end;
$$;

create or replace function public.team_transfer_leader(p_team_id bigint, p_new_leader uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_team_leader(p_team_id) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '只有队长能转让队长');
  end if;
  if p_new_leader = auth.uid() then
    return jsonb_build_object('ok', false, 'message', '你已经是队长了');
  end if;
  if not exists (
    select 1 from public.team_members
     where team_id = p_team_id and user_id = p_new_leader and status = 'active'
  ) then
    return jsonb_build_object('ok', false, 'message', '对方不在队里，先让他加入再转让');
  end if;

  -- 顺序很关键：先把 creator_id 换过去，才允许新队长接手后续管理
  update public.teams
     set creator_id = p_new_leader, updated_at = now()
   where id = p_team_id and creator_id = auth.uid();

  update public.team_members
     set role = 'member'
   where team_id = p_team_id and user_id = auth.uid();

  update public.team_members
     set role = 'leader'
   where team_id = p_team_id and user_id = p_new_leader;

  return jsonb_build_object('ok', true, 'message', '队长已转让，你现在是普通队员');
end;
$$;

create or replace function public.team_remove_member(p_team_id bigint, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_target_role text;
  v_is_leader boolean := public.is_team_leader(p_team_id);
begin
  if p_user_id = auth.uid() then
    return jsonb_build_object('ok', false, 'message', '退出队伍请用「退出」按钮');
  end if;
  if not public.is_team_staff(p_team_id) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '只有队长和副队长能移出成员');
  end if;

  select role into v_target_role
    from public.team_members
   where team_id = p_team_id and user_id = p_user_id and status = 'active';

  if v_target_role is null then
    return jsonb_build_object('ok', false, 'message', '这位同学不在队里');
  end if;
  if v_target_role = 'leader' then
    return jsonb_build_object('ok', false, 'message', '不能移出队长，请先转让队长');
  end if;
  -- 副队长只能移普通队员，防止两个副队互相踢人
  if not v_is_leader and v_target_role = 'co_leader' then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '副队长不能移出其他副队长');
  end if;

  delete from public.team_members
   where team_id = p_team_id and user_id = p_user_id;
  return jsonb_build_object('ok', true, 'message', '已移出队伍');
end;
$$;

create or replace function public.team_leave(p_team_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_team_leader(p_team_id) then
    return jsonb_build_object(
      'ok', false, 'code', 'IS_LEADER',
      'message', '你是队长，不能直接退队；请先把队长转让给队友，或解散队伍'
    );
  end if;
  delete from public.team_members
   where team_id = p_team_id and user_id = auth.uid();
  if not found then
    return jsonb_build_object('ok', false, 'message', '你不在队伍里');
  end if;
  -- 有人退出后腾出空位，把 full 改回招募中
  update public.teams set status = 'forming'
   where id = p_team_id and status = 'full';
  return jsonb_build_object('ok', true, 'message', '已退出队伍');
end;
$$;

create or replace function public.team_disband(p_team_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_team_leader(p_team_id) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '只有队长能解散队伍');
  end if;
  delete from public.teams where id = p_team_id and creator_id = auth.uid();
  if not found then
    return jsonb_build_object('ok', false, 'message', '解散失败，队伍可能已被删除');
  end if;
  return jsonb_build_object('ok', true, 'message', '队伍已解散');
end;
$$;

-- 队伍资料与公告：队长改全部；副队长只能改公告与加入方式
create or replace function public.team_update_info(
  p_team_id bigint,
  p_announcement text default null,
  p_join_policy text default null,
  p_name text default null,
  p_description text default null,
  p_themes text[] default null,
  p_max_members int default null,
  p_contact text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_is_leader boolean := public.is_team_leader(p_team_id);
begin
  if not public.is_team_staff(p_team_id) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '只有队内管理成员能修改队伍资料');
  end if;

  if v_is_leader then
    update public.teams set
      announcement = coalesce(p_announcement, announcement),
      join_policy  = coalesce(p_join_policy, join_policy),
      name         = coalesce(nullif(btrim(p_name), ''), name),
      description  = coalesce(p_description, description),
      themes       = coalesce(p_themes, themes),
      max_members  = coalesce(p_max_members, max_members),
      contact      = coalesce(p_contact, contact),
      updated_at   = now()
    where id = p_team_id;
  else
    update public.teams set
      announcement = coalesce(p_announcement, announcement),
      join_policy  = coalesce(p_join_policy, join_policy),
      updated_at   = now()
    where id = p_team_id;
  end if;

  return jsonb_build_object('ok', true, 'message', '已保存');
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'message', '你们学校已经有一支同名队伍了，换个名字试试');
end;
$$;

revoke all on function public.team_join(bigint, text) from public, anon;
revoke all on function public.team_review_join(bigint, boolean) from public, anon;
revoke all on function public.team_set_member_role(bigint, uuid, text) from public, anon;
revoke all on function public.team_transfer_leader(bigint, uuid) from public, anon;
revoke all on function public.team_remove_member(bigint, uuid) from public, anon;
revoke all on function public.team_leave(bigint) from public, anon;
revoke all on function public.team_disband(bigint) from public, anon;
revoke all on function public.team_update_info(bigint, text, text, text, text, text[], int, text) from public, anon;

grant execute on function public.team_join(bigint, text) to authenticated;
grant execute on function public.team_review_join(bigint, boolean) to authenticated;
grant execute on function public.team_set_member_role(bigint, uuid, text) to authenticated;
grant execute on function public.team_transfer_leader(bigint, uuid) to authenticated;
grant execute on function public.team_remove_member(bigint, uuid) to authenticated;
grant execute on function public.team_leave(bigint) to authenticated;
grant execute on function public.team_disband(bigint) to authenticated;
grant execute on function public.team_update_info(bigint, text, text, text, text, text[], int, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. 数据自愈：历史上可能有 teams 里没有 leader 行的队伍
-- ---------------------------------------------------------------------------
insert into public.team_members (team_id, user_id, role, status)
select t.id, t.creator_id, 'leader', 'active'
  from public.teams t
 where t.creator_id is not null
on conflict (team_id, user_id) do update
  set role = 'leader', status = 'active';

commit;
