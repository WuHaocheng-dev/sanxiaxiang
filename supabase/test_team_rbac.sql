-- 队伍 RBAC 全链路验证（事务内执行，最后 ROLLBACK，不留测试数据）
-- 覆盖：建队自动成队长 → 申请制入队 → 审批 → 设副队 → 拒越权 → 转让 → 解散
begin;

create temp table _t (step text, result text) on commit drop;
grant all on _t to authenticated, anon;

-- 两个已存在的真实用户：
--   A = 4c5d8456-8e3a-4b25-98c4-c28765bc0b23（建队者）
--   B = 0c3f87b1-3860-44d6-94cd-912d8d6864a5（申请者）

-- ---------- 1. A 建队（approval 模式）----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"4c5d8456-8e3a-4b25-98c4-c28765bc0b23","role":"authenticated"}';

insert into public.teams (name, description, school, province, creator_id, join_policy, max_members, status)
values ('RBAC测试队-勿删', '自动化权限验证用', '测试大学', '甘肃',
        '4c5d8456-8e3a-4b25-98c4-c28765bc0b23', 'approval', 5, 'forming');

insert into _t
select '1 建队后自动成为队长',
       coalesce((select role from public.team_members
                  where team_id = (select id from public.teams where name='RBAC测试队-勿删')
                    and user_id = '4c5d8456-8e3a-4b25-98c4-c28765bc0b23'), 'NONE');

-- ---------- 2. B 申请加入 ----------
set local request.jwt.claims = '{"sub":"0c3f87b1-3860-44d6-94cd-912d8d6864a5","role":"authenticated"}';
insert into _t select '2 B 申请（期望 pending）', (public.team_join((select id from public.teams where name='RBAC测试队-勿删'), '我会剪片子'))::text;

-- ---------- 3. B 越权审批自己的申请 ----------
insert into _t
select '3 B 自己审批（期望 FORBIDDEN）',
       (public.team_review_join(
          (select id from public.team_members
            where user_id='0c3f87b1-3860-44d6-94cd-912d8d6864a5'
              and team_id=(select id from public.teams where name='RBAC测试队-勿删')), true))::text;

-- ---------- 4. B 越权转让队长 ----------
insert into _t
select '4 B 抢队长（期望 FORBIDDEN）',
       (public.team_transfer_leader((select id from public.teams where name='RBAC测试队-勿删'),
        '0c3f87b1-3860-44d6-94cd-912d8d6864a5'))::text;

-- ---------- 5. B 越权设自己为副队 ----------
insert into _t
select '5 B 自封副队（期望 FORBIDDEN）',
       (public.team_set_member_role((select id from public.teams where name='RBAC测试队-勿删'),
        '0c3f87b1-3860-44d6-94cd-912d8d6864a5', 'co_leader'))::text;

-- ---------- 6. A 审批通过 ----------
set local request.jwt.claims = '{"sub":"4c5d8456-8e3a-4b25-98c4-c28765bc0b23","role":"authenticated"}';
insert into _t
select '6 A 审批通过（期望 active）',
       (public.team_review_join(
          (select id from public.team_members
            where user_id='0c3f87b1-3860-44d6-94cd-912d8d6864a5'
              and team_id=(select id from public.teams where name='RBAC测试队-勿删')), true))::text;

-- ---------- 7. A 设 B 为副队长（验证 CHECK 修复）----------
insert into _t
select '7 A 设 B 为副队（曾必失败）',
       (public.team_set_member_role((select id from public.teams where name='RBAC测试队-勿删'),
        '0c3f87b1-3860-44d6-94cd-912d8d6864a5', 'co_leader'))::text;

insert into _t
select '7b 副队角色已落库',
       coalesce((select role from public.team_members
                  where user_id='0c3f87b1-3860-44d6-94cd-912d8d6864a5'
                    and team_id=(select id from public.teams where name='RBAC测试队-勿删')), 'NONE');

-- ---------- 8. 副队 B 试图罢免队长 A ----------
set local request.jwt.claims = '{"sub":"0c3f87b1-3860-44d6-94cd-912d8d6864a5","role":"authenticated"}';
insert into _t
select '8 副队移出队长（期望拒绝）',
       (public.team_remove_member((select id from public.teams where name='RBAC测试队-勿删'),
        '4c5d8456-8e3a-4b25-98c4-c28765bc0b23'))::text;

-- ---------- 9. 副队 B 审批（应当允许，但此时无人待审）----------
insert into _t
select '9 副队可调用审批接口',
       (public.team_review_join(999999, true))::text;

-- ---------- 10. A 转让队长 ----------
set local request.jwt.claims = '{"sub":"4c5d8456-8e3a-4b25-98c4-c28765bc0b23","role":"authenticated"}';
insert into _t
select '10 A 转让给 B',
       (public.team_transfer_leader((select id from public.teams where name='RBAC测试队-勿删'),
        '0c3f87b1-3860-44d6-94cd-912d8d6864a5'))::text;

insert into _t
select '10b creator_id 已换人',
       coalesce((select creator_id::text from public.teams where name='RBAC测试队-勿删'), 'NONE');

insert into _t
select '10c 角色互换正确',
       coalesce((select string_agg(p.nickname||':'||m.role, ', ' order by m.role)
                   from public.team_members m join public.profiles p on p.id=m.user_id
                  where m.team_id=(select id from public.teams where name='RBAC测试队-勿删')), 'NONE');

-- ---------- 11. 原队长 A 现在无权解散 ----------
insert into _t
select '11 A 反悔想解散（期望 FORBIDDEN）',
       (public.team_disband((select id from public.teams where name='RBAC测试队-勿删')))::text;

-- ---------- 12. 新队长 B 解散 ----------
set local request.jwt.claims = '{"sub":"0c3f87b1-3860-44d6-94cd-912d8d6864a5","role":"authenticated"}';
insert into _t
select '12 新队长解散',
       (public.team_disband((select id from public.teams where name='RBAC测试队-勿删')))::text;

insert into _t
select '12b 队伍与成员已清空',
       (select count(*)::text || ' 队伍 / ' ||
               (select count(*)::text from public.team_members
                 where team_id not in (select id from public.teams)) || ' 孤儿成员'
          from public.teams where name='RBAC测试队-勿删');

reset role;
select step, result from _t order by step;

rollback;
