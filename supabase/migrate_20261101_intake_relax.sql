-- 免注册录入的前置约束修正（2026-11-01）
--
-- 背景：小队经 /intake/<token> 提交时没有登录用户，也没有必填的学校字段
--      （很多队第一次填时连学校都没登记）。而 practices 上这两列是 NOT NULL，
--      直接插入报 23502，表现成「提交失败，请稍后重试」，用户完全看不出原因。
--
-- 处理：把 created_by / school 放宽为可空。
--      · created_by 为空 = 匿名小队提交，由 source='intake' + team_id 标明归属；
--      · school 为空 = 学校待补，前台文案已有「学校待补充」兜底，录入页也会提示补全。
--      站内投稿的表单校验不动（前端仍强制要学校），这里只是不让数据库替业务做否决。

alter table public.practices alter column created_by drop not null;
alter table public.practices alter column school     drop not null;

comment on column public.practices.created_by is
  '提交人（auth.uid()）。为空表示经小队录入链接提交的匿名档案，归属看 source + team_id。';
comment on column public.practices.school is
  '学校。可空：小队尚未登记学校时先收材料，再由录入页的「队伍信息」补齐。';
