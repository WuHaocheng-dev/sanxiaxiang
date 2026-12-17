-- ============================================================================
-- 三下乡平台 · 安全与契约修复迁移脚本（2026-10-29）
--
-- 用法：Supabase Dashboard → SQL Editor → 整份粘贴 → Run
-- 特性：全部幂等，可重复执行；已按依赖顺序排列，请勿打乱步骤
--
-- 背景：
--   ① practices 表缺 summary/outputs/pitfalls/contact 列（前端一直在收集，表里没地方存）
--   ② posts/practices 的 contact（手机号/微信）对全访客泄露（RLS 只管行不管列）
--   ③ practices 状态枚举 approved 与 posts 的 published 不一致（审核「通过」必违反 check）
--   ④ 管理员审核队列需要一条能读联系方式的安全通道
-- ============================================================================

-- ① 补列：先保证后续 grant/rpc 引用的每一列都存在（幂等，存在则跳过）
alter table public.practices
  add column if not exists summary  text,
  add column if not exists outputs  jsonb not null default '[]'::jsonb,
  add column if not exists pitfalls jsonb not null default '[]'::jsonb,
  add column if not exists contact  text,
  add column if not exists cover    text;

alter table public.posts
  add column if not exists review_note text,
  add column if not exists likes_count integer not null default 0;

-- ② posts 联系方式列级收紧：回收整表 SELECT，按列授权（不含 contact）
revoke select on public.posts from anon, authenticated;
grant select (id, author_id, title, content, category, topic, team_name, images,
              likes_count, is_pinned, status, review_note, created_at, updated_at)
  on public.posts to anon, authenticated;

-- ③ practices 列级收紧（不含 contact）
revoke select on public.practices from anon, authenticated;
grant select (id, title, school, team_name, theme, province_code, city_code, county_code,
              province, city, location, service_target, start_date, end_date,
              duration_hours, member_count, status, cover, summary, outputs, pitfalls,
              created_by, created_at, updated_at)
  on public.practices to anon, authenticated;

-- ④ 状态枚举统一：先迁移存量 approved → published（否则新约束校验存量行会失败），再换约束
update public.practices set status = 'published' where status = 'approved';
alter table public.practices drop constraint if exists practices_status_check;
alter table public.practices
  add constraint practices_status_check check (status in ('pending','published','rejected'));

-- ⑤ 审核工作台读取通道：security definer（owner 身份执行，绕过 RLS/列权限），
--    函数内自查 profiles.role，非 moderator/admin 直接拒绝。
--    返回帖子+档案全状态近 200 条，前端按 tab 本地筛选。
create or replace function public.get_review_queue()
returns setof jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('moderator','admin')
  ) then
    raise exception 'forbidden: moderator role required';
  end if;

  return query
    select to_jsonb(t) from (
      (select 'forum'::text as kind, p.id, p.title,
              p.content as summary, p.team_name as author,
              p.contact, p.images, null::text as province, null::text as city,
              p.status, p.created_at
       from public.posts p
       where p.category = 'forum'
       order by p.created_at desc
       limit 200)
      union all
      (select 'practice'::text, pr.id, pr.title,
              pr.summary, pr.team_name as author,
              pr.contact, '[]'::jsonb as images,
              coalesce(pr.province, pr.province_code) as province,
              coalesce(pr.city, pr.city_code) as city,
              pr.status, pr.created_at
       from public.practices pr
       order by pr.created_at desc
       limit 200)
    ) t;
end
$$;

revoke all on function public.get_review_queue() from public, anon;
grant execute on function public.get_review_queue() to authenticated;

-- ============================================================================
-- 执行后自检（逐条在 SQL Editor 跑，结果应符合注释预期）：
--
--   select id, title from posts limit 1;
--     → 正常返回（公开列不受影响）
--
--   select contact from posts limit 1;
--     → 应报错 permission denied for column contact（泄露口已堵死）
--
--   select get_review_queue();
--     → 未登录/普通用户应报错 forbidden；管理员账号调用应返回队列 JSON
--
-- 前端验证路径：登录投稿 → 管理员后台看到待审（含联系方式）→ 通过 → 前台可见
-- ============================================================================
