-- migrate_20261105_contact_column_lockdown_v2.sql
-- 承上一版：只 revoke select (contact) 是不够的。
--   PostgreSQL 里表级 SELECT 覆盖列级授权，has_column_privilege 仍返回 true，
--   所以必须「先撤销表级 SELECT，再逐列 GRANT」——这也是 profiles 表已有的做法。
--
-- 关键点：逐列授权时用 information_schema 动态生成「除 contact 以外的全部列」，
-- 不手写列清单，避免漏列导致前端某个查询突然 401。
-- 代价：以后新增列需要单独 grant（迁移时记得带上），这一点写在注释里提醒。
--
-- 整个过程放在 DO 块里执行，同一事务，不会出现「撤了还没授」的中间态把站点读挂。

do $$
declare
  cols text;
begin
  /* ---- posts ---- */
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'posts' and column_name <> 'contact';

  if cols is null then
    raise exception '生成 posts 列清单失败';
  end if;

  revoke select on public.posts from anon, authenticated;
  execute format('grant select (%s) on public.posts to anon, authenticated', cols);

  /* ---- practices ---- */
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'practices' and column_name <> 'contact';

  if cols is null then
    raise exception '生成 practices 列清单失败';
  end if;

  revoke select on public.practices from anon, authenticated;
  execute format('grant select (%s) on public.practices to anon, authenticated', cols);

  /* service_role 保持整表可读：后台与 edge function 依赖它 */
  grant select on public.posts to service_role;
  grant select on public.practices to service_role;

  raise notice '已收回 posts/practices 的 contact 列读取权限';
end
$$;

-- 自检：contact 应为 false，其余列应为 true
select 'posts' as tbl,
       has_column_privilege('anon', 'public.posts', 'contact', 'SELECT') as anon_contact,
       has_column_privilege('authenticated', 'public.posts', 'contact', 'SELECT') as auth_contact,
       has_column_privilege('anon', 'public.posts', 'title', 'SELECT') as anon_title,
       has_column_privilege('anon', 'public.posts', 'content', 'SELECT') as anon_content
union all
select 'practices',
       has_column_privilege('anon', 'public.practices', 'contact', 'SELECT'),
       has_column_privilege('authenticated', 'public.practices', 'contact', 'SELECT'),
       has_column_privilege('anon', 'public.practices', 'title', 'SELECT'),
       has_column_privilege('anon', 'public.practices', 'summary', 'SELECT');
