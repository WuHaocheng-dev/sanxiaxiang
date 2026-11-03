-- 注销账号（2026-11-03 / 序号 20261111）
--
-- 背景：隐私政策里写了「注销后 30 日内删除账号与全部个人数据」，
-- 但产品里没有这个入口，也没有对应的数据删除路径 —— 这是合规硬伤。
--
-- 难点有三：
--   ① 前端拿的是 anon key，删不了 auth.users（只有 service_role 能）；
--   ② profiles 被十几张表用外键引用，其中既有 CASCADE 也有 SET NULL，
--      而 audit_logs.operator_id 的 SET NULL 会被 append-only 触发器 raise；
--   ③ 私信（dm_threads.pair_key）和关注（follows.follower_id/subject）
--      把 uid 存成 text，没有外键，级联带不走。
--
-- 方案：一个 SECURITY DEFINER 函数，收口所有删除动作。
--   - 以函数 owner 身份运行，因此能删 auth.users；
--   - 事务内打开 sx.audit_maintenance，让审计记录允许「操作者置空」，
--     但历史审计条目本身保留（这是运营追溯需要，且不含个人身份信息）；
--   - text 类型的 uid 引用手动清；
--   - 前端只调用 rpc，密钥不出服务端。
--
-- 安全：只允许 authenticated 调用，且只能删自己（auth.uid() 内部取，不接受参数）。

create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid    uuid := auth.uid();
  mail   text;
  n_post int := 0;
begin
  if uid is null then
    raise exception '未登录，无法注销';
  end if;

  select email into mail from auth.users where id = uid;

  -- 审计表放行本事务内的「操作者置空」（set_config 第三参数 true = 仅当前事务）
  perform set_config('sx.audit_maintenance', 'on', true);

  -- ---- 1. text 类型存 uid 的表，没有外键，必须手动清 ----
  delete from public.dm_messages
   where thread_id in (select id from public.dm_threads
                        where position(uid::text in pair_key) > 0);
  delete from public.dm_threads where position(uid::text in pair_key) > 0;
  delete from public.follows where follower_id = uid::text or subject = uid::text;

  -- ---- 2. 无外键的 uuid 表，手动清 ----
  delete from public.verification_requests where user_id = uid;
  delete from public.posts_rejected_archive where author_id = uid;
  delete from public.ai_messages where user_id = uid;
  delete from public.school_email_codes where user_id = uid;
  delete from public.user_school_emails where user_id = uid;
  delete from public.wx_login_tickets where user_id = uid;
  delete from public.user_badges where user_id = uid;
  delete from public.demand_claims where user_id = uid;

  -- ---- 3. 统计一下要删的内容，便于给用户回执 ----
  select count(*) into n_post from public.posts where author_id = uid;

  -- ---- 4. 删 profile：posts / likes / favorites / notifications /
  --         team_members / teams / practices / resources / reports / post_replies
  --         都是 CASCADE 或 SET NULL，跟着走 ----
  delete from public.profiles where id = uid;

  -- ---- 5. 最后删登录账号（profiles 先删，否则外键 NO ACTION 会拦） ----
  delete from auth.users where id = uid;

  -- ---- 6. 留一条不含个人身份信息的注销记录 ----
  -- 注意 result 必须落在 audit_logs_result_check 允许的取值里（'success'），
  -- 写 'ok' 会整笔事务回滚 —— 现场踩过一次。
  insert into public.audit_logs (action, target_type, target_id, result, detail)
  values ('account_delete', 'user', uid::text, 'success',
          '用户主动注销，帖子 ' || n_post || ' 篇一并删除');

  return jsonb_build_object('ok', true, 'posts', n_post);
end;
$$;

-- Supabase 默认会把 execute 授给 anon/authenticated 两个角色，
-- 只 revoke public 不够，必须把 anon 单独收回来。
revoke all on function public.delete_my_account() from public;
revoke all on function public.delete_my_account() from anon;
grant execute on function public.delete_my_account() to authenticated;

-- 验证：函数已就位、权限正确
select p.proname,
       p.prosecdef as security_definer,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_can_call,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_call
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'delete_my_account';
