-- migrate_20261207_security_definer_acl.sql
-- SECURITY DEFINER 审计后的收口（2026-12-07）
--
-- 结论：
--   1. 高风险运维函数（archive_stale_rejected / purge_old_notifications /
--      purge_rejected_archive / bump_views / record_ai_screen）已在 2026-11-05
--      与 2026-12-07 迁移中收为 service_role 专属，本次不重复。
--   2. 审核类函数（review_decide / get_review_queue / demand_verify /
--      verify_review / verify_queue / verify_revoke）都在函数体内自查
--      reviewer/moderator/admin，未发现低权限用户可越权改数据的路径。
--   3. 但三个判定函数接受任意 uid，且对 anon/authenticated 开放，可被用来
--      探测“某个账号是否认证/是否审核员”。本次改为只认当前登录用户，
--      管理员需要查他人时走后台 SQL，而不是公开 RPC。
--   4. 部分“只给 authenticated”的函数只 revoke 了 public，没有显式收回
--      anon。它们内部都有 auth.uid() 空值保护，属于 fail-closed，但 ACL
--      仍应写清楚，避免以后改函数体时误开。
--
-- 幂等：可重复执行。
-- 执行：Supabase Dashboard → SQL Editor → 整份粘贴 → Run。

begin;

-- ---------------------------------------------------------------------------
-- 1. 判定函数：只回答“当前登录用户自己”，不再接受任意 uid 探测
-- ---------------------------------------------------------------------------
create or replace function public.is_verified(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and p.id = coalesce(uid, auth.uid())
       and (p.verify_status = 'verified' or p.role = 'admin')
  );
$$;

comment on function public.is_verified(uuid) is
  '当前登录用户是否已验证（管理员视为已验证）。传入他人 uid 一律返回 false，防止角色探测。';

create or replace function public.is_reviewer(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and p.id = coalesce(uid, auth.uid())
       and p.role in ('moderator', 'admin')
  );
$$;

comment on function public.is_reviewer(uuid) is
  '当前登录用户是否审核员（moderator/admin）。传入他人 uid 一律返回 false。';

create or replace function public.is_moderator(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and p.id = uid
       and p.role in ('moderator', 'admin')
  );
$$;

comment on function public.is_moderator(uuid) is
  '当前登录用户是否为审核员；只认自己，防止匿名探测他人角色。';

-- 保持现有调用方：RLS / 审核函数都传 auth.uid() 或不传
grant execute on function public.is_verified(uuid) to anon, authenticated;
grant execute on function public.is_reviewer(uuid) to anon, authenticated;
revoke all on function public.is_moderator(uuid) from public, anon;
grant execute on function public.is_moderator(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. 只服务登录用户的函数：显式收回 anon
-- ---------------------------------------------------------------------------
revoke all on function public.can_write(text) from public, anon;
grant execute on function public.can_write(text) to authenticated;

revoke all on function public.post_quota_left() from public, anon;
grant execute on function public.post_quota_left() to authenticated;

revoke all on function public.demand_verify(uuid, text, text) from public, anon;
grant execute on function public.demand_verify(uuid, text, text) to authenticated;

revoke all on function public.send_dm(uuid, text) from public, anon;
grant execute on function public.send_dm(uuid, text) to authenticated;

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

revoke all on function public.verify_my_status() from public, anon;
grant execute on function public.verify_my_status() to authenticated;

revoke all on function public.verify_set_real_name(text) from public, anon;
grant execute on function public.verify_set_real_name(text) to authenticated;

revoke all on function public.mask_real_name(text) from public, anon;
grant execute on function public.mask_real_name(text) to authenticated;

commit;

-- ---------------------------------------------------------------------------
-- 3. 自检：所有 SECURITY DEFINER 函数及其 ACL
--    期望：
--      - 运维函数 anon/auth_exec = false，只有 service_role
--      - 公开卡片 get_user_public_card / search_published 允许 anon
--      - 其余业务 RPC 只允许 authenticated
-- ---------------------------------------------------------------------------
select p.proname,
       pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       p.proconfig as search_path
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.prosecdef
 order by p.proname;
