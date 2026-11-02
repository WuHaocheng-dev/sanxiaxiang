-- 校园认证体系 RBAC 验证（事务内执行，最后 ROLLBACK，不留测试数据）
-- 覆盖：未认证不能发帖/建队 → 不能自封已认证 → 提交认证 → 不能自己审自己
--       → 审核员通过 → 解锁写权限 → 撤销后重新上锁
--
-- 身份约定：
--   A = 3c1eecd0-bb28-444c-9ab5-7b8476c865ea（普通注册用户，verify_status='none'）
--   M = 4c5d8456-8e3a-4b25-98c4-c28765bc0b23（管理员，用于审核）
begin;

create temp table _t (step text, result text) on commit drop;
grant all on _t to authenticated, anon;

-- ---------- 1. A 未认证直接发帖（期望被 RLS 拒绝）----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"3c1eecd0-bb28-444c-9ab5-7b8476c865ea","role":"authenticated"}';

do $$
begin
  insert into public.posts (title, content, category, author_id, status)
  values ('未认证发帖测试', '正文', 'forum', '3c1eecd0-bb28-444c-9ab5-7b8476c865ea', 'pending');
  insert into _t values ('1 未认证发帖', 'ALLOWED ← 有漏洞');
exception when others then
  insert into _t values ('1 未认证发帖', 'DENIED ' || SQLSTATE || ' ← 预期');
end $$;

-- ---------- 2. A 未认证建队（期望被 RLS 拒绝）----------
do $$
begin
  insert into public.teams (name, description, school, province, creator_id, join_policy, max_members, status)
  values ('未认证建队测试', 'x', '测试大学', '甘肃',
          '3c1eecd0-bb28-444c-9ab5-7b8476c865ea', 'open', 5, 'forming');
  insert into _t values ('2 未认证建队', 'ALLOWED ← 有漏洞');
exception when others then
  insert into _t values ('2 未认证建队', 'DENIED ' || SQLSTATE || ' ← 预期');
end $$;

-- ---------- 3. A 直接把自己改成已认证（期望被触发器回滚）----------
do $$
begin
  update public.profiles set verify_status = 'verified' where id = auth.uid();
exception when others then null;
end $$;
insert into _t
select '3 自封已认证（期望 none）',
       coalesce((select verify_status from public.profiles
                  where id = '3c1eecd0-bb28-444c-9ab5-7b8476c865ea'), 'NONE');

-- ---------- 4. A 提交认证材料 ----------
insert into _t
select '4 A 提交认证（期望 pending）',
       (public.verify_submit('张三', '西北农林科技大学', '信息工程学院', '计算机科学与技术',
                             '大三', 2023, '2023014567', null, null, null))::text;

insert into _t
select '4b profiles 状态已置 pending',
       coalesce((select verify_status from public.profiles
                  where id = '3c1eecd0-bb28-444c-9ab5-7b8476c865ea'), 'NONE');

-- ---------- 5. A 重复提交（期望 PENDING 拒绝）----------
insert into _t
select '5 重复提交（期望 PENDING）',
       (public.verify_submit('张三', '西北农林科技大学', null, null, null, null, '2023014567', null, null, null))::text;

-- ---------- 6. A 越权读待审队列（期望 FORBIDDEN）----------
insert into _t
select '6 普通用户看待审队列（期望 FORBIDDEN）',
       (public.verify_queue('pending'))::text;

-- ---------- 7. A 自己审批自己（期望 FORBIDDEN）----------
insert into _t
select '7 A 自己审批自己（期望 FORBIDDEN）',
       (public.verify_review(
          (select id from public.verification_requests
            where user_id = '3c1eecd0-bb28-444c-9ab5-7b8476c865ea'), true, '我自己通过'))::text;

-- ---------- 8. A 直接读全表（期望只看到自己那一行）----------
insert into _t
select '8 A 能读到的申请条数（期望 1）',
       (select count(*)::text from public.verification_requests);

-- ---------- 9. 管理员看待审队列 ----------
set local request.jwt.claims = '{"sub":"4c5d8456-8e3a-4b25-98c4-c28765bc0b23","role":"authenticated"}';
insert into _t
select '9 管理员待审条数（期望 ≥1）',
       coalesce((public.verify_queue('pending')->>'items')::jsonb -> 0 ->> 'real_name',
                'EMPTY');

-- ---------- 10. 管理员审核通过 ----------
insert into _t
select '10 管理员通过（期望 approved）',
       (public.verify_review(
          (select id from public.verification_requests
            where user_id = '3c1eecd0-bb28-444c-9ab5-7b8476c865ea' and status = 'pending'),
          true, '材料清晰'))::text;

-- ---------- 11. A 认证后发帖（期望成功）----------
set local request.jwt.claims = '{"sub":"3c1eecd0-bb28-444c-9ab5-7b8476c865ea","role":"authenticated"}';
do $$
begin
  insert into public.posts (title, content, category, author_id, status)
  values ('认证后发帖测试', '正文', 'forum', '3c1eecd0-bb28-444c-9ab5-7b8476c865ea', 'pending');
  insert into _t values ('11 认证后发帖', 'ALLOWED ← 预期');
exception when others then
  insert into _t values ('11 认证后发帖', 'DENIED ' || SQLSTATE || ' ← 异常');
end $$;

-- ---------- 12. A 认证后建队（期望成功）----------
do $$
begin
  insert into public.teams (name, description, school, province, creator_id, join_policy, max_members, status)
  values ('认证后建队测试', 'x', '西北农林科技大学', '甘肃',
          '3c1eecd0-bb28-444c-9ab5-7b8476c865ea', 'open', 5, 'forming');
  insert into _t values ('12 认证后建队', 'ALLOWED ← 预期');
exception when others then
  insert into _t values ('12 认证后建队', 'DENIED ' || SQLSTATE || ' ← 异常');
end $$;

-- ---------- 13. 管理员撤销认证 ----------
set local request.jwt.claims = '{"sub":"4c5d8456-8e3a-4b25-98c4-c28765bc0b23","role":"authenticated"}';
insert into _t
select '13 撤销认证（期望 ok）',
       (public.verify_revoke('3c1eecd0-bb28-444c-9ab5-7b8476c865ea', '测试撤销'))::text;

-- ---------- 14. 撤销后重新上锁 ----------
set local request.jwt.claims = '{"sub":"3c1eecd0-bb28-444c-9ab5-7b8476c865ea","role":"authenticated"}';
do $$
begin
  insert into public.posts (title, content, category, author_id, status)
  values ('撤销后发帖测试', '正文', 'forum', '3c1eecd0-bb28-444c-9ab5-7b8476c865ea', 'pending');
  insert into _t values ('14 撤销后发帖', 'ALLOWED ← 有漏洞');
exception when others then
  insert into _t values ('14 撤销后发帖', 'DENIED ' || SQLSTATE || ' ← 预期');
end $$;

-- ---------- 15. 非管理员不能撤销他人认证 ----------
insert into _t
select '15 普通用户撤销他人（期望 FORBIDDEN）',
       (public.verify_revoke('4c5d8456-8e3a-4b25-98c4-c28765bc0b23', '搞事'))::text;

reset role;
select step, result from _t order by step;

rollback;
