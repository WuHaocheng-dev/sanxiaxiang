-- =============================================================================
-- 三下乡全国大学生实践交流平台 · 数据库 Schema（v0.2，含队伍/关注/通知/举报等）
-- 目标库：Supabase PostgreSQL（免费层）
-- 执行方式：Supabase Dashboard → SQL Editor → New query → 整段粘贴 → Run
-- 作者：架构与安全组    最后更新：2026-10-28
-- 说明：本脚本以 IF NOT EXISTS 为主；重复执行不会清空已有数据。
--       若已按 v0.1 跑过，请见文件末尾"增量迁移"段。
-- =============================================================================

-- 0. 扩展与公共工具函数 -------------------------------------------------------
create extension if not exists "pgcrypto";

-- updated_at 自动维护触发器函数
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- =============================================================================
-- 1. profiles：用户资料（与 auth.users 一对一）
--    role 五级：guest 游客 / certified 认证学生 / leader 队伍负责人
--               moderator 版主 / admin 平台管理员
-- =============================================================================
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text not null unique check (char_length(username) between 2 and 24),
  avatar_url    text,
  bio           text check (char_length(bio) <= 200),
  role          text not null default 'guest'
                check (role in ('guest','certified','leader','moderator','admin')),
  reputation    integer not null default 0,           -- 信誉分
  school        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- 新用户注册自动建行
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username)
  values (new.id,
    coalesce(new.raw_user_meta_data ->> 'username', '同学_' || substr(new.id::text,1,6)));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
-- 2. posts：实践动态 / 论坛主帖
--    season：apply 申报季 / practice 实践季 / achievement 成果季 / showcase 展示季
-- =============================================================================
create table if not exists public.posts (
  id            bigserial primary key,
  title         text not null check (char_length(title) between 4 and 100),
  content       text not null check (char_length(content) between 1 and 20000),
  category      text not null check (category in ('article','gallery','forum','resource')),
  theme         text check (theme in ('支教','调研','助农','红色寻访','其他')),
  season        text check (season in ('apply','practice','achievement','showcase')),
  status        text not null default 'pending'
                check (status in ('draft','pending','published','rejected')),
  is_pinned     boolean not null default false,
  author_id     uuid not null references public.profiles(id) on delete cascade,
  likes_count   integer not null default 0 check (likes_count >= 0),
  idempotency_key uuid not null default gen_random_uuid() unique,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_posts_created_at on public.posts (created_at desc);
create index if not exists idx_posts_status     on public.posts (status);
create index if not exists idx_posts_author_id   on public.posts (author_id);
create index if not exists idx_posts_category    on public.posts (category, created_at desc);
create index if not exists idx_posts_season      on public.posts (season, created_at desc);
create trigger trg_posts_updated before update on public.posts
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 3. post_replies：回帖
-- =============================================================================
create table if not exists public.post_replies (
  id            bigserial primary key,
  post_id       bigint not null references public.posts(id) on delete cascade,
  author_id     uuid not null references public.profiles(id) on delete cascade,
  content       text not null check (char_length(content) between 1 and 5000),
  created_at    timestamptz not null default now()
);
create index if not exists idx_replies_post_id   on public.post_replies (post_id);
create index if not exists idx_replies_author_id on public.post_replies (author_id);
create index if not exists idx_replies_created_at on public.post_replies (created_at desc);

-- =============================================================================
-- 4. likes：点赞（唯一约束防重复）
-- =============================================================================
create table if not exists public.likes (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  post_id       bigint not null references public.posts(id) on delete cascade,
  created_at    timestamptz not null default now(),
  unique (user_id, post_id)
);
create index if not exists idx_likes_post_id on public.likes (post_id);

create or replace function public.sync_likes_count()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set likes_count = likes_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set likes_count = greatest(likes_count - 1, 0) where id = old.post_id;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists trg_likes_sync on public.likes;
create trigger trg_likes_sync after insert or delete on public.likes
  for each row execute function public.sync_likes_count();

-- =============================================================================
-- 5. resources：资料库条目
--    type：template 模板 / report 报告 / doc 普通文档
-- =============================================================================
create table if not exists public.resources (
  id            bigserial primary key,
  title         text not null check (char_length(title) between 2 and 100),
  description   text check (char_length(description) <= 1000),
  file_url      text not null,
  file_size     bigint check (file_size is null or file_size >= 0),
  category      text not null default 'general'
                check (category in ('general','report','photo','video','doc')),
  type          text not null default 'doc'
                check (type in ('template','report','doc')),
  uploader_id   uuid not null references public.profiles(id) on delete cascade,
  status        text not null default 'pending'
                check (status in ('pending','published','rejected')),
  created_at    timestamptz not null default now()
);
create index if not exists idx_resources_status    on public.resources (status);
create index if not exists idx_resources_uploader  on public.resources (uploader_id);
create index if not exists idx_resources_created_at on public.resources (created_at desc);

-- =============================================================================
-- 6. ai_messages：AI 对话记录
-- =============================================================================
create table if not exists public.ai_messages (
  id            bigserial primary key,
  user_id       uuid references public.profiles(id) on delete set null,
  role          text not null check (role in ('user','assistant')),
  content       text not null check (char_length(content) <= 8000),
  model         text,
  created_at    timestamptz not null default now()
);
create index if not exists idx_ai_messages_user on public.ai_messages (user_id, created_at desc);

-- =============================================================================
-- 7. follows：关注关系
-- =============================================================================
-- 2026-11-01 修正：follows 改为「关注对象 subject 字符串」（团队/需求/人），
--   定义已迁到 supabase/migrate_20261030_social_mentors.sql（由 apply_all 一并执行）。
--   这里保留一段占位说明，避免两份 create table if not exists 打架：
--   旧定义先建表 → 新迁移的 create index on follows(subject) 会报 42703。
create table if not exists public.follows (
  id            bigserial primary key,
  follower_id   uuid not null references public.profiles(id) on delete cascade,
  subject       text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists idx_follows_follower on public.follows (follower_id);

-- =============================================================================
-- 8. favorites：收藏
-- =============================================================================
create table if not exists public.favorites (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  post_id       bigint not null references public.posts(id) on delete cascade,
  created_at    timestamptz not null default now(),
  unique (user_id, post_id)
);
create index if not exists idx_favorites_user on public.favorites (user_id, created_at desc);

-- =============================================================================
-- 9. notifications：站内通知（recipient = user_id）
-- =============================================================================
create table if not exists public.notifications (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  type          text not null check (type in
                ('like','reply','follow','team_invite','report_result','system','badge')),
  title         text not null check (char_length(title) <= 100),
  body          text check (char_length(body) <= 500),
  actor_id      uuid references public.profiles(id) on delete set null,
  post_id       bigint references public.posts(id) on delete set null,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists idx_notifications_user on public.notifications (user_id, read_at, created_at desc);

-- =============================================================================
-- 10. reports：举报
-- =============================================================================
create table if not exists public.reports (
  id            bigserial primary key,
  reporter_id   uuid not null references public.profiles(id) on delete cascade,
  target_type   text not null check (target_type in ('post','reply','resource','user')),
  target_id     text not null,   -- text：'user' 目标是 uuid，bigint 装不下（§21.3 对旧库做类型迁移）
  reason        text not null check (char_length(reason) between 2 and 500),
  status        text not null default 'pending'
                check (status in ('pending','resolved','rejected')),
  resolver_id   uuid references public.profiles(id) on delete set null,
  resolution    text check (char_length(resolution) <= 500),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz
);
create index if not exists idx_reports_status     on public.reports (status);
create index if not exists idx_reports_reporter  on public.reports (reporter_id);
create index if not exists idx_reports_target    on public.reports (target_type, target_id);

-- =============================================================================
-- 11. teams：队伍
-- =============================================================================
create table if not exists public.teams (
  id            bigserial primary key,
  name          text not null unique check (char_length(name) between 2 and 50),
  description   text check (char_length(description) <= 500),
  theme         text,
  region        text,
  creator_id    uuid not null references public.profiles(id) on delete cascade,
  status        text not null default 'forming'
                check (status in ('forming','active','finished')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_teams_creator on public.teams (creator_id);
create index if not exists idx_teams_status  on public.teams (status);
create trigger trg_teams_updated before update on public.teams
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 12. team_members：队伍成员
-- =============================================================================
create table if not exists public.team_members (
  id            bigserial primary key,
  team_id       bigint not null references public.teams(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  role          text not null default 'member' check (role in ('leader','member')),
  joined_at     timestamptz not null default now(),
  unique (team_id, user_id)
);
create index if not exists idx_team_members_team on public.team_members (team_id);
create index if not exists idx_team_members_user on public.team_members (user_id);

-- =============================================================================
-- 13. events：活动日历
-- =============================================================================
create table if not exists public.events (
  id            bigserial primary key,
  title         text not null check (char_length(title) between 2 and 100),
  event_type    text not null default 'other'
                check (event_type in ('launch','training','competition','deadline','other')),
  event_date    timestamptz not null,
  location      text,
  organizer     text,
  description   text check (char_length(description) <= 1000),
  created_at    timestamptz not null default now()
);
create index if not exists idx_events_date on public.events (event_date);

-- =============================================================================
-- 14. badges：徽章定义
-- =============================================================================
create table if not exists public.badges (
  id            serial primary key,
  name          text not null unique check (char_length(name) between 2 and 30),
  description   text check (char_length(description) <= 100),
  icon          text,
  created_at    timestamptz not null default now()
);

-- =============================================================================
-- 15. user_badges：用户获得徽章
-- =============================================================================
create table if not exists public.user_badges (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  badge_id      int not null references public.badges(id) on delete cascade,
  awarded_at    timestamptz not null default now(),
  unique (user_id, badge_id)
);
create index if not exists idx_user_badges_user on public.user_badges (user_id);

-- =============================================================================
-- 16. practices：实践档案（P0 全站核心数据模型，免登录可浏览已发布档案）
-- =============================================================================
create table if not exists public.practices (
  id              bigserial primary key,
  title           text not null check (char_length(title) between 2 and 100),
  school          text not null,
  team_name       text not null,
  theme           text not null check (theme in
                  ('支教','调研','助农','红色寻访','其他')),
  province_code   char(6),                    -- GB/T 2260 行政区划代码，存代码不存中文名
  city_code       char(6),
  county_code     char(6),
  province        text,                       -- 冗余中文名，展示用
  city            text,
  location        text,
  service_target  text,                       -- 服务对象 / 对接村小
  start_date      date,
  end_date        date,
  duration_hours  integer check (duration_hours is null or duration_hours >= 0),
  member_count    integer check (member_count is null or member_count > 0),
  status          text not null default 'pending'
                  check (status in ('pending','published','rejected')),
  cover           text,
  created_by      uuid not null references public.profiles(id) on delete cascade,
  idempotency_key uuid not null default gen_random_uuid() unique,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists idx_practices_status    on public.practices (status);
create index if not exists idx_practices_theme     on public.practices (theme);
create index if not exists idx_practices_province  on public.practices (province_code);
create index if not exists idx_practices_created_at on public.practices (created_at desc);
create trigger trg_practices_updated before update on public.practices
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 16b. practice_outputs：实践产出（教案/问卷/访谈提纲/宣传物料/安全预案/其他）
-- =============================================================================
create table if not exists public.practice_outputs (
  id            bigserial primary key,
  practice_id   bigint not null references public.practices(id) on delete cascade,
  title         text not null check (char_length(title) between 2 and 100),
  type          text not null check (type in
                ('教案','问卷','访谈提纲','宣传物料','安全预案','其他')),
  file_url      text,
  description  text check (char_length(description) <= 500),
  created_at    timestamptz not null default now()
);
create index if not exists idx_outputs_practice on public.practice_outputs (practice_id);

-- =============================================================================
-- 16c. practice_pitfalls：经验教训（有效做法/无效做法/对接注意/物资经验）
-- =============================================================================
create table if not exists public.practice_pitfalls (
  id            bigserial primary key,
  practice_id   bigint not null references public.practices(id) on delete cascade,
  content       text not null check (char_length(content) between 1 and 2000),
  type          text not null check (type in
                ('有效做法','无效做法','对接注意','物资经验')),
  created_at    timestamptz not null default now()
);
create index if not exists idx_pitfalls_practice on public.practice_pitfalls (practice_id);

-- =============================================================================
-- 17. audit_logs：操作审计（前端不可写，由 service_role / 触发器插入）
-- =============================================================================
create table if not exists public.audit_logs (
  id            bigserial primary key,
  operator_id   uuid references public.profiles(id) on delete set null,
  action        text not null,                 -- 如 'post.publish' / 'user.ban'
  target_type   text,
  target_id     text,
  result        text not null check (result in ('success','fail')),
  ip            text,
  created_at    timestamptz not null default now()
);
create index if not exists idx_audit_operator on public.audit_logs (operator_id, created_at desc);
create index if not exists idx_audit_action   on public.audit_logs (action, created_at desc);

-- =============================================================================
-- 18. 开启 RLS
-- =============================================================================
alter table public.profiles       enable row level security;
alter table public.posts          enable row level security;
alter table public.post_replies   enable row level security;
alter table public.likes          enable row level security;
alter table public.resources      enable row level security;
alter table public.ai_messages    enable row level security;
alter table public.follows        enable row level security;
alter table public.favorites      enable row level security;
alter table public.notifications  enable row level security;
alter table public.reports        enable row level security;
alter table public.teams          enable row level security;
alter table public.team_members   enable row level security;
alter table public.events         enable row level security;
alter table public.badges         enable row level security;
alter table public.user_badges    enable row level security;
alter table public.practices       enable row level security;
alter table public.practice_outputs enable row level security;
alter table public.practice_pitfalls enable row level security;
alter table public.audit_logs     enable row level security;

-- -----------------------------------------------------------------------------
-- 18.1 profiles
-- -----------------------------------------------------------------------------
create policy "profiles_select_public" on public.profiles for select using (true);
create policy "profiles_update_self"   on public.profiles for update using (auth.uid() = id);
create policy "profiles_insert_self"   on public.profiles for insert with check (auth.uid() = id);

-- 列级权限兜底：普通登录用户只能改自己的 username/avatar_url/bio/school，
-- 禁止改 role / reputation（防提权）。admin/moderator 改他人角色走 service_role 或额外策略。
revoke update on public.profiles from anon, authenticated;
grant update (username, avatar_url, bio, school) on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- 18.2 posts（匿名只读 published；登录可发；作者可改自己的草稿/待审；
--       moderator/admin 可改任意帖（审核、置顶））
-- -----------------------------------------------------------------------------
create policy "posts_select_published" on public.posts for select
  using (status = 'published' or author_id = auth.uid());
create policy "posts_insert_auth" on public.posts for insert
  with check (auth.uid() = author_id and status in ('draft','pending'));
-- 作者只能改自己的草稿/待审帖，且不能把 status 改成 published（防绕审核）
create policy "posts_update_self" on public.posts for update
  using (auth.uid() = author_id and status in ('draft','pending'))
  with check (auth.uid() = author_id and status in ('draft','pending'));
create policy "posts_delete_self" on public.posts for delete
  using (auth.uid() = author_id);
create policy "posts_moderator_all" on public.posts for update
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role in ('moderator','admin')));

-- -----------------------------------------------------------------------------
-- 18.3 post_replies
-- -----------------------------------------------------------------------------
create policy "replies_select_published" on public.post_replies for select
  using (exists (select 1 from public.posts p
                  where p.id = post_id and p.status = 'published')
         or author_id = auth.uid());
create policy "replies_insert_auth" on public.post_replies for insert
  with check (auth.uid() = author_id);
create policy "replies_delete_self" on public.post_replies for delete
  using (auth.uid() = author_id);
create policy "replies_moderator_delete" on public.post_replies for delete
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role in ('moderator','admin')));

-- -----------------------------------------------------------------------------
-- 18.4 likes
-- -----------------------------------------------------------------------------
create policy "likes_select_all" on public.likes for select using (true);
create policy "likes_insert_self" on public.likes for insert with check (auth.uid() = user_id);
create policy "likes_delete_self" on public.likes for delete using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 18.5 resources
-- -----------------------------------------------------------------------------
create policy "resources_select_published" on public.resources for select
  using (status = 'published' or uploader_id = auth.uid());
create policy "resources_insert_auth" on public.resources for insert
  with check (auth.uid() = uploader_id and status = 'pending');
create policy "resources_delete_self" on public.resources for delete
  using (auth.uid() = uploader_id);
create policy "resources_moderator_all" on public.resources for update
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role in ('moderator','admin')));

-- -----------------------------------------------------------------------------
-- 18.6 ai_messages
-- -----------------------------------------------------------------------------
create policy "ai_messages_select_self" on public.ai_messages for select
  using (auth.uid() = user_id);
create policy "ai_messages_insert_auth" on public.ai_messages for insert
  with check (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 18.7 follows
-- -----------------------------------------------------------------------------
create policy "follows_select_all" on public.follows for select using (true);
create policy "follows_insert_self" on public.follows for insert
  with check (auth.uid() = follower_id);
create policy "follows_delete_self" on public.follows for delete
  using (auth.uid() = follower_id);

-- -----------------------------------------------------------------------------
-- 18.8 favorites
-- -----------------------------------------------------------------------------
create policy "favorites_select_self" on public.favorites for select
  using (auth.uid() = user_id);
create policy "favorites_insert_self" on public.favorites for insert
  with check (auth.uid() = user_id);
create policy "favorites_delete_self" on public.favorites for delete
  using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 18.9 notifications（本人读写；前端只 insert 自己发的通知？——通知通常由
--       service_role 触发器生成，这里只允许本人 select/update 已读）
-- -----------------------------------------------------------------------------
create policy "notifications_select_self" on public.notifications for select
  using (auth.uid() = user_id);
create policy "notifications_update_self" on public.notifications for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 18.10 reports（登录可举报；本人看自己；moderator/admin 看全部并处理）
-- -----------------------------------------------------------------------------
create policy "reports_insert_auth" on public.reports for insert
  with check (auth.uid() = reporter_id);
create policy "reports_select_self" on public.reports for select
  using (auth.uid() = reporter_id
         or exists (select 1 from public.profiles p
                    where p.id = auth.uid() and p.role in ('moderator','admin')));
create policy "reports_moderator_update" on public.reports for update
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role in ('moderator','admin')));

-- -----------------------------------------------------------------------------
-- 18.11 teams（匿名看公开队伍；登录可创建；leader/moderator/admin 可改）
-- -----------------------------------------------------------------------------
create policy "teams_select_public" on public.teams for select using (true);
create policy "teams_insert_auth" on public.teams for insert
  with check (auth.uid() = creator_id);
create policy "teams_update_leader" on public.teams for update
  using (auth.uid() = creator_id
         or exists (select 1 from public.profiles p
                    where p.id = auth.uid() and p.role in ('moderator','admin')));

-- -----------------------------------------------------------------------------
-- 18.12 team_members（公开成员列表；登录可申请加入=insert；本人可退出=delete）
-- -----------------------------------------------------------------------------
create policy "team_members_select_public" on public.team_members for select using (true);
create policy "team_members_insert_auth" on public.team_members for insert
  with check (auth.uid() = user_id);
create policy "team_members_delete_self" on public.team_members for delete
  using (auth.uid() = user_id
         or exists (select 1 from public.teams t join public.profiles p on p.id = auth.uid()
                    where t.id = team_id and t.creator_id = auth.uid()));

-- -----------------------------------------------------------------------------
-- 18.13 events（公开读；moderator/admin 写）
-- -----------------------------------------------------------------------------
create policy "events_select_public" on public.events for select using (true);
create policy "events_moderator_write" on public.events for all
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role in ('moderator','admin')));

-- -----------------------------------------------------------------------------
-- 18.14 badges（公开读；admin 写）
-- -----------------------------------------------------------------------------
create policy "badges_select_public" on public.badges for select using (true);
create policy "badges_admin_write" on public.badges for all
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role = 'admin'));

-- -----------------------------------------------------------------------------
-- 18.15 user_badges（公开读；admin 授予）
-- -----------------------------------------------------------------------------
create policy "user_badges_select_public" on public.user_badges for select using (true);
create policy "user_badges_admin_write" on public.user_badges for all
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role in ('moderator','admin')));

-- -----------------------------------------------------------------------------
-- 18.16 practices / practice_outputs / practice_pitfalls
--      匿名可读已发布档案及其产出/经验；登录用户可创建并编辑自己的档案
-- -----------------------------------------------------------------------------
create policy "practices_select_published" on public.practices for select
  using (status = 'published' or created_by = auth.uid());
create policy "practices_insert_auth" on public.practices for insert
  with check (auth.uid() = created_by and status = 'pending');
-- 作者只能改自己的档案，且不能把 status 改成 published（防绕审核）
create policy "practices_update_self" on public.practices for update
  using (auth.uid() = created_by)
  with check (auth.uid() = created_by and status = 'pending');
create policy "practices_delete_self" on public.practices for delete
  using (auth.uid() = created_by);

create policy "outputs_select_published" on public.practice_outputs for select
  using (exists (select 1 from public.practices p
                  where p.id = practice_id and p.status = 'published')
         or exists (select 1 from public.practices p
                    where p.id = practice_id and p.created_by = auth.uid()));
create policy "outputs_insert_self" on public.practice_outputs for insert
  with check (exists (select 1 from public.practices p
                      where p.id = practice_id and p.created_by = auth.uid()));
create policy "outputs_delete_self" on public.practice_outputs for delete
  using (exists (select 1 from public.practices p
                  where p.id = practice_id and p.created_by = auth.uid()));

create policy "pitfalls_select_published" on public.practice_pitfalls for select
  using (exists (select 1 from public.practices p
                  where p.id = practice_id and p.status = 'published')
         or exists (select 1 from public.practices p
                    where p.id = practice_id and p.created_by = auth.uid()));
create policy "pitfalls_insert_self" on public.practice_pitfalls for insert
  with check (exists (select 1 from public.practices p
                      where p.id = practice_id and p.created_by = auth.uid()));
create policy "pitfalls_delete_self" on public.practice_pitfalls for delete
  using (exists (select 1 from public.practices p
                  where p.id = practice_id and p.created_by = auth.uid()));

-- -----------------------------------------------------------------------------
-- 18.17 audit_logs（前端只读，仅 moderator/admin；插入走 service_role）
-- -----------------------------------------------------------------------------
create policy "audit_logs_moderator_read" on public.audit_logs for select
  using (exists (select 1 from public.profiles p
                  where p.id = auth.uid() and p.role in ('moderator','admin')));

-- =============================================================================
-- 19. 初始管理员提升（执行后把自己提为 admin）：
--    update public.profiles set role='admin' where id='<你的 auth.users.id>';
-- =============================================================================

-- =============================================================================
-- 20. 增量迁移（若你已跑过 v0.1 schema，请把下面这段单独跑一次）
-- =============================================================================
-- alter table public.profiles add column if not exists reputation integer not null default 0;
-- alter table public.profiles drop constraint if exists profiles_role_check;
-- alter table public.profiles add  constraint profiles_role_check
--   check (role in ('guest','certified','leader','moderator','admin'));
-- alter table public.posts add column if not exists season text
--   check (season in ('apply','practice','achievement','showcase'));
-- alter table public.posts add column if not exists is_pinned boolean not null default false;
-- alter table public.resources add column if not exists type text not null default 'doc'
--   check (type in ('template','report','doc'));
-- （其余新表在上面整段脚本里已 IF NOT EXISTS，直接重跑整段即可）


-- =============================================================================
-- 20. 发帖体验 v1 增量（2026-10）：帖子图片 / 社区字段 / Storage / 审核远端化
-- 说明：本段全部幂等，可在 Supabase SQL Editor 直接整体执行。
-- =============================================================================

-- 20.1 posts 表增列：社区发帖所需字段
alter table public.posts add column if not exists images      jsonb not null default '[]'::jsonb;
alter table public.posts add column if not exists team_name   text;
alter table public.posts add column if not exists contact     text;
alter table public.posts add column if not exists topic       text default '其他'
  check (topic in ('筹备期','进行中','复盘期','其他'));
alter table public.posts add column if not exists review_note text;
alter table public.posts add column if not exists views        integer not null default 0 check (views >= 0);

-- 20.2 practices 表补 created_by（若历史执行缺列）
alter table public.practices add column if not exists created_by uuid references public.profiles(id) on delete set null;

-- 20.3 Storage：media 公共读桶（图片走 posts/<uid>/ 路径前缀隔离）
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

drop policy if exists "media_public_read"    on storage.objects;
drop policy if exists "media_auth_insert"    on storage.objects;
drop policy if exists "media_owner_update"   on storage.objects;
drop policy if exists "media_owner_delete"   on storage.objects;

create policy "media_public_read" on storage.objects for select
  using (bucket_id = 'media');

-- 仅登录用户可上传，且只能写自己 uid 前缀目录：<uid>/xxx.jpg
-- Content-Type 白名单：仅图片与 PDF，拒绝 html/svg/js（公共桶=存储型 XSS）
create policy "media_auth_insert" on storage.objects for insert
  with check (
    bucket_id = 'media'
    and auth.role() = 'authenticated'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (metadata->>'content-type') in
        ('image/jpeg','image/png','image/webp','image/gif','application/pdf')
  );

create policy "media_owner_update" on storage.objects for update
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "media_owner_delete" on storage.objects for delete
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- 20.4 审核远端化：版主可读 pending/草稿（此前 select 策略只放行 published 与作者本人）
drop policy if exists "posts_moderator_read" on public.posts;
create policy "posts_moderator_read" on public.posts for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('moderator','admin')
    )
  );

-- 20.5 联系方式防泄露：RLS 只管行不管列。
-- published 帖对所有人可读，select('*') 会把 contact（手机号/微信）暴露给任何访客；
-- 前端已改用显式列清单，这里再做数据库层兜底：回收整表 SELECT，按列授权（不含 contact）。
-- 管理员队列本就未读取 contact（getPendingItems 用显式列），无功能影响。
revoke select on public.posts from anon, authenticated;
grant select (id, author_id, title, content, category, topic, team_name, images,
              likes_count, is_pinned, status, review_note, created_at, updated_at)
  on public.posts to anon, authenticated;

-- 20.6 practices 与前端契约对齐：表单一直在收集 summary/outputs/pitfalls/contact，但表里
-- 没有这些列（此前远端 insert 因「未知列」必报错，实践档案提交从未跑通过）。
alter table public.practices
  add column if not exists summary  text,
  add column if not exists outputs  jsonb not null default '[]'::jsonb,
  add column if not exists pitfalls jsonb not null default '[]'::jsonb,
  add column if not exists contact  text;

-- 20.7 practices 的 contact 列级收紧（同 posts 20.5：RLS 只管行不管列）
revoke select on public.practices from anon, authenticated;
grant select (id, title, school, team_name, theme, province_code, city_code, county_code,
              province, city, location, service_target, start_date, end_date,
              duration_hours, member_count, status, cover, summary, outputs, pitfalls,
              created_by, created_at, updated_at)
  on public.practices to anon, authenticated;

-- 20.8 状态枚举统一：practices 与 posts 一致改为 pending|published|rejected
--（前端 getPractices/审核流均按 published 过滤；旧约束的 approved 会让「通过」操作违反 check）
alter table public.practices drop constraint if exists practices_status_check;
alter table public.practices
  add constraint practices_status_check check (status in ('pending','published','rejected'));

-- 20.9 审核工作台读取通道（含联系方式）：
-- contact 已对 anon/authenticated 收列权限（20.5/20.7），管理员经此 security definer 函数
-- 读取——函数以 owner 身份执行（绕过 RLS/列权限），内部自查 profiles.role，非管理员直接拒绝。
-- 返回帖子+档案全状态近 200 条，前端按 tab 本地筛选。
create or replace function public.get_review_queue()
returns setof jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('moderator','admin')
  ) then
    raise exception 'forbidden: moderator role required';
  end if;

  return query
    select to_jsonb(t) from (
      (select 'forum'::text as kind, p.id, p.title,
              p.content as summary, p.team_name as author,
              p.contact, p.images, null::text as province, null::text as city,
              p.status, p.created_at
       from public.posts p
       where p.category = 'forum'
       order by p.created_at desc
       limit 200)
      union all
      (select 'practice'::text, pr.id, pr.title,
              pr.summary, pr.team_name as author,
              pr.contact, '[]'::jsonb as images,
              coalesce(pr.province, pr.province_code) as province,
              coalesce(pr.city, pr.city_code) as city,
              pr.status, pr.created_at
       from public.practices pr
       order by pr.created_at desc
       limit 200)
    ) t;
end
$$;

revoke all on function public.get_review_queue() from public, anon;
grant execute on function public.get_review_queue() to authenticated;

-- 版主/管理员可写审计日志（此前仅定义了读取策略）
drop policy if exists "audit_logs_moderator_insert" on public.audit_logs;
create policy "audit_logs_moderator_insert" on public.audit_logs for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('moderator','admin')
    )
  );

-- 20.5 作者可读自己的待审实践档案（"我的投稿"）
drop policy if exists "practices_select_own" on public.practices;
create policy "practices_select_own" on public.practices for select
  using (created_by = auth.uid());

-- 版主/管理员可读全部实践档案（审核队列）
drop policy if exists "practices_moderator_read" on public.practices;
create policy "practices_moderator_read" on public.practices for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('moderator','admin')
    )
  );

-- 版主/管理员可更新实践档案状态（审核通过/驳回）
drop policy if exists "practices_moderator_update" on public.practices;
create policy "practices_moderator_update" on public.practices for update
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('moderator','admin')
    )
  );

-- =============================================================================
-- 20.6 practices 数据模型对齐前端（2026-10-29 紧急修复，幂等）
-- 需在 Supabase SQL Editor 手动执行本段。
-- =============================================================================

-- 20.6.1 补列（前端实际使用的列名）
alter table public.practices add column if not exists outputs      jsonb default '[]'::jsonb;
alter table public.practices add column if not exists pitfalls     jsonb default '[]'::jsonb;
alter table public.practices add column if not exists contact      text;
alter table public.practices add column if not exists summary      text;
alter table public.practices add column if not exists region_code  text;
alter table public.practices add column if not exists duration     text;
alter table public.practices add column if not exists headcount    integer;
-- 以下列已在主表定义，重复 add if not exists 幂等
alter table public.practices add column if not exists start_date   date;
alter table public.practices add column if not exists end_date     date;
alter table public.practices add column if not exists created_by   uuid references auth.users(id);

-- 20.6.2 状态枚举统一：practices.status 与 posts.status 对齐为
--       pending / published / rejected
--       历史 approved → published（先迁移数据，再改约束）
update public.practices set status = 'published' where status = 'approved';
alter table public.practices drop constraint if exists practices_status_check;
alter table public.practices add  constraint practices_status_check
  check (status in ('pending','published','rejected'));

-- 20.6.3 RLS 条件同步：把 'approved' 改为 'published'
--       （前面 §18.16 的 policies 已在整段脚本里，此处 drop + recreate 兜底）
drop policy if exists "practices_select_published" on public.practices;
create policy "practices_select_published" on public.practices for select
  using (status = 'published' or created_by = auth.uid());

drop policy if exists "outputs_select_published" on public.practice_outputs;
create policy "outputs_select_published" on public.practice_outputs for select
  using (exists (select 1 from public.practices p
                  where p.id = practice_id and p.status = 'published')
         or exists (select 1 from public.practices p
                    where p.id = practice_id and p.created_by = auth.uid()));

drop policy if exists "pitfalls_select_published" on public.practice_pitfalls;
create policy "pitfalls_select_published" on public.practice_pitfalls for select
  using (exists (select 1 from public.practices p
                  where p.id = practice_id and p.status = 'published')
         or exists (select 1 from public.practices p
                    where p.id = practice_id and p.created_by = auth.uid()));

-- 20.6.4 views 自增 RPC（functions/api/view-post.js 调用）
create or replace function public.bump_views(p_id bigint)
returns void language sql security definer set search_path = public as $$
  update public.posts set views = views + 1
   where id = p_id and status = 'published';
$$;

-- =============================================================================
-- 20.7 practices 列级权限（2026-10-29，需在 Supabase SQL Editor 手动执行）
-- 目的：anon/authenticated 只能读公开字段，contact（联系方式）对其他用户不可见。
-- =============================================================================
revoke select on public.practices from anon, authenticated;
grant select (
  id, created_by, title, school, team_name, theme,
  province_code, city_code, county_code, province, city, location, service_target,
  start_date, end_date, duration_hours, member_count, status, cover,
  created_at, updated_at
) on public.practices to anon, authenticated;
-- 说明（2026-11-01 修正）：原列名 region_code/duration/headcount/outputs/pitfalls
--   来自旧版 init_clean 结构，与 schema.sql 里的 practices 定义不一致，
--   在新库上执行会直接报 42703（column does not exist），导致整份 schema 建不起来。
--   这里改用当前真实列名。
--   1. 已显式剔除 contact 列——联系方式仅作者本人与 moderator 可见。
--   2. created_by 保留：前端要判断"这条是不是我提交的"以显示编辑/删除按钮。
--   3. RLS 行级策略（§18.16 / §20.6.3）继续生效：anon 只能看到 status='published' 的行。

-- =============================================================================
-- 21. 安全与通知补强增量（2026-10-29，全部幂等，可整体执行）
-- 背景：发帖主路径改为登录后客户端直写后，Function 层的敏感词过滤被绕过；
--       post_replies 完全无过滤；notifications 表无触发器永不产生数据；
--       reports.target_id 为 bigint 而 'user' 目标是 uuid（类型不匹配）。
-- =============================================================================

-- 21.1 词库表（对应 SECURITY.md §7.2 设计）+ 帖子/回帖 block 级过滤触发器
-- 原则（SECURITY.md §17.1）：block 直接拒绝；warn 不在此拦（回帖无 status 列，走人工）
create table if not exists public.bad_words (
  id    serial primary key,
  word  text not null unique,
  level text not null default 'block' check (level in ('block','warn')),
  created_at timestamptz not null default now()
);
insert into public.bad_words (word, level)
values ('赌博','block'),('色情','block'),('违禁药','block'),('法轮功','block'),('诈骗','block')
on conflict (word) do nothing;

create or replace function public.filter_bad_words()
returns trigger language plpgsql as $$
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
end $$;

-- posts：客户端直写路径的最后一道敏感词防线（Function 兼容入口已拦，此处双保险）
drop trigger if exists trg_posts_bad_words on public.posts;
create trigger trg_posts_bad_words
  before insert or update of title, content on public.posts
  for each row execute function public.filter_bad_words();

-- post_replies：补齐裸奔缺口（回帖此前无任何过滤）
drop trigger if exists trg_replies_bad_words on public.post_replies;
create trigger trg_replies_bad_words
  before insert or update of content on public.post_replies
  for each row execute function public.filter_bad_words();

-- 21.2 通知触发器：回复 / 点赞 / 关注 → notifications（security definer 绕过 RLS 写入）
-- 约定：不给自己发通知；失败不阻断业务（事务内异常会回滚插入，故必须完全匹配约束字段）

create or replace function public.notify_on_reply()
returns trigger language plpgsql security definer set search_path = public as $$
declare p_author uuid;
begin
  select author_id into p_author from public.posts where id = new.post_id;
  if p_author is not null and p_author <> new.author_id then
    insert into public.notifications (user_id, type, title, body, actor_id, post_id)
    values (p_author, 'reply', '你的帖子有新回复', left(new.content, 100), new.author_id, new.post_id);
  end if;
  return new;
end $$;

drop trigger if exists trg_notify_on_reply on public.post_replies;
create trigger trg_notify_on_reply after insert on public.post_replies
  for each row execute function public.notify_on_reply();

create or replace function public.notify_on_like()
returns trigger language plpgsql security definer set search_path = public as $$
declare p_author uuid;
begin
  select author_id into p_author from public.posts where id = new.post_id;
  if p_author is not null and p_author <> new.user_id then
    insert into public.notifications (user_id, type, title, actor_id, post_id)
    values (p_author, 'like', '你的帖子收到了新的点赞', new.user_id, new.post_id);
  end if;
  return new;
end $$;

drop trigger if exists trg_notify_on_like on public.likes;
create trigger trg_notify_on_like after insert on public.likes
  for each row execute function public.notify_on_like();

create or replace function public.notify_on_follow()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- follows 表已有 follower_id <> following_id 约束，此处天然不会自我通知
  insert into public.notifications (user_id, type, title, actor_id)
  values (new.following_id, 'follow', '你收到了新的关注', new.follower_id);
  return new;
end $$;

drop trigger if exists trg_notify_on_follow on public.follows;
create trigger trg_notify_on_follow after insert on public.follows
  for each row execute function public.notify_on_follow();

-- 21.3 reports.target_id 类型迁移：bigint → text，使 'user'（uuid）目标可存
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'reports'
      and column_name = 'target_id' and data_type = 'bigint'
  ) then
    alter table public.reports alter column target_id type text using target_id::text;
  end if;
end $$;
