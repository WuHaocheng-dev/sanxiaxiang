-- 审核队列补两件事（2026-11-01）
-- 1) 实践档案也要带图：小队经 /intake 提交时会传现场照片，审核员看不到图只能盲审。
-- 2) 带出来源 source 与所属队伍：审核台要标「小队自填」，也要能一眼看出这队是谁。
-- 其余契约（kind/summary/contact/status/created_at）保持不变，前端映射可增量兼容。

create or replace function public.get_review_queue()
returns setof jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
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
              p.status, p.created_at,
              coalesce(p.source,'self') as source,
              tm.name as team
       from public.posts p
       left join public.teams tm on tm.id = p.team_id
       order by p.created_at desc
       limit 200)
      union all
      (select 'practice'::text, pr.id, pr.title,
              pr.summary, pr.team_name as author,
              pr.contact,
              -- photos 是 jsonb 数组；老数据可能为 null，统一成空数组免得前端判空漏判
              coalesce(pr.photos, '[]'::jsonb) as images,
              coalesce(pr.province, pr.province_code) as province,
              coalesce(pr.city, pr.city_code) as city,
              pr.status, pr.created_at,
              coalesce(pr.source,'self') as source,
              tm.name as team
       from public.practices pr
       left join public.teams tm on tm.id = pr.team_id
       order by pr.created_at desc
       limit 200)
    ) t;
end
$function$;
