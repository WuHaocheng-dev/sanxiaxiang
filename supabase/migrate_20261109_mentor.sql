-- 导师入驻申请表补权限（2026-11-09）
-- 症状：老师提交入驻申请，页面显示成功，运营端一条也看不到。
-- 两个独立问题：
--   ① 前端把 teamsText / createdAt / id='ma-xxx' 原样插入
--      —— 列名是 teams_text / created_at，id 是 uuid，insert 必然失败，
--      再被 catch{} 吞掉退回 localStorage。已在 mentors.js 修掉。
--   ② 这张表只有一条 INSERT 策略，没有任何 SELECT 策略，
--      authenticated 也没有 SELECT 授权 —— 就算写进去了，审核台也读不出来。
-- 本脚本补 ②。

-- 1) 读：只给审核员（moderator / admin）
drop policy if exists mentor_apps_select_reviewer on public.mentor_applications;
create policy mentor_apps_select_reviewer on public.mentor_applications
  for select to authenticated
  using (public.is_reviewer());

-- 2) 改：审核员把状态从 pending 改成 approved / rejected
drop policy if exists mentor_apps_update_reviewer on public.mentor_applications;
create policy mentor_apps_update_reviewer on public.mentor_applications
  for update to authenticated
  using (public.is_reviewer())
  with check (public.is_reviewer());

-- 3) 收窄 INSERT 策略：原来是 to public + with check(true)，
--    等于任何人对任何字段都能写。表没有 user_id 列（老师可能还没注册），
--    所以无法按 auth.uid() 绑定，但至少要求 status 只能是 pending，
--    避免有人直接把 status 写成 approved 混过人工核实。
drop policy if exists mentor_apps_insert on public.mentor_applications;
create policy mentor_apps_insert on public.mentor_applications
  for insert to anon, authenticated
  with check (
    status = 'pending'
    and length(btrim(name)) between 2 and 20
    and length(btrim(school)) > 0
    and phone ~ '^1[0-9]{10}$'
  );

-- 4) 表级授权（缺了连 RLS 都走不到）
grant select, update on public.mentor_applications to authenticated;
grant insert on public.mentor_applications to anon, authenticated;

-- 验证
select
       (select count(*) from pg_policies p where p.tablename='mentor_applications') as policies,
       has_table_privilege('anon','public.mentor_applications','INSERT') as anon_ins,
       has_table_privilege('authenticated','public.mentor_applications','SELECT') as auth_sel,
       has_table_privilege('authenticated','public.mentor_applications','UPDATE') as auth_upd;
