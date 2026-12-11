-- 2026-12-11 漏斗视图 v2：把「注册后完善资料、入队申请、发需求、分享」纳入同一张日表，
-- 并新增渠道日表，避免只有 page_view 能按 ref 归因。
-- 只改视图，不动表；anon/authenticated 继续无权读取，仅 service_role（绕过 RLS）可查。

-- 列名/顺序有变化，create or replace 不允许改名，先删视图再建（视图无数据，安全）。
drop view if exists public.v_funnel_daily;
drop view if exists public.v_ref_daily;

create or replace view public.v_funnel_daily as
select
  date_trunc('day', created_at)::date as d,
  count(distinct sid) filter (where event = 'page_view')        as visitors,
  count(distinct sid) filter (where event = 'profile_complete') as profiles,
  count(distinct sid) filter (where event = 'practice_submit')  as submitters,
  count(distinct sid) filter (where event = 'team_create')      as team_creators,
  count(distinct sid) filter (where event = 'team_join_apply')  as join_appliers,
  count(distinct sid) filter (where event = 'demand_create')    as demand_creators,
  count(distinct sid) filter (where event = 'demand_claim')     as claimers,
  count(distinct sid) filter (where event = 'post_create')      as posters,
  count(distinct sid) filter (where event = 'team_share')       as sharers
from public.app_events
group by 1
order by 1 desc;

-- 渠道日表：ref 为空记为 (direct)。converted = 当天有任一「有效动作」的去重 sid。
create or replace view public.v_ref_daily as
select
  date_trunc('day', created_at)::date as d,
  coalesce(nullif(ref, ''), '(direct)') as ref,
  count(distinct sid) filter (where event = 'page_view') as visitors,
  count(distinct sid) filter (
    where event in (
      'practice_submit', 'team_create', 'team_join_apply',
      'demand_create', 'demand_claim', 'post_create'
    )
  ) as converted
from public.app_events
group by 1, 2
order by 1 desc, 3 desc;

revoke all on public.v_funnel_daily from public, anon, authenticated;
revoke all on public.v_ref_daily from public, anon, authenticated;
