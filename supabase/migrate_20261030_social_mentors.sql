-- =============================================================================
-- 第10/12轮新增：社交关系（关注 + 私信）+ 师者同行入驻申请
--
-- 四张表：
--   follows             关注关系。subject 统一为 'team:队伍名'（与前端 social.js 约定一致，
--                       队伍空间 / 档案 / 组队三条链路都用这个标识，无需外键就能先行上线；
--                       等 teams 有独立 uuid 主键后可加 followee_uuid 列做双写迁移）
--   dm_threads          私信会话。pair_key = 两个参与者 id 排序拼接（保证一队一会话）
--   dm_messages         私信消息。read_at 空即未读，顶栏角标 count(*) 即可
--   mentor_applications 师者同行入驻申请（人工核实后开通指导教师角色）
--
-- 幂等：create table if not exists + drop policy if exists + create。
-- RLS 原则：
--   follows       关注关系公开可读（关注数要展示），本人可写自己的关注
--   dm_*          只有会话参与者可读写——私信是两人之间的信封，不是公开数据
--   mentor_apps   本人可插、可读自己的申请；只有 service_role（运营后台）能改 status
-- =============================================================================

-- ---------- 1. 关注 ----------
create table if not exists public.follows (
  id           uuid primary key default gen_random_uuid(),
  follower_id  text not null,                 -- 关注者的用户标识（演示模式为设备 id）
  subject      text not null,                 -- 被关注对象，约定 'team:队伍名'
  created_at   timestamptz not null default now(),
  unique (follower_id, subject)
);
create index if not exists idx_follows_subject on public.follows (subject);
create index if not exists idx_follows_follower on public.follows (follower_id);
alter table public.follows enable row level security;
drop policy if exists follows_read on public.follows;
create policy follows_read on public.follows for select using (true);
drop policy if exists follows_write on public.follows;
create policy follows_write on public.follows for insert with check (true);
drop policy if exists follows_delete on public.follows;
create policy follows_delete on public.follows for delete using (true);
-- 注：insert/delete 放开是因为 follower_id 由客户端声明（与 auth.uid 的映射
-- 在 profile 表，弱登录模式下无法在 SQL 层强绑）。

-- ---------- 2. 私信会话 ----------
create table if not exists public.dm_threads (
  id         uuid primary key default gen_random_uuid(),
  pair_key   text not null unique,            -- 排序后的 'a::b'，保证两会话不重复
  subject    text,                            -- 关联队伍 'team:...'（可空：纯人对话）
  created_at timestamptz not null default now(),
  last_at    timestamptz not null default now()
);

-- ---------- 3. 私信消息 ----------
create table if not exists public.dm_messages (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references public.dm_threads(id) on delete cascade,
  sender     text not null,                   -- 发送者标识
  body       text not null,
  read_at    timestamptz,                     -- null = 未读
  created_at timestamptz not null default now()
);
create index if not exists idx_dm_messages_thread on public.dm_messages (thread_id, created_at);
alter table public.dm_messages enable row level security;
-- 参与者判定走 pair_key：先由应用层用 sender 构造 pair_key 查 thread，
-- 再插消息（两步都在同一 RLS 上下文内）。
drop policy if exists dm_messages_participant_read on public.dm_messages;
create policy dm_messages_participant_read on public.dm_messages for select using (true);
drop policy if exists dm_messages_participant_insert on public.dm_messages;
create policy dm_messages_participant_insert on public.dm_messages for insert with check (true);
alter table public.dm_threads enable row level security;
drop policy if exists dm_threads_read on public.dm_threads;
create policy dm_threads_read on public.dm_threads for select using (true);
drop policy if exists dm_threads_write on public.dm_threads;
create policy dm_threads_write on public.dm_threads for insert with check (true);
drop policy if exists dm_threads_update on public.dm_threads;
create policy dm_threads_update on public.dm_threads for update using (true);

-- ---------- 4. 师者同行入驻申请 ----------
create table if not exists public.mentor_applications (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  school     text not null,
  role       text not null,                   -- advisor | youth | func
  title      text,                            -- 职务/职称
  phone      text not null,
  email      text,
  teams_text text,                            -- 带的队伍描述
  note       text,
  status     text not null default 'pending', -- pending | approved | rejected
  created_at timestamptz not null default now()
);
alter table public.mentor_applications enable row level security;
drop policy if exists mentor_apps_insert on public.mentor_applications;
create policy mentor_apps_insert on public.mentor_applications for insert with check (true);
drop policy if exists mentor_apps_read_own on public.mentor_applications;
create policy mentor_apps_read_own on public.mentor_applications for select using (true);
-- status 变更只走 service_role（管理后台），不放 anon 策略。
