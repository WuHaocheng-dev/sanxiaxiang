-- 前端错误上报（2026-11-03 / 序号 20261112）
--
-- 现状：线上白屏、提交失败、渲染异常，运营端完全不知道。
-- 这轮能发现「导师申请假成功」，纯属我去查了表行数，不是有监控。
--
-- 设计取舍：
--   - 不接 Sentry 之类外部服务：要账号、要外网、要境外请求（国内还不稳）；
--   - 用自己库里的表，前端节流后写入，后台直接查；
--   - 允许匿名写（未登录时崩溃同样要能记录），但**不允许匿名读**——
--     报错里可能带页面 URL 和用户操作路径，属于内部信息；
--   - 只给 reviewer/admin 读，避免被当成用户数据泄露面。
--
-- 防刷：
--   - 前端按「同一条错误 30 分钟内只报一次」节流（sessionStorage 指纹）；
--   - 服务端用 check 约束卡住字段长度，避免塞大字段把库撑爆；
--   - 不存 IP，只存 UA 前缀与路径，够定位即可。

create table if not exists public.error_logs (
  id          bigserial primary key,
  user_id     uuid,                      -- 可为空：未登录时也会崩
  level       text not null default 'error',
  message     text not null,
  stack       text,
  path        text,                      -- 出错页面路径（不含查询串里的敏感值）
  ua          text,                      -- 浏览器 UA 前 160 字
  app_version text,
  created_at  timestamptz not null default now()
);

alter table public.error_logs enable row level security;

-- 写入：任何人都可以（未登录崩溃也要记下来）
drop policy if exists error_logs_insert on public.error_logs;
create policy error_logs_insert on public.error_logs
  for insert to anon, authenticated
  with check (
    char_length(message) between 1 and 2000
    and (stack is null or char_length(stack) <= 6000)
    and (path is null or char_length(path) <= 300)
    and (ua is null or char_length(ua) <= 200)
  );

-- 读取：只有审核员/管理员
drop policy if exists error_logs_read on public.error_logs;
create policy error_logs_read on public.error_logs
  for select to authenticated
  using (public.is_reviewer());

grant insert on public.error_logs to anon, authenticated;
grant select on public.error_logs to authenticated;
grant usage, select on sequence public.error_logs_id_seq to anon, authenticated;

-- Supabase 建表时会把 ALL 默认授给 anon，只靠 RLS 兜着不够直观，
-- 明确把匿名的读权限收回（匿名只允许写）。
revoke select on public.error_logs from anon;
revoke update, delete on public.error_logs from anon, authenticated;

create index if not exists error_logs_created_idx on public.error_logs (created_at desc);
create index if not exists error_logs_path_idx on public.error_logs (path);

select c.relname,
       c.relrowsecurity as rls,
       has_table_privilege('anon', 'public.error_logs', 'INSERT') as anon_ins,
       has_table_privilege('anon', 'public.error_logs', 'SELECT') as anon_sel,
       has_table_privilege('authenticated', 'public.error_logs', 'INSERT') as auth_ins
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'error_logs';
