-- ============================================================================
-- 三下乡平台 · 完整建库脚本（干净版，一次跑通）
-- 项目：yinghuo-website (your-supabase-project-ref)
-- 生成时间：2026-10-30
-- ============================================================================

set client_min_messages to warning;

-- 0. 扩展和基础函数 ---------------------------------------------------------
create extension if not exists "pgcrypto";

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- 1. profiles 用户表 --------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text not null unique check (char_length(username) between 2 and 24),
  avatar_url    text,
  bio           text check (char_length(bio) <= 200),
  role          text not null default 'guest'
                check (role in ('guest','certified','leader','moderator','admin')),
  reputation    integer not null default 0,
  school        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- 2. posts 帖子表 -----------------------------------------------------------
create table if not exists public.posts (
  id            bigserial primary key,
  author_id     uuid not null references public.profiles(id) on delete cascade,
  title         text not null check (char_length(title) between 2 and 100),
  content       text not null,
  category      text not null default 'general'
                check (category in ('general','practice','question','sharing','notice')),
  images        jsonb default '[]'::jsonb,
  likes         integer not null default 0,
  views         integer not null default 0,
  status        text not null default 'pending'
                check (status in ('pending','approved','rejected')),
  review_note   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_posts_author on public.posts(author_id);
create index if not exists idx_posts_status on public.posts(status);
create index if not exists idx_posts_created on public.posts(created_at desc);

create trigger set_updated_at before update on public.posts
  for each row execute function public.set_updated_at();

-- 3. comments 评论表 --------------------------------------------------------
create table if not exists public.comments (
  id            bigserial primary key,
  post_id       bigint not null references public.posts(id) on delete cascade,
  author_id     uuid not null references public.profiles(id) on delete cascade,
  content       text not null check (char_length(content) between 1 and 500),
  parent_id     bigint references public.comments(id) on delete cascade,
  created_at    timestamptz not null default now()
);

create index if not exists idx_comments_post on public.comments(post_id);
create index if not exists idx_comments_author on public.comments(author_id);

-- 4. practices 实践档案表 ---------------------------------------------------
create table if not exists public.practices (
  id            bigserial primary key,
  author_id     uuid not null references public.profiles(id) on delete cascade,
  team_name     text not null check (char_length(team_name) between 2 and 100),
  title         text not null check (char_length(title) between 2 and 200),
  summary       text,
  content       text,
  location      text,
  start_date    date,
  end_date      date,
  members       integer default 0,
  cover         text,
  images        jsonb default '[]'::jsonb,
  status        text not null default 'pending'
                check (status in ('pending','approved','rejected')),
  review_note   text,
  demand_id     bigint,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_practices_author on public.practices(author_id);
create index if not exists idx_practices_status on public.practices(status);

create trigger set_updated_at before update on public.practices
  for each row execute function public.set_updated_at();

-- 5. demands 需求对接表 ------------------------------------------------------
create table if not exists public.demands (
  id            bigserial primary key,
  title         text not null check (char_length(title) between 2 and 100),
  description   text not null,
  location      text,
  contact_name  text,
  contact_phone text,
  contact_wechat text,
  organization  text,
  category      text not null default 'help'
                check (category in ('help','promotion','cooperation','other')),
  status        text not null default 'open'
                check (status in ('open','matched','closed')),
  claims        integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_demands_status on public.demands(status);

create trigger set_updated_at before update on public.demands
  for each row execute function public.set_updated_at();

-- 6. audit_logs 审核日志表 --------------------------------------------------
create table if not exists public.audit_logs (
  id            bigserial primary key,
  admin_id      uuid references public.profiles(id) on delete set null,
  target_type   text not null check (target_type in ('post','practice','comment','user')),
  target_id     bigint not null,
  action        text not null check (action in ('approve','reject','delete','warn')),
  note          text,
  created_at    timestamptz not null default now()
);

create index if not exists idx_audit_target on public.audit_logs(target_type, target_id);

-- 7. notifications 通知表 ----------------------------------------------------
create table if not exists public.notifications (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  title         text not null,
  content       text,
  is_read       boolean not null default false,
  type          text not null default 'system'
                check (type in ('system','comment','like','mention','review')),
  created_at    timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications(user_id, is_read);

-- 8. RLS 行级安全策略 --------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.practices enable row level security;
alter table public.demands enable row level security;
alter table public.notifications enable row level security;

-- profiles: 公开读，自己写
create policy "profiles_select_all" on public.profiles for select using (true);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id);

-- posts: 已批准的公开读，作者可写
create policy "posts_select_approved" on public.posts for select
  using (status = 'approved' or auth.uid() = author_id);
create policy "posts_insert_own" on public.posts for insert with check (auth.uid() = author_id);

-- comments: 公开读，登录可写
create policy "comments_select_all" on public.comments for select using (true);
create policy "comments_insert_auth" on public.comments for insert with check (auth.uid() = author_id);

-- practices: 已批准的公开读，作者可写
create policy "practices_select_approved" on public.practices for select
  using (status = 'approved' or auth.uid() = author_id);
create policy "practices_insert_own" on public.practices for insert with check (auth.uid() = author_id);

-- demands: 公开读
create policy "demands_select_all" on public.demands for select using (true);

-- notifications: 只读自己的
create policy "notifications_select_own" on public.notifications for select using (auth.uid() = user_id);

-- 9. 自检：列出所有表 --------------------------------------------------------
select '✅ 建库完成' as status, count(*) as table_count
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE';
