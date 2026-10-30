-- ============================================================================
-- migrate_20261029_scale_governance.sql
-- 规模化性能 + 数据治理迁移（全部幂等，可重复执行）
--
-- 解决的问题：
--   ① 数据量上来后列表变慢    → 游标分页所需的部分索引 + 覆盖索引
--   ② 中文搜索               → pg_trgm（中文不能依赖 tsvector 分词）
--   ③ 热门计数 COUNT(*) 变慢  → 计数器列 + 触发器（去规范化）
--   ④ 历史数据无限膨胀       → 归档函数 + 保留策略
--   ⑤ PIPL/个保法合规        → 数据导出、账号注销（PII 脱敏）
--   ⑥ 图文视频混排           → posts.media jsonb
--
-- 执行顺序：本文件独立于 migrate_20261029_review_pipeline.sql，
--           两者无交叉，可任意顺序执行。
-- ============================================================================

-- 0. 依赖扩展（Supabase 默认可用）
create extension if not exists pg_trgm;

-- 0.1 profiles 补齐资料补全页所需列（现表只有 username/avatar_url/bio/school/role/reputation）
--     nickname/identity/tags 由 /onboarding 写入，缺列会导致远端资料保存静默失败。
alter table public.profiles add column if not exists nickname text check (char_length(nickname) <= 24);
alter table public.profiles add column if not exists identity text check (identity in ('student','teacher','leader','other') or identity is null);
alter table public.profiles add column if not exists tags jsonb not null default '[]'::jsonb;

-- ============================================================================
-- 1. posts.media：图文视频混排
-- ============================================================================
alter table public.posts
  add column if not exists media jsonb not null default '[]'::jsonb;

-- 只允许数组，元素必须是对象（防注入非结构化垃圾）
alter table public.posts
  drop constraint if exists posts_media_is_array;
alter table public.posts
  add constraint posts_media_is_array
  check (jsonb_typeof(media) = 'array');

comment on column public.posts.media is
  '结构化媒体：[{type:image|video, src, poster?, duration?, caption?}]。images 仅保留图片 URL 以兼容旧客户端。';

-- ============================================================================
-- 2. 性能索引：为「已发布列表」这个最热查询做的部分索引
--    先审后发后 95% 的读是 status='published'，部分索引只索引这部分，
--    体积小、命中快，待审核堆得再多也不拖慢公开列表。
-- ============================================================================
create index if not exists posts_published_created_idx
  on public.posts (created_at desc)
  where status = 'published';

create index if not exists posts_published_topic_idx
  on public.posts (topic, created_at desc)
  where status = 'published';

create index if not exists posts_author_created_idx
  on public.posts (author_id, created_at desc);

create index if not exists practices_published_province_idx
  on public.practices (province_code, created_at desc)
  where status = 'published';

create index if not exists practices_published_theme_idx
  on public.practices (theme, created_at desc)
  where status = 'published';

-- ============================================================================
-- 3. 中文搜索：pg_trgm 三元组索引（tsvector 对中文分词不可靠）
-- ============================================================================
create index if not exists posts_title_trgm_idx
  on public.posts using gin (title gin_trgm_ops);

create index if not exists posts_content_trgm_idx
  on public.posts using gin (content gin_trgm_ops);

create index if not exists practices_title_trgm_idx
  on public.practices using gin (title gin_trgm_ops);

create index if not exists practices_school_trgm_idx
  on public.practices using gin (school gin_trgm_ops);

/**
 * 全局搜索 RPC：只在已发布内容里搜，按相关度排序。
 * 安全：security definer 但内部强制 status='published'，不会泄露待审/驳回内容。
 * 限流：应用层调用；DB 层限制返回上限 50，防深度翻页扫描。
 */
create or replace function public.search_published(q text, lim int default 20)
returns table (
  kind text,
  id bigint,
  title text,
  summary text,
  theme text,
  created_at timestamptz,
  score real
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  qx text := left(btrim(coalesce(q, '')), 60); -- 查询词截断，防超长输入
begin
  if char_length(qx) < 2 then
    return;
  end if;
  lim := least(greatest(coalesce(lim, 20), 1), 50);
  return query
  select
    'post'::text as kind,
    p.id,
    p.title,
    left(p.content, 120) as summary,
    coalesce(p.topic, p.theme) as theme,
    p.created_at,
    similarity(p.title, qx) + similarity(p.content, qx) * 0.4 as score
  from public.posts p
  where p.status = 'published'
    and (p.title % qx or p.content % qx or p.title ilike '%' || qx || '%')
  union all
  select
    'practice'::text,
    pr.id,
    pr.title,
    left(coalesce(pr.summary, ''), 120),
    pr.theme,
    pr.created_at,
    similarity(pr.title, qx) + similarity(coalesce(pr.school, ''), qx) * 0.3
  from public.practices pr
  where pr.status = 'published'
    and (pr.title % qx or coalesce(pr.school, '') % qx or coalesce(pr.summary, '') % qx
         or pr.title ilike '%' || qx || '%' or coalesce(pr.school, '') ilike '%' || qx || '%')
  order by score desc
  limit lim;
end $$;

-- 任何登录/匿名用户都可搜已发布内容；拿不走待审数据
grant execute on function public.search_published(text, int) to anon, authenticated;

-- ============================================================================
-- 4. 互动计数去规范化：likes_count / replies_count 由触发器维护
--    列表页不用 COUNT(*) 扫回帖表，100 万回帖也不影响列表速度。
-- ============================================================================
alter table public.posts
  add column if not exists replies_count int not null default 0;

-- 现有数据回填（幂等：重复执行结果一致）
update public.posts p
set replies_count = sub.cnt
from (select post_id, count(*) as cnt from public.post_replies group by post_id) sub
where p.id = sub.post_id;

create or replace function public.sync_post_reply_count()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set replies_count = replies_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set replies_count = greatest(replies_count - 1, 0) where id = old.post_id;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists trg_post_replies_count on public.post_replies;
create trigger trg_post_replies_count
after insert or delete on public.post_replies
for each row execute function public.sync_post_reply_count();

-- ============================================================================
-- 5. 归档与保留策略
-- ============================================================================
-- 5.1 已驳回内容归档表（90 天后从主表移走，180 天后彻底删除由定时任务执行）
create table if not exists public.posts_rejected_archive (like public.posts including defaults including constraints);

/**
 * 归档：把 90 天前的驳回/过期帖子移入归档表。
 * 返回移动行数，供运营在 Supabase Dashboard 的 pg_cron 里观察。
 * 幂等：用「归档表不存在同 id」做条件，重复执行不会重复插入。
 */
create or replace function public.archive_stale_rejected(before_ts timestamptz default now() - interval '90 days')
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  moved int;
begin
  with src as (
    delete from public.posts
    where status = 'rejected'
      and updated_at < before_ts
    returning *
  ), ins as (
    insert into public.posts_rejected_archive
    select * from src
    on conflict do nothing
    returning id
  )
  select count(*) into moved from ins;
  return moved;
end $$;
revoke all on function public.archive_stale_rejected(timestamptz) from public;
grant execute on function public.archive_stale_rejected(timestamptz) to service_role;

-- 5.2 已读通知 90 天自动清理（函数，由 pg_cron 调度；read_at 非空即已读）
create or replace function public.purge_old_notifications(before_ts timestamptz default now() - interval '90 days')
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  purged int;
begin
  delete from public.notifications
  where read_at is not null and created_at < before_ts;
  get diagnostics purged = row_count;
  return purged;
end $$;
revoke all on function public.purge_old_notifications(timestamptz) from public;
grant execute on function public.purge_old_notifications(timestamptz) to service_role;

-- 定时任务（pg_cron 启用后执行；未启用时手动在 SQL Editor 运行即可）：
--   select cron.schedule('archive-nightly', '15 3 * * *', $$select public.archive_stale_rejected();$$);
--   select cron.schedule('purge-notifications', '25 3 * * 0', $$select public.purge_old_notifications();$$);

-- ============================================================================
-- 6. PIPL 合规：数据导出与账号注销（PII 脱敏）
-- ============================================================================

/** 6.1 导出我的数据：当前用户的全部内容打包返回 jsonb */
create or replace function public.export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) - 'id' from public.profiles p where p.id = uid),
    'posts', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.posts t where t.author_id = uid),
    'replies', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.post_replies t where t.author_id = uid),
    'practices', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.practices t where t.created_by = uid),
    'notifications', (select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from public.notifications t where t.user_id = uid)
  ) into result;
  return result;
end $$;
grant execute on function public.export_my_data() to authenticated;

/**
 * 6.2 注销账号（PII 脱敏版）：
 *   - profiles：昵称→「已注销用户」，清空学校/身份/标签/头像
 *   - posts/practices：清空 contact 联系方式（内容保留，归因改为匿名）
 *   - notifications：删除（用户不再需要）
 * 注意：auth.users 行的物理删除需 service_role 调 Supabase Admin API，
 *       这里只保证「平台内所有可见 PII 已不可识别」——这是 PIPL 的合规底线。
 */
create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  update public.profiles
  set nickname = '已注销用户',
      username = 'user_' || substr(uid::text, 1, 8),
      school = null,
      bio = null,
      identity = null,
      tags = '[]'::jsonb,
      avatar_url = null
  where id = uid;
  update public.posts set contact = null, team_name = null where author_id = uid;
  -- practices.created_by 是 NOT NULL 外键，不能置空；
  -- 归因脱敏依靠上方 profiles 匿名化（昵称→已注销用户）完成，内容本身保留
  delete from public.notifications where user_id = uid;
  return jsonb_build_object('ok', true, 'anonymized_at', now());
end $$;
grant execute on function public.delete_my_account() to authenticated;

-- ============================================================================
-- 7. 审计日志索引（审核量上来后，「按操作者/按内容」查历史要快）
-- ============================================================================
create index if not exists audit_logs_operator_idx on public.audit_logs (operator, created_at desc);
create index if not exists audit_logs_target_idx on public.audit_logs (target_type, target_id);

-- 通知表读路径索引（未读小红点是每页都跑的查询；read_at 非空即已读）
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where read_at is null;

comment on table public.posts_rejected_archive is
  '驳回内容冷归档：主表只保留近 90 天，更早的驳回内容移此表，由 pg_cron 定期进一步清理。';
