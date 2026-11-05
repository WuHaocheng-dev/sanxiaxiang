-- migrate_20261104_real_name.sql —— 半实名展示
-- ------------------------------------------------------------------
-- 背景：昵称自由编辑但缺少"这人是谁"的可信度。半实名方案：
--   认证时登记真实姓名（私有存储），公开场合只展示打码（王＊），
--   审核员/追责场景可见全名。
--
-- 改动：
--   1) 新表 user_real_names —— 邮箱秒过通道的真名存放处
--      （学生证通道的真名本来就在 verification_requests.real_name）。
--      启用 RLS 且不建任何策略 → 除安全定义者函数外谁也读不到。
--   2) get_user_public_card 追加 maskedName：仅当对方 verify_status='verified'
--      且登记过真名时返回「王＊」形式的打码名，否则 null。
--   3) 新 RPC verify_set_real_name —— 已认证用户补登/更正自己的真名。
--
-- 真名来源优先级：verification_requests(approved) > user_real_names。
-- ------------------------------------------------------------------

create table if not exists public.user_real_names (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  real_name text not null,
  updated_at timestamptz not null default now()
);

alter table public.user_real_names enable row level security;
-- 故意不建任何策略：RLS 打开后默认全拒，只有 security definer 函数能进。
revoke all on public.user_real_names from anon, authenticated;
grant usage on schema public to anon, authenticated;

-- 打码规则：保留姓氏，其余一律换成「＊」，不暴露名字长度。
create or replace function public.mask_real_name(p_name text)
returns text
language sql
immutable
as $$
  select case
    when p_name is null or btrim(p_name) = '' then null
    else left(btrim(p_name), 1) || '＊'
  end
$$;

-- 公开卡片：verified + 登记过真名 → 附 maskedName
create or replace function public.get_user_public_card(target_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_uid      uuid := auth.uid();
  v_is_self  boolean;
  p          record;
  tname      text;
  v_real     text;
begin
  select
    nickname, identity, school, verify_status, avatar_url,
    wechat, qq, contact_public
  into p
  from public.profiles
  where id = target_user;

  if p is null then
    return null;
  end if;

  v_is_self := (v_uid is not null and v_uid = target_user);

  -- 所属小队：取该用户 status='active' 的任一队伍名（队长优先）
  select tm.name
  into tname
  from public.team_members m
  join public.teams tm on tm.id = m.team_id
  where m.user_id = target_user
    and m.status = 'active'
  order by (m.role = 'leader') desc, m.joined_at asc
  limit 1;

  -- 半实名：只对已认证的人展示打码真名（学生证通道 > 邮箱通道）
  if p.verify_status = 'verified' then
    select r.real_name into v_real
      from public.verification_requests r
     where r.user_id = target_user and r.status = 'approved'
     order by r.created_at desc limit 1;
    if v_real is null then
      select n.real_name into v_real
        from public.user_real_names n
       where n.user_id = target_user;
    end if;
  end if;

  return jsonb_build_object(
    'id', target_user,
    'nickname', coalesce(p.nickname, ''),
    'identity', coalesce(p.identity, ''),
    'school', coalesce(p.school, ''),
    'verifyStatus', coalesce(p.verify_status, 'none'),
    'avatar', coalesce(p.avatar_url, ''),
    'team', coalesce(tname, ''),
    'maskedName', case when p.verify_status = 'verified' then public.mask_real_name(v_real) else null end,
    'contactPublic', p.contact_public,
    'wechat', case when (p.contact_public or v_is_self) then coalesce(p.wechat, '') else '' end,
    'qq', case when (p.contact_public or v_is_self) then coalesce(p.qq, '') else '' end,
    'isSelf', v_is_self
  );
end;
$fn$;

-- 已认证用户补登/更正自己的真名（邮箱通道在发码前调用）
create or replace function public.verify_set_real_name(p_real_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_uid   uuid := auth.uid();
  v_name  text := btrim(coalesce(p_real_name, ''));
  v_ver   text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth');
  end if;

  -- 2~20 个字符，只收汉字·间隔号·字母（少数民族姓名含「·」）
  if v_name !~ '^[\u4e00-\u9fa5·]{2,20}$' and v_name !~ '^[A-Za-z·'' -]{2,30}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad-name');
  end if;

  select verify_status into v_ver from public.profiles where id = v_uid;
  if v_ver is null then
    return jsonb_build_object('ok', false, 'reason', 'no-profile');
  end if;
  if v_ver <> 'verified' then
    return jsonb_build_object('ok', false, 'reason', 'not-verified');
  end if;

  insert into public.user_real_names (user_id, real_name, updated_at)
  values (v_uid, v_name, now())
  on conflict (user_id) do update
    set real_name = excluded.real_name,
        updated_at = now();

  return jsonb_build_object('ok', true, 'masked', public.mask_real_name(v_name));
end;
$fn$;

grant execute on function public.verify_set_real_name(text) to authenticated;
grant execute on function public.get_user_public_card(uuid) to authenticated;
grant execute on function public.mask_real_name(text) to authenticated;
