-- 2026-11-03 核心故障修复 + 安全加固
--
-- 这份迁移解决的是「功能齐全但用不了」的根因，不是 UI 问题：
--   ① 发帖 409 / 建队 409：bigserial 序列没有跟着种子数据前进（posts 序列停在 3，实际 max(id)=6），
--      每次 insert 都撞主键。种子数据是带显式 id 灌进去的，序列不知道。
--   ② 改不了昵称：profiles 做了列级授权，只给了 username/avatar_url/bio/school，
--      UI 改的是 nickname → permission denied（报错信息还是通用的，前端只能显示「失败」）。
--   ③ 建不了队：teams 缺 themes/pinned/max_members 三列，且 name 上有全局唯一约束，
--      「支教队」这种名字第二次就冲突；建队后也没人写 team_members.role='leader'，所以永远没有队长。
--   ④ 安全：bad_words / posts_rejected_archive 没开 RLS（词库泄露、可被篡改），
--      dm_threads / dm_messages 策略是 true（私信全员可读可改），mentor_applications 泄露手机号邮箱。
--
-- 幂等：全部 if exists / if not exists / drop policy if exists，可重复执行。

-- =============================================================================
-- ① 所有 bigserial 序列归位（用系统目录遍历，不写死表名，以后再建表也不会漏）
-- =============================================================================
do $$
declare
  r record;
  mx bigint;
begin
  for r in
    select c.relname as tbl,
           a.attname as col,
           pg_get_serial_sequence(format('public.%I', c.relname), a.attname) as seq
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid
     where n.nspname = 'public'
       and c.relkind = 'r'
       and a.attnum > 0
       and not a.attisdropped
  loop
    if r.seq is not null then
      execute format('select coalesce(max(%I), 0) from public.%I', r.col, r.tbl) into mx;
      -- 空表也要把序列推到 1，否则首次 insert 拿到 1 之后又撞 1
      execute format(
        'select setval(%L, %s, %L)',
        r.seq,
        greatest(mx, 1),
        case when mx > 0 then 'true' else 'false' end
      );
    end if;
  end loop;
end $$;

-- =============================================================================
-- ② profiles：把「用户该能改的列」全部授权，角色/声望仍然锁死
-- =============================================================================
revoke update on public.profiles from anon;
grant update (username, nickname, avatar_url, bio, school, grade, identity, tags)
  on public.profiles to authenticated;

-- 纵深防御：即使哪天有人把表级 update 授回去，也不允许自己改 role / reputation
create or replace function public.profiles_guard_privileged()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- service_role / 后台任务（无 auth.uid()）直接放行
  if auth.uid() is null then
    return new;
  end if;
  if new.role is distinct from old.role
     or new.reputation is distinct from old.reputation then
    -- 只有现任 admin 可以动这两列
    if not exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role = 'admin'
    ) then
      raise exception '不允许修改角色或声望';
    end if;
  end if;
  return new;
end
$function$;

drop trigger if exists trg_profiles_guard on public.profiles;
create trigger trg_profiles_guard
  before update on public.profiles
  for each row execute function public.profiles_guard_privileged();

-- =============================================================================
-- ③ teams：补齐前端要用的列，去掉会误伤的全局队名唯一约束
-- =============================================================================
alter table public.teams add column if not exists themes text[] not null default '{}';
alter table public.teams add column if not exists pinned boolean not null default false;
alter table public.teams add column if not exists max_members integer not null default 12;
alter table public.teams add column if not exists leader_title text;

-- 队名全局唯一是反人性的：「支教队」每年几百支。改为同校同名才算重复。
alter table public.teams drop constraint if exists teams_name_key;
create unique index if not exists teams_name_school_uniq
  on public.teams (lower(name), lower(coalesce(school, '')));

-- 建队即入队，且身份是队长 —— 之前完全没人写这条，所以「队伍里没有队长」
create or replace function public.teams_add_creator_as_leader()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.team_members (team_id, user_id, role)
  values (new.id, new.creator_id, 'leader')
  on conflict (team_id, user_id) do update set role = 'leader';
  return new;
end
$function$;

drop trigger if exists trg_teams_add_leader on public.teams;
create trigger trg_teams_add_leader
  after insert on public.teams
  for each row execute function public.teams_add_creator_as_leader();

-- 存量队伍：创建人补成队长（没有成员记录的补一条）
insert into public.team_members (team_id, user_id, role)
select t.id, t.creator_id, 'leader'
  from public.teams t
  left join public.team_members m on m.team_id = t.id and m.user_id = t.creator_id
 where m.id is null
on conflict (team_id, user_id) do nothing;

update public.team_members m
   set role = 'leader'
  from public.teams t
 where t.id = m.team_id and m.user_id = t.creator_id and m.role <> 'leader';

-- 队长可以调整队内角色（副队长 / 移出），其他人不行
drop policy if exists team_members_update_leader on public.team_members;
create policy team_members_update_leader on public.team_members
  for update
  using (exists (
    select 1 from public.teams t
     where t.id = team_members.team_id and t.creator_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.teams t
     where t.id = team_members.team_id and t.creator_id = auth.uid()
  ));

-- 队名/简介等长度兜底，避免 10 万字刷屏
alter table public.teams drop constraint if exists teams_name_len;
alter table public.teams add constraint teams_name_len
  check (char_length(name) between 2 and 40);
alter table public.teams drop constraint if exists teams_desc_len;
alter table public.teams add constraint teams_desc_len
  check (description is null or char_length(description) <= 2000);

-- =============================================================================
-- ④ 安全：锁掉没有任何策略却对 anon 开放的内部表
-- =============================================================================
-- bad_words：敏感词库。可读等于把审核规则送给刷帖的人；可写等于能自删词条。
alter table public.bad_words enable row level security;
revoke all on public.bad_words from anon, authenticated;

-- 被驳回内容归档：里面是用户原文，不该被匿名枚举
alter table public.posts_rejected_archive enable row level security;
revoke all on public.posts_rejected_archive from anon, authenticated;

-- =============================================================================
-- ⑤ 私信：原策略是 using(true) —— 任何人（含未登录）能读全部私信、改任意会话
--    当前前端私信走本地存储，远端表未启用，所以直接收回到 service_role，
--    将来要做真私信时按 thread 参与者重新设计，而不是回到 true。
-- =============================================================================
drop policy if exists dm_threads_read on public.dm_threads;
drop policy if exists dm_threads_write on public.dm_threads;
drop policy if exists dm_threads_update on public.dm_threads;
drop policy if exists dm_messages_participant_read on public.dm_messages;
drop policy if exists dm_messages_participant_insert on public.dm_messages;
revoke all on public.dm_threads, public.dm_messages from anon, authenticated;

-- =============================================================================
-- ⑥ 导师入驻申请：含手机号/邮箱，原来 select using(true) 可被匿名全量拉走
--    申请表本身仍允许匿名提交（这是获客入口），但读只留给后台。
-- =============================================================================
drop policy if exists mentor_apps_read_own on public.mentor_applications;
revoke select on public.mentor_applications from anon, authenticated;

-- =============================================================================
-- ⑦ 关注关系：允许伪造 follower_id（冒充别人关注）
-- =============================================================================
drop policy if exists follows_read on public.follows;
drop policy if exists follows_write on public.follows;
drop policy if exists follows_delete on public.follows;
drop policy if exists follows_read_all on public.follows;
drop policy if exists follows_write_self on public.follows;
drop policy if exists follows_delete_self on public.follows;
create policy follows_read_all on public.follows for select using (true);
create policy follows_write_self on public.follows for insert to authenticated
  with check (follower_id = auth.uid()::text);
create policy follows_delete_self on public.follows for delete to authenticated
  using (follower_id = auth.uid()::text);

-- =============================================================================
-- ⑧ Storage：两个桶都没限制体积和类型，可传 1GB 文件当图床
-- =============================================================================
update storage.buckets
   set file_size_limit = 52428800, -- 50MB（视频要留余量）
       allowed_mime_types = array[
         'image/jpeg','image/png','image/webp','image/gif',
         'video/mp4','video/quicktime','video/webm'
       ]
 where id in ('media', 'post-images');

-- =============================================================================
-- ⑨ 校验输出（执行后肉眼确认）
-- =============================================================================
select 'posts' as t, last_value as seq_value, (select max(id) from public.posts) as max_id from public.posts_id_seq
union all
select 'teams', last_value, (select max(id) from public.teams) from public.teams_id_seq;

-- =============================================================================
-- ⑩ 敏感词过滤函数改为 SECURITY DEFINER
--    上一步把 bad_words 收回给 service_role 之后，触发器是以发帖人身份跑的，
--    于是发帖直接 permission denied。词库必须对用户不可读，但校验要照跑，
--    唯一解法是让这个函数以定义者身份执行（并且固定 search_path 防注入）。
-- =============================================================================
create or replace function public.filter_bad_words()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare src_text text;
begin
  -- to_jsonb(new) 取字段：posts 有 title/content，post_replies 只有 content，
  -- 缺失的键返回 NULL，coalesce 兜底，单一函数兼容两张表
  src_text := lower(coalesce(to_jsonb(new)->>'title', '') || coalesce(to_jsonb(new)->>'content', ''));
  if exists (
    select 1 from public.bad_words
    where level = 'block'
      and position(word in src_text) > 0
  ) then
    raise exception '内容包含违规词';
  end if;
  return new;
end $function$;

-- =============================================================================
-- ⑪ profiles.identity 的 CHECK 约束与产品对齐
--    库里只认 student/teacher/leader/other，UI 发的是「本科生/指导教师/…」，
--    完善资料和编辑资料保存身份永远失败（还被前端吞了）。
--    身份仅用于展示，不参与权限，所以直接扩成 UI 的中文枚举 + 兼容旧英文值。
-- =============================================================================
alter table public.profiles drop constraint if exists profiles_identity_check;
alter table public.profiles add constraint profiles_identity_check
  check (identity is null or identity = any (array[
    '本科生','研究生','指导教师','团队负责人','社会人士','其他',
    'student','teacher','leader','other'
  ]));
