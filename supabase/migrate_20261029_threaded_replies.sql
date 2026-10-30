-- ============================================================================
-- 迁移：回帖楼层化（楼中楼）
-- 日期：2026-10-29
--
-- 背景：社区从"平铺回帖"改为论坛式楼层 + 引用回复。引用某楼需要知道回复挂在谁下面，
--       仅靠文本里的「回复 #3 楼」前缀是假的——一旦有人删楼、或列表顺序变化，引用就指错。
--       所以落一列真正的外键。
--
-- 幂等：add column if not exists，可重复执行。
-- 兼容：前端在缺列时会自动退化为顶层回复（forum.js addReply 有回退），
--       因此本迁移没跑也不会报错，只是楼中楼变成平铺。
-- ============================================================================

alter table public.post_replies
  add column if not exists parent_id bigint
  references public.post_replies(id) on delete set null;

-- 按父楼聚合子回复（一条帖子的回帖量级不大，但楼中楼查询会用到）
create index if not exists idx_post_replies_parent
  on public.post_replies (parent_id);

comment on column public.post_replies.parent_id is
  '引用的父回复。为空=顶层楼层；非空=楼中楼。删除父楼时置空而不是级联删，避免一删带走整段讨论。';
