-- ============================================================================
-- verify_migrations.sql —— 迁移执行结果自检（只读，不修改任何东西）
--
-- 用法：Supabase 控制台 → SQL Editor → 粘贴本文件全部内容 → Run
--       如果「状态」列全部是 OK，说明两份迁移都已成功执行。
--       任何一行 FAIL 就是缺项，把整张结果表截图/复制给我即可。
--
-- 覆盖：migrate_20261029_demands.sql 等 7 份迁移
--       migrate_20261029_review_pipeline.sql
--       migrate_20261029_scale_governance.sql
-- ============================================================================

with
-- ---------------------------------------------------------------- 列
cols as (
  select 'posts.media'        as item, '列' as kind, 'scale_governance' as src,
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='posts' and column_name='media') as ok
  union all select 'posts.replies_count', '列', 'scale_governance',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='posts' and column_name='replies_count')
  union all select 'practices.timeline', '列', 'practice_timeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='practices' and column_name='timeline')
  union all select 'post_replies.parent_id', '列', 'threaded_replies',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='post_replies' and column_name='parent_id')
  union all select 'posts.review_state', '列', 'review_pipeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='posts' and column_name='review_state')
  union all select 'posts.ai_label', '列', 'review_pipeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='posts' and column_name='ai_label')
  union all select 'posts.claimed_by', '列', 'review_pipeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='posts' and column_name='claimed_by')
  union all select 'posts.reviewed_at', '列', 'review_pipeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='posts' and column_name='reviewed_at')
  union all select 'posts.published_at', '列', 'review_pipeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='posts' and column_name='published_at')
  union all select 'practices.review_state', '列', 'review_pipeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='practices' and column_name='review_state')
  union all select 'practices.ai_label', '列', 'review_pipeline',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='practices' and column_name='ai_label')
  union all select 'profiles.nickname', '列', 'scale_governance',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='profiles' and column_name='nickname')
  union all select 'profiles.identity', '列', 'scale_governance',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='profiles' and column_name='identity')
  union all select 'profiles.tags', '列', 'scale_governance',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='profiles' and column_name='tags')
),
-- ---------------------------------------------------------------- 表
tbls as (
  select 'posts_rejected_archive' as item, '表' as kind, 'scale_governance' as src,
         exists(select 1 from information_schema.tables
                where table_schema='public' and table_name='posts_rejected_archive') as ok
  union all select 'bad_words', '表', 'schema.sql §21',
         exists(select 1 from information_schema.tables
                where table_schema='public' and table_name='bad_words')
  union all select 'audit_logs', '表', 'schema.sql',
         exists(select 1 from information_schema.tables
                where table_schema='public' and table_name='audit_logs')
),
-- ---------------------------------------------------------------- 函数
fns as (
  select 'is_moderator' as item, '函数' as kind, 'review_pipeline' as src,
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='is_moderator') as ok
  union all select 'review_decide', '函数', 'review_pipeline',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='review_decide')
  union all select 'record_ai_screen', '函数', 'review_pipeline',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='record_ai_screen')
  union all select 'audit_append_only', '函数', 'review_pipeline',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='audit_append_only')
  union all select 'notify_author_on_decision', '函数', 'review_pipeline',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='notify_author_on_decision')
  union all select 'search_published', '函数', 'scale_governance',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='search_published')
  union all select 'sync_post_reply_count', '函数', 'scale_governance',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='sync_post_reply_count')
  union all select 'export_my_data', '函数', 'scale_governance',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='export_my_data')
  union all select 'delete_my_account', '函数', 'scale_governance',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='delete_my_account')
  union all select 'archive_stale_rejected', '函数', 'scale_governance',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='archive_stale_rejected')
  union all select 'purge_old_notifications', '函数', 'scale_governance',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='purge_old_notifications')
  union all select 'filter_bad_words', '函数', 'schema.sql §21',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='filter_bad_words')
),
-- ---------------------------------------------------------------- 触发器
trgs as (
  select 'trg_audit_append_only' as item, '触发器' as kind, 'review_pipeline' as src,
         exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relname='audit_logs'
                  and t.tgname='trg_audit_append_only') as ok
  union all select 'trg_posts_decision_notify', '触发器', 'review_pipeline',
         exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relname='posts'
                  and t.tgname='trg_posts_decision_notify')
  union all select 'trg_practices_decision_notify', '触发器', 'review_pipeline',
         exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relname='practices'
                  and t.tgname='trg_practices_decision_notify')
  union all select 'trg_post_replies_count', '触发器', 'scale_governance',
         exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relname='post_replies'
                  and t.tgname='trg_post_replies_count')
  union all select 'trg_filter_bad_words(posts)', '触发器', 'schema.sql §21',
         exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relname='posts'
                  and t.tgname like '%bad_word%')
),
-- ---------------------------------------------------------------- 索引
idxs as (
  select 'idx_posts_review' as item, '索引' as kind, 'review_pipeline' as src,
         exists(select 1 from pg_indexes where schemaname='public' and indexname='idx_posts_review') as ok
  union all select 'idx_prac_review', '索引', 'review_pipeline',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='idx_prac_review')
  union all select 'posts_published_created_idx', '索引', 'scale_governance',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='posts_published_created_idx')
  union all select 'posts_title_trgm_idx', '索引', 'scale_governance',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='posts_title_trgm_idx')
  union all select 'practices_title_trgm_idx', '索引', 'scale_governance',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='practices_title_trgm_idx')
  union all select 'notifications_user_unread_idx', '索引', 'scale_governance',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='notifications_user_unread_idx')
  union all select 'audit_logs_operator_idx', '索引', 'scale_governance',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='audit_logs_operator_idx')
),
-- ---------------------------------------------------------------- 扩展
exts as (
  select 'pg_trgm' as item, '扩展' as kind, 'scale_governance' as src,
         exists(select 1 from pg_extension where extname='pg_trgm') as ok
),
demands_checks as (
  select 'demands' as item, '表' as kind, 'demands' as src,
         exists(select 1 from information_schema.tables where table_schema='public' and table_name='demands')
  union all select 'demand_claims', '表', 'demands',
         exists(select 1 from information_schema.tables where table_schema='public' and table_name='demand_claims')
  union all select 'demand_contacts', '表', 'demands',
         exists(select 1 from information_schema.tables where table_schema='public' and table_name='demand_contacts')
  union all select 'trg_demands_claim_count', '触发器', 'demands',
         exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relname='demand_claims' and t.tgname='trg_demands_claim_count')
  union all select 'demands_feed_idx', '索引', 'demands',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='demands_feed_idx')
  union all select 'practices.demand_id', '列', 'demands',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='practices' and column_name='demand_id')
  union all select 'demands.verify_status', '列', 'demand_verify',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='demands' and column_name='verify_status')
  union all select 'audit_logs.detail', '列', 'demand_verify',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='audit_logs' and column_name='detail')
  union all select 'demand_verify()', '函数', 'demand_verify',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='demand_verify')
),
all_checks as (
  select * from cols
  union all select * from tbls
  union all select * from fns
  union all select * from trgs
  union all select * from idxs
  union all select * from exts
  union all select * from demands_checks
)
select
  kind                                        as "类型",
  item                                        as "检查项",
  src                                         as "来源迁移",
  case when ok then 'OK' else 'FAIL 缺失' end as "状态"
from all_checks
order by ok asc, kind, item;

-- ============================================================================
-- 附：数据健康度快照（想看得更细可以单独跑这一段）
-- ============================================================================
-- select
--   count(*)                                                        as "帖子总数",
--   count(*) filter (where status = 'published')                    as "已发布",
--   count(*) filter (where status = 'pending')                      as "待审",
--   count(*) filter (where review_state = 'queued')                 as "审核队列中",
--   count(*) filter (where ai_label = 'pending')                    as "AI 未判定",
--   count(*) filter (where media <> '[]'::jsonb)                    as "含媒体"
-- from public.posts;
