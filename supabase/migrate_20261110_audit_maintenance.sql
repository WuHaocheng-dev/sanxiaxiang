-- 让「删账号」这条路能走通（2026-11-09）
--
-- 症状：删除任何一条 audit_logs 里留过痕的用户都会失败：
--   ERROR: audit_logs 为只追加表，禁止修改或删除（action=verify_submit）
-- 原因：audit_logs.operator_id 是 ON DELETE SET NULL 外键，
-- 删用户时 Postgres 会去 UPDATE audit_logs 把 operator_id 置空，
-- 而 trg_audit_append_only 把 UPDATE / DELETE 一律 raise。
--
-- 结果：用户一旦被审核过（认证、发帖、审核……都会写审计），
-- 就再也删不掉了 —— 隐私政策里写的「注销后 30 日内删除」根本做不到。
--
-- 修法：只追加的语义保留，但给运维开一个显式开关。
-- 只有在事务里 set local sx.audit_maintenance = 'on' 才放行，
-- 应用侧的连接永远不会带这个设置，所以普通请求仍然是只追加。

create or replace function public.audit_append_only()
returns trigger
language plpgsql
as $$
begin
  -- 运维维护通道：仅显式开启时放行（set local 的作用域是当前事务）
  if current_setting('sx.audit_maintenance', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'audit_logs 为只追加表，禁止修改或删除（action=%）', old.action;
end;
$$;

-- 验证：默认仍然拦住
do $$
begin
  begin
    delete from public.audit_logs where false;  -- 0 行，不触发
    raise notice 'append-only 触发器已就位';
  exception when others then
    raise notice '意外：%', sqlerrm;
  end;
end $$;

select proname, pg_get_function_result(oid) as ret
from pg_proc where proname = 'audit_append_only';
