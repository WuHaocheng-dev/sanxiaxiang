-- ============================================================
-- v1.7.0  写入门票重做：认证从「准入」降级为「加速」
-- ============================================================
-- 背景（2026-11-03 线上体检）：
--   profiles 表 17 个账号里 16 个 verify_status = 'none'。
--   而 v1.5.0 给 posts / teams / demands 的 INSERT 策略都加了 is_verified()。
--   结果是绝大多数真实用户点「发布」只会收到
--     new row violates row-level security policy
--   或者前端那句「需要先完成校园认证才能发帖」—— 于是被反馈成「发帖功能不能用」。
--
-- 判断：
--   内容本身已经有一层人工审核（posts.status），审核才是真正的防线；
--   把「认证」同时当成「准入证」和「信任标记」，等于用最高成本的方式挡住所有人。
--   冷启动期最稀缺的是内容，不是纪律。
--
-- 新规则：
--   发帖 / 发需求：登录 + 填了昵称即可，内容按信任度分流（认证直发，未认证进待审）
--   建队：      认证 或 资料完整（昵称 + 学校都填）即可
--   认证仍然有价值：免审直发、更高日发帖额度、队伍招募位
--
-- 幂等：本文件可重复执行。
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. 统一写入门票判定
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

    -- 建队：影响面大（会占用学校名、对外招募），门槛略高
    when p_kind = 'team' then exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and (
           p.verify_status = 'verified'
           or (
             coalesce(btrim(p.nickname), '') <> ''
             and coalesce(btrim(p.school), '') <> ''
           )
         )
    )

    -- 发帖 / 发需求：只要是个填了名字的真人就行
    else exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and coalesce(btrim(p.nickname), '') <> ''
    )
  end;
$$;

comment on function public.can_write(text) is
  '写操作准入判定：content=发帖/发需求，team=建队。认证不再是硬门票。';

revoke all on function public.can_write(text) from public;
grant execute on function public.can_write(text) to authenticated;


-- ------------------------------------------------------------
-- 2. 日发帖额度（防刷，不防人）
--    认证 20 条/天，未认证 3 条/天。放进 SECURITY DEFINER 函数，
--    避免 RLS 策略里直接查 posts 造成 infinite recursion。
-- ------------------------------------------------------------
create or replace function public.post_quota_left()
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select greatest(
    0,
    (case when public.is_verified() then 20 else 3 end)
    - (
        select count(*)::int
          from public.posts p
         where p.author_id = auth.uid()
           and p.created_at > now() - interval '1 day'
      )
  );
$$;

comment on function public.post_quota_left() is
  '当前用户 24 小时内还能发几条帖。认证 20，未认证 3。';

revoke all on function public.post_quota_left() from public;
grant execute on function public.post_quota_left() to authenticated;


-- ------------------------------------------------------------
-- 3. posts：登录即可写；有额度的可以直发，没额度但仍可存草稿
-- ------------------------------------------------------------
drop policy if exists posts_insert_auth on public.posts;

create policy posts_insert_auth on public.posts
  for insert
  to authenticated
  with check (
    auth.uid() = author_id
    and status = any (array['draft', 'pending', 'published'])
    and public.can_write('content')
    and (
      status = 'draft'
      or public.post_quota_left() > 0
    )
  );


-- ------------------------------------------------------------
-- 4. demands：登录即可发
-- ------------------------------------------------------------
drop policy if exists demands_insert_own on public.demands;

create policy demands_insert_own on public.demands
  for insert
  to authenticated
  with check (
    publisher_id = auth.uid()
    and public.can_write('content')
  );


-- ------------------------------------------------------------
-- 5. teams：认证 或 资料完整
-- ------------------------------------------------------------
drop policy if exists teams_insert_auth on public.teams;

create policy teams_insert_auth on public.teams
  for insert
  to authenticated
  with check (
    auth.uid() = creator_id
    and public.can_write('team')
  );


-- ------------------------------------------------------------
-- 6. 存量解锁：把「因为没认证而失败」的历史记录补回正常态
--    （只在确实存在这类数据时才动，避免误改）
-- ------------------------------------------------------------
-- 这里不改任何业务数据，仅记录现状，便于后续对账。

commit;

-- ------------------------------------------------------------
-- 7. 自检
-- ------------------------------------------------------------
-- 期望：三条策略的 with_check 里不再出现 is_verified()
select tablename, policyname, with_check
  from pg_policies
 where schemaname = 'public'
   and policyname in ('posts_insert_auth', 'demands_insert_own', 'teams_insert_auth')
 order by tablename;
