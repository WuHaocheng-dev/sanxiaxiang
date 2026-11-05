-- ============================================================================
-- 2026-11-04 补线：user_kind 列与授权在线上库缺失
--
-- 体检发现线上 profiles 表没有 user_kind 列，且列级 UPDATE 授权里也没有它
-- （migrate_20261103_core_fix.sql 的 grant update 列表漏了这一列）。
-- 结果是引导页选「村干部 / 老师」只写进 localStorage，换设备就退回 student，
-- setUserKind() 的 DB 回写静默失败。
--
-- 本文件幂等：可重复执行。
-- ============================================================================

begin;

alter table public.profiles
  add column if not exists user_kind text not null default 'student'
  check (user_kind in ('student', 'villager', 'teacher'));

-- 公开可读的枚举，无隐私风险（与 20261103_user_kind.sql 一致）
do $$
begin
  grant select (user_kind) on public.profiles to anon, authenticated;
exception when undefined_object then null;
end $$;

-- 本人可改自己的身份；行级仍由 profiles_update_own 限定到 auth.uid()
do $$
begin
  grant update (user_kind) on public.profiles to authenticated;
exception when undefined_object then null;
end $$;

comment on column public.profiles.user_kind is
  '用户身份：student=大学生, villager=村干部, teacher=指导老师。决定发帖/发需求的认证门槛。';

commit;

notify pgrst, 'reload schema';
