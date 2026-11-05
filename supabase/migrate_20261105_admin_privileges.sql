-- ============================================================
-- 管理员特权：免认证 + 全功能放行
-- ============================================================
-- 背景（2026-11-05）：
--   管理员账号要先完成学籍认证才能建队 / 发需求，等于让最该能操作的人
--   卡在门口。而管理员在公开场合又必须表现得和普通同学一样（不能被认出身份），
--   所以不能靠「把 verify_status 改成 verified」来绕过 —— 那会在资料页留下
--   「已认证」痕迹，且撤销认证后会失效。正确做法是在判定函数里认角色。
--
-- 改三处：
--   1) is_verified()：role = 'admin' 直接视为已验证
--   2) can_write() ：审核角色（admin / moderator）全功能放行
--   3) post_quota_left()：管理员不设发帖上限
--
-- 注意：这里只放宽「能不能做」，不放宽「别人看到什么」。
--   对外隐藏身份由前端处理（资料页不渲染管理员字样）。
--
-- 幂等：本文件可重复执行。
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. 认证判定：管理员免认证
--    这是最关键的一处 —— 建队、发需求、免审直发全都走这个函数，
--    所以只要它认角色，下游所有门槛同时放开。
-- ------------------------------------------------------------
create or replace function public.is_verified(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = coalesce(uid, auth.uid())
       and (
         p.verify_status = 'verified'
         -- 管理员：不需要学籍认证。也不会因此写坏 verify_status，
         -- 资料页对外仍显示普通身份。
         or p.role = 'admin'
       )
  );
$$;

comment on function public.is_verified(uuid) is
  '是否已完成认证。管理员（role=admin）一律视为已验证，免学籍认证。';

-- ------------------------------------------------------------
-- 2. 写入门票：审核角色全功能放行
-- ------------------------------------------------------------
create or replace function public.can_write(p_kind text default 'content')
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when auth.uid() is null then false

    -- 管理员 / 版主：不设门槛，任何写操作都放行
    when public.is_reviewer(auth.uid()) then true

    -- 建队 / 发需求：代表学校对外，必须有可信的学生身份
    when p_kind in ('team', 'demand') then public.is_verified()

    -- 发帖 / 回帖：填了名字就能写，靠额度和审核控制质量
    else exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and coalesce(btrim(p.nickname), '') <> ''
    )
  end;
$$;

-- ------------------------------------------------------------
-- 3. 发帖额度：管理员不设上限
--    给 9999 而不是「无限」，是因为返回类型是 integer，
--    上层拿它做 > 0 判断；给个大数不改变语义也不会溢出。
-- ------------------------------------------------------------
create or replace function public.post_quota_left()
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when exists (
      select 1 from public.profiles p
       where p.id = auth.uid() and p.role = 'admin'
    ) then 9999
    else greatest(
      0,
      (case when public.is_verified() then 20 else 3 end)
      - (
          select count(*)::int
            from public.posts p
           where p.author_id = auth.uid()
             and p.created_at > now() - interval '1 day'
        )
    )
  end;
$$;

comment on function public.post_quota_left() is
  '当前用户 24 小时内还能发几条帖。管理员不限，认证 20，未认证 3。';

commit;
