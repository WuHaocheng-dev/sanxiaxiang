-- migrate_20261105_security_hardening.sql
-- 安全加固：收权 + 修复失效的归档函数 + 统一 search_path
--
-- 背景（2026-11-05 安全审查发现）：
--   1. purge_old_notifications(before_ts) 被 anon 直接调用成功（实测 HTTP 200）。
--      任何拿到前端 anon key 的人都能 POST /rest/v1/rpc/purge_old_notifications
--      并传 before_ts = 未来时间，一次清空全站「已读通知」。必须收权。
--   2. archive_stale_rejected(before_ts) 同样对 anon 开放，但它本身是坏的：
--      posts 表 34 列、posts_rejected_archive 只有 31 列，`insert ... select * from src`
--      会报 42601（INSERT has more expressions than target columns），
--      所以定时归档任务一直是失败的。这里一并修好并收权。
--   3. bump_views 对 PUBLIC 开放，可被刷浏览量。它只由 view-post edge function
--      用 service_role 调用，因此撤回公开执行权没有副作用。
--   4. 一批 SECURITY DEFINER 函数只写了 search_path=public，没有显式把 pg_temp 排到最后。
--      PG 在 search_path 未显式声明 pg_temp 时会把它放在前面，存在 temp 对象劫持面。
--      统一改为 search_path = public, pg_temp。

-- ---------- 1. 收回运维函数的公开执行权 ----------
revoke all on function public.purge_old_notifications(timestamptz) from public;
revoke all on function public.purge_old_notifications(timestamptz) from anon;
revoke all on function public.purge_old_notifications(timestamptz) from authenticated;

revoke all on function public.archive_stale_rejected(timestamptz) from public;
revoke all on function public.archive_stale_rejected(timestamptz) from anon;
revoke all on function public.archive_stale_rejected(timestamptz) from authenticated;

revoke all on function public.bump_views(bigint) from public;
revoke all on function public.bump_views(bigint) from anon;
revoke all on function public.bump_views(bigint) from authenticated;

grant execute on function public.purge_old_notifications(timestamptz) to service_role;
grant execute on function public.archive_stale_rejected(timestamptz) to service_role;
grant execute on function public.bump_views(bigint) to service_role;

-- ---------- 2. 修好归档函数（显式列名，不再依赖 select *）----------
create or replace function public.archive_stale_rejected(before_ts timestamptz default now() - interval '90 days')
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  moved int;
begin
  with src as (
    delete from public.posts
     where status = 'rejected'
       and updated_at < before_ts
    returning *
  ), ins as (
    insert into public.posts_rejected_archive (
      id, title, content, category, theme, season, status, is_pinned, author_id,
      likes_count, idempotency_key, created_at, updated_at, images, team_name,
      contact, topic, review_note, views, ai_score, ai_label, ai_reasons, ai_model,
      ai_checked_at, review_state, claimed_by, claimed_at, reviewed_by, reviewed_at,
      published_at, media, replies_count
    )
    select
      id, title, content, category, theme, season, status, is_pinned, author_id,
      likes_count, idempotency_key, created_at, updated_at, images, team_name,
      contact, topic, review_note, views, ai_score, ai_label, ai_reasons, ai_model,
      ai_checked_at, review_state, claimed_by, claimed_at, reviewed_by, reviewed_at,
      published_at, media, replies_count
      from src
    on conflict do nothing
    returning id
  )
  select count(*) into moved from ins;
  return moved;
end
$function$;

-- create or replace 不改 ACL，但为防止前面 revoke 被覆盖，这里再收一次
revoke all on function public.archive_stale_rejected(timestamptz) from public;
revoke all on function public.archive_stale_rejected(timestamptz) from anon;
revoke all on function public.archive_stale_rejected(timestamptz) from authenticated;
grant execute on function public.archive_stale_rejected(timestamptz) to service_role;

-- ---------- 3. 统一 search_path（显式 pg_temp 放最后）----------
do $$
declare
  r record;
  n_fixed int := 0;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p
      join pg_namespace ns on ns.oid = p.pronamespace
     where ns.nspname = 'public'
       and p.prosecdef
       and (p.proconfig is null
            or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg_temp%'))
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
    n_fixed := n_fixed + 1;
  end loop;
  raise notice '已统一 search_path 的函数数：%', n_fixed;
end
$$;

-- ---------- 4. 自检 ----------
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and (p.proconfig is null
           or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg_temp%')))
    as funcs_missing_pg_temp,
  (select count(*) from pg_proc p
    where p.oid in ('public.purge_old_notifications(timestamptz)'::regprocedure,
                    'public.archive_stale_rejected(timestamptz)'::regprocedure,
                    'public.bump_views(bigint)'::regprocedure)
      and exists (select 1 from aclexplode(p.proacl) a
                   where a.privilege_type='EXECUTE'
                     and (a.grantee=0 or pg_get_userbyid(a.grantee) in ('anon','authenticated'))))
    as still_exposed;
