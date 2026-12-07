-- 数据留存与定时清理（幂等）
--
-- 现状：
--   archive_stale_rejected()   把 90 天前的 rejected 帖子移入归档表；
--   purge_old_notifications()  删除 90 天前的已读通知；
--   但归档表没有“180 天彻底删除”，pg_cron 调度也一直停在注释里。
--
-- 本迁移补上：
--   1. purge_rejected_archive()：删除 180 天前的归档内容；
--   2. 三个 pg_cron 任务（先按 jobname 卸载再挂，重复执行不会重复排程）；
--   3. 末尾自检查询，能直接看到 job 是否 active。
--
-- 执行方式：Supabase Dashboard → SQL Editor → 整份粘贴 → Run。
-- 若项目的 pg_cron 未启用，先到 Database → Extensions 打开 pg_cron。

create extension if not exists pg_cron;

-- 归档表只保留 180 天；比主表的 90 天更长，给申诉/追溯留窗口。
create or replace function public.purge_rejected_archive(
  before_ts timestamptz default now() - interval '180 days'
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  removed int;
begin
  delete from public.posts_rejected_archive
   where updated_at < before_ts;
  get diagnostics removed = row_count;
  return removed;
end
$function$;

revoke all on function public.purge_rejected_archive(timestamptz) from public;
revoke all on function public.purge_rejected_archive(timestamptz) from anon;
revoke all on function public.purge_rejected_archive(timestamptz) from authenticated;
grant execute on function public.purge_rejected_archive(timestamptz) to service_role;

-- 先卸载同名 job，再按固定计划挂上；避免重复执行时报 duplicate jobname。
do $do$
begin
  if exists (select 1 from cron.job where jobname = 'archive-nightly') then
    perform cron.unschedule('archive-nightly');
  end if;
  if exists (select 1 from cron.job where jobname = 'purge-notifications') then
    perform cron.unschedule('purge-notifications');
  end if;
  if exists (select 1 from cron.job where jobname = 'purge-rejected-archive') then
    perform cron.unschedule('purge-rejected-archive');
  end if;

  perform cron.schedule(
    'archive-nightly',
    '15 3 * * *',
    $cron$select public.archive_stale_rejected();$cron$
  );
  perform cron.schedule(
    'purge-notifications',
    '25 3 * * 0',
    $cron$select public.purge_old_notifications();$cron$
  );
  perform cron.schedule(
    'purge-rejected-archive',
    '35 3 1 * *',
    $cron$select public.purge_rejected_archive();$cron$
  );
end
$do$;

-- 自检：三个任务都应 active=true。
select jobid, jobname, schedule, active
from cron.job
where jobname in ('archive-nightly', 'purge-notifications', 'purge-rejected-archive')
order by jobname;
