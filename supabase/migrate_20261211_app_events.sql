-- 2026-12-11 匿名行为事件表（业务漏斗）
-- 双轨统计：Cloudflare Web Analytics 看流量，本表只看关键动作转化。
-- 写入唯一入口：/api/track（service_role）。前端/匿名角色一律无权限。
-- 隐私：不记 IP、不记 query、不记正文；sid 为浏览器本地生成的匿名 id。

create table if not exists public.app_events (
  id         bigint generated always as identity primary key,
  sid        text not null,
  uid        uuid,
  event      text not null,
  path       text,
  ref        text,
  props      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.app_events enable row level security;

-- 没有 policy = 只有 service_role（绕过 RLS）能读写；显式收回更稳妥
revoke all on public.app_events from public, anon, authenticated;

create index if not exists idx_app_events_created on public.app_events (created_at desc);
create index if not exists idx_app_events_event on public.app_events (event, created_at desc);
create index if not exists idx_app_events_sid on public.app_events (sid, created_at desc);

-- 每日漏斗：访问 → 投稿 / 建队 / 认领 / 发帖
create or replace view public.v_funnel_daily as
select
  date_trunc('day', created_at)::date as d,
  count(distinct sid) filter (where event = 'page_view')       as visitors,
  count(distinct sid) filter (where event = 'practice_submit') as submitters,
  count(distinct sid) filter (where event = 'team_create')     as team_creators,
  count(distinct sid) filter (where event = 'demand_claim')    as claimers,
  count(distinct sid) filter (where event = 'post_create')     as posters
from public.app_events
group by 1
order by 1 desc;

revoke all on public.v_funnel_daily from public, anon, authenticated;

-- 自检：表存在、RLS 开启、匿名无权限
select
  c.relname,
  c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', 'public.app_events', 'INSERT') as anon_can_insert,
  has_table_privilege('authenticated', 'public.app_events', 'INSERT') as auth_can_insert
from pg_class c
where c.oid = 'public.app_events'::regclass;
