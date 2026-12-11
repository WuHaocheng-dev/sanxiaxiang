-- =============================================================================
-- migrate_20261211_write_surface_lockdown.sql
-- 写入口收口：mentor_applications 去 anon 直插；error_logs 补保留清理
--
-- 背景（2026-12-11）：
--   1. 导师入驻申请的客户端提交已统一收口到 /api/mentor-apply（Origin 精确校验
--      + 每 IP 每日限流 + 敏感词 + 字段校验），函数内部改用 service_role 落库。
--      库上给 anon 留的 INSERT 通道（20261109 迁移，带 check 约束）仍然可以被
--      脚本党拿公开 anon key 经 /sb/rest/v1 绕过接口直插——接口层的限流拦不住
--      这条旁路，必须把表级通道一并关掉，函数成为唯一写入口。
--   2. error_logs 允许匿名写（未登录崩溃也要记录，设计如此），但保留侧没有
--      清理任务：行数无界增长，且匿名写没有限流，存在被灌库的风险。
--      补一个每周清理（保留 90 天），把风险从"无界"变成"有上界"。
--
-- 执行方式：Supabase Dashboard → SQL Editor → 整段粘贴 → Run（幂等，可重复执行）
-- 自检：文件末尾两条 select，期望各返回 0 行 / 1 行（active=true）。
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) mentor_applications：写权限收敛到 service_role
--    读取（is_reviewer）/ 审核更新（20261109 已建）不受影响。
-- -----------------------------------------------------------------------------
drop policy if exists mentor_apps_insert on public.mentor_applications;
revoke insert on public.mentor_applications from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2) error_logs：保留清理函数 + 每周调度（与 20261207 retention 同风格）
-- -----------------------------------------------------------------------------
create or replace function public.purge_error_logs(p_keep_days int default 90)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.error_logs where created_at < now() - make_interval(days => greatest(p_keep_days, 7));
end;
$$;

revoke all on function public.purge_error_logs(int) from public, anon;
revoke all on function public.purge_error_logs(int) from authenticated;
grant execute on function public.purge_error_logs(int) to service_role;

do $do$
begin
  if exists (select 1 from cron.job where jobname = 'purge-error-logs') then
    perform cron.unschedule('purge-error-logs');
  end if;
  perform cron.schedule(
    'purge-error-logs',
    '45 3 * * 0',
    $cron$select public.purge_error_logs(90);$cron$
  );
end
$do$;

-- -----------------------------------------------------------------------------
-- 自检
-- -----------------------------------------------------------------------------
-- 期望：0 行（anon/authenticated 都不再有 INSERT 授权）
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'mentor_applications'
  and privilege_type = 'INSERT'
  and grantee in ('anon', 'authenticated');

-- 期望：1 行，active = true
select jobname, schedule, active
from cron.job
where jobname = 'purge-error-logs';
