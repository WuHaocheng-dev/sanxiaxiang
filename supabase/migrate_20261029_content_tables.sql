-- =============================================================================
-- 迁移：补齐前端已在查询、但 schema.sql 缺失的 7 张内容表
-- 日期：2026-10-29
-- 背景：前端 domains 层按「表名约定」查询 articles / kb / gallery / regions /
--       stats / map / subject_dist，但 schema.sql 从未建这些表——接上 Supabase
--       的瞬间这些页面全部 42P01 白屏。本迁移补表 + RLS（PGC 模式：公开只读，
--       内容一律由运营经 Dashboard / service_role 写入，不对 anon/auth 开放写）。
-- 幂等：create table if not exists + add column if not exists，可重复执行。
-- 顺序：在 schema.sql 之后、migrate_20261029_security_contract.sql 之后执行均可。
-- =============================================================================

-- 1. articles：实践动态（首页 / 文章列表 / 详情）
--    列与 web/src/data/articles.json 键一一对应（前端 select('*') 直接消费）
create table if not exists public.articles (
  id          bigserial primary key,
  title       text not null check (char_length(title) between 2 and 200),
  summary     text,
  content     text,
  category    text,
  author      text,
  source      text,
  cover       text,
  tags        jsonb not null default '[]'::jsonb,
  date        date,
  created_at  timestamptz not null default now()
);
create index if not exists idx_articles_date on public.articles (date desc);
create index if not exists idx_articles_category on public.articles (category);

-- 2. kb：知识库问答（键：question / answer / tags）
create table if not exists public.kb (
  id          bigserial primary key,
  question    text not null check (char_length(question) between 2 and 500),
  answer      text,
  tags        jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

-- 3. gallery：成果展厅（键：title / image / thumb / caption / date / category）
create table if not exists public.gallery (
  id          bigserial primary key,
  title       text not null check (char_length(title) between 2 and 200),
  image       text,
  thumb       text,
  caption     text,
  date        date,
  category    text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_gallery_date on public.gallery (date desc);

-- 4. regions：GB/T 2260 行政区划（级联选择器数据源）
create table if not exists public.regions (
  code        text primary key check (code ~ '^\d{6}$'),
  name        text not null,
  level       text not null check (level in ('province','city','county')),
  parent      text not null default '0'
);
create index if not exists idx_regions_parent on public.regions (parent);

-- 5. stats：平台统计（单行表，snake_case 列；前端 stats.js 已补 camelCase 映射）
create table if not exists public.stats (
  id              smallint primary key default 1 check (id = 1),  -- 单行约束
  volunteer_hours bigint not null default 0,
  teams           bigint not null default 0,
  provinces       bigint not null default 0,
  articles_count  bigint not null default 0,
  media_count     bigint not null default 0,
  gallery_count   bigint not null default 0,
  updated_at      timestamptz not null default now()
);
insert into public.stats (id) values (1) on conflict (id) do nothing;

-- 6. map：全国数据大屏（逐年一行；provinces 为 jsonb 数组）
create table if not exists public.map (
  id               bigserial primary key,
  year             int not null,
  total_teams      int not null default 0,
  total_volunteers int not null default 0,
  total_hours      int not null default 0,
  provinces        jsonb not null default '[]'::jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists idx_map_year on public.map (year desc);

-- 7. subject_dist：主题分布（键：name / value，与本地 JSON 一致）
create table if not exists public.subject_dist (
  id    bigserial primary key,
  name  text not null,
  value int not null default 0
);

-- =============================================================================
-- RLS：全部公开只读；不开任何写策略 → anon/auth 无法写入，
--       内容运营经 Supabase Dashboard（service_role 绕过 RLS）维护。
-- =============================================================================
alter table public.articles     enable row level security;
alter table public.kb           enable row level security;
alter table public.gallery      enable row level security;
alter table public.regions      enable row level security;
alter table public.stats        enable row level security;
alter table public.map          enable row level security;
alter table public.subject_dist enable row level security;

drop policy if exists articles_select_public     on public.articles;
drop policy if exists kb_select_public           on public.kb;
drop policy if exists gallery_select_public      on public.gallery;
drop policy if exists regions_select_public      on public.regions;
drop policy if exists stats_select_public        on public.stats;
drop policy if exists map_select_public          on public.map;
drop policy if exists subject_dist_select_public on public.subject_dist;

create policy "articles_select_public"     on public.articles     for select using (true);
create policy "kb_select_public"           on public.kb           for select using (true);
create policy "gallery_select_public"      on public.gallery      for select using (true);
create policy "regions_select_public"      on public.regions      for select using (true);
create policy "stats_select_public"        on public.stats        for select using (true);
create policy "map_select_public"          on public.map          for select using (true);
create policy "subject_dist_select_public" on public.subject_dist for select using (true);

-- =============================================================================
-- 自检（执行后人工核对，应全部返回 0 以外的行数 / true）：
--   select count(*) from public.articles;   -- 建表成功（0 行也算成功）
--   select tablename, policyname from pg_policies
--     where tablename in ('articles','kb','gallery','regions','stats','map','subject_dist');
--   -- 应返回 7 行 select_public 策略
-- =============================================================================
