-- ============================================================================
-- 2026-11-03 用户身份分类：学生 / 村干部 / 老师
-- ----------------------------------------------------------------------------
-- 解决的问题（与微信登录 + 学籍认证配套）：
--   微信扫码登录只认「这是个真人微信」，不认「他是不是学生」。
--   平台定位是大学生三下乡，如果不加身份区分，非学生扫码进来就能冒充学生发帖。
--
-- 做法：
--   profiles 增加 user_kind（student / villager / teacher），默认 student。
--   前端在引导页让新用户选「你是？」，并据此决定发帖规则：
--     - 学生：发帖 / 发需求必须完成学籍认证（verify_status='verified'）
--     - 村干部 / 老师：登录 + 填昵称即可发（认证只是加分项，用于提升可信度）
--   该列只存枚举，绝不存身份材料（材料在 verification_requests 私有表）。
--
-- 幂等：可重复执行。
-- 注意：列级授权需显式补；user_kind 是公开可读的枚举，无隐私风险。
-- ============================================================================

begin;

alter table public.profiles
  add column if not exists user_kind text not null default 'student'
  check (user_kind in ('student', 'villager', 'teacher'));

-- profiles 走列级授权：补上 user_kind 的读权限（anon/authenticated 只读枚举，无副作用）
do $$
begin
  if not exists (
    select 1 from information_schema.column_privileges
     where table_schema = 'public' and table_name = 'profiles'
       and column_name = 'user_kind' and grantee = 'anon'
  ) then
    grant select (user_kind) on public.profiles to anon, authenticated;
  end if;
exception when undefined_object then null;
end $$;

comment on column public.profiles.user_kind is
  '用户身份：student=大学生, villager=村干部, teacher=指导老师。决定发帖/发需求的认证门槛。';

commit;

-- ---------------------------------------------------------------------------
-- （可选）若希望数据库层面也强制「学生发帖必须学籍认证」，
-- 把下面的 can_write 替换后执行即可。前端 already 做了软闸门，此步为加固，
-- 建议先在测试库验证、确认现有真实账号 user_kind 无误再上生产：
--
-- create or replace function public.can_write(p_kind text default 'content')
-- returns boolean language sql stable security definer set search_path = public, pg_temp as $$
--   select case
--     when auth.uid() is null then false
--     when p_kind = 'team' then exists (
--       select 1 from public.profiles p where p.id = auth.uid()
--         and (p.verify_status = 'verified' or (btrim(coalesce(p.nickname,'')) <> '' and btrim(coalesce(p.school,'')) <> ''))
--     )
--     else exists (
--       select 1 from public.profiles p where p.id = auth.uid()
--         and (
--           (p.user_kind = 'student' and p.verify_status = 'verified')
--           or (p.user_kind <> 'student' and btrim(coalesce(p.nickname,'')) <> '')
--         )
--     )
--   end;
-- $$;
