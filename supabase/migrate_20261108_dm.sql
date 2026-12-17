-- ============================================================================
-- 私信（dm_threads / dm_messages）打通
--
-- 问题：这两张表启用了 RLS，但**一条策略都没有**——任何登录用户读不到也写不进，
-- 表因此长期 0 行。前端服务层也一直是纯 localStorage 实现，没有远端分支。
-- 结果就是：页面能打开、能输入、能点发送，对方永远收不到，刷新就没了。
--
-- 设计：pair_key 存「两个 uid 排序后用 | 连接」。
--   uuid 不含 |，所以 (uidA|uidB) 既唯一又不会再撞。
--   会话的可见性由 pair_key 是否包含当前 uid 决定，不需要额外的 participants 表。
-- ============================================================================

-- ---------------------------------------------------------------- 会话
drop policy if exists dm_threads_read   on public.dm_threads;
drop policy if exists dm_threads_create on public.dm_threads;
drop policy if exists dm_threads_touch  on public.dm_threads;

create policy dm_threads_read on public.dm_threads
  for select to authenticated
  using (position(auth.uid()::text in pair_key) > 0);

-- 只能建「自己在里面」的会话：A 无法伪造一个 B 和 C 之间的对话
create policy dm_threads_create on public.dm_threads
  for insert to authenticated
  with check (
    position(auth.uid()::text in pair_key) > 0
    and pair_key <> (auth.uid()::text || '|' || auth.uid()::text)  -- 不给自己发私信
  );

-- 更新只用于刷新 last_at / subject
create policy dm_threads_touch on public.dm_threads
  for update to authenticated
  using (position(auth.uid()::text in pair_key) > 0)
  with check (position(auth.uid()::text in pair_key) > 0);

-- 会话不提供删除策略：删了对方那边也断，容易造成「消息凭空消失」的投诉

-- ---------------------------------------------------------------- 消息
drop policy if exists dm_messages_read      on public.dm_messages;
drop policy if exists dm_messages_send      on public.dm_messages;
drop policy if exists dm_messages_mark_read on public.dm_messages;

create policy dm_messages_read on public.dm_messages
  for select to authenticated
  using (exists (
    select 1 from public.dm_threads t
     where t.id = dm_messages.thread_id
       and position(auth.uid()::text in t.pair_key) > 0
  ));

-- sender 必须是本人：防止往别人的会话里冒名发言
create policy dm_messages_send on public.dm_messages
  for insert to authenticated
  with check (
    sender = auth.uid()::text
    and exists (
      select 1 from public.dm_threads t
       where t.id = dm_messages.thread_id
         and position(auth.uid()::text in t.pair_key) > 0
    )
  );

-- 标记已读：只能改自己在的会话里的消息
create policy dm_messages_mark_read on public.dm_messages
  for update to authenticated
  using (exists (
    select 1 from public.dm_threads t
     where t.id = dm_messages.thread_id
       and position(auth.uid()::text in t.pair_key) > 0
  ))
  with check (exists (
    select 1 from public.dm_threads t
     where t.id = dm_messages.thread_id
       and position(auth.uid()::text in t.pair_key) > 0
  ));

-- ---------------------------------------------------------------- 索引
-- 会话列表按 last_at 倒序；未读统计走部分索引
create index if not exists idx_dm_threads_last on public.dm_threads (last_at desc);
create index if not exists idx_dm_messages_thread on public.dm_messages (thread_id, created_at);
create index if not exists idx_dm_messages_unread on public.dm_messages (thread_id)
  where read_at is null;

-- ---------------------------------------------------------------- 发消息的便利函数
-- 一条 INSERT 同时做三件事：确保会话存在、写入消息、刷新 last_at。
-- 放在库里做，避免前端三次往返之间出现「会话建了但消息没落」的半成品状态。
create or replace function public.send_dm(p_peer uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  k text;
  tid uuid;
begin
  if me is null then raise exception '未登录'; end if;
  if p_peer is null or p_peer = me then raise exception '收件人无效'; end if;
  if coalesce(btrim(p_body), '') = '' then raise exception '消息不能为空'; end if;

  k := case when me::text < p_peer::text
            then me::text || '|' || p_peer::text
            else p_peer::text || '|' || me::text end;

  insert into public.dm_threads (pair_key, last_at)
  values (k, now())
  on conflict (pair_key) do update set last_at = now()
  returning id into tid;

  insert into public.dm_messages (thread_id, sender, body)
  values (tid, me::text, left(btrim(p_body), 1000));

  return tid;
end;
$$;

revoke all on function public.send_dm(uuid, text) from public;
grant execute on function public.send_dm(uuid, text) to authenticated;

-- ---------------------------------------------------------------- 表级授权
-- 这两张表建好之后从来没 GRANT 给 authenticated。
-- RLS 已启用、策略也写了，但表级权限是更前面的一道门：
-- 没有 GRANT 时客户端拿到的是 "permission denied for table dm_threads"，
-- 连 RLS 都走不到。全库只有这两张（外加只给 service_role 的 school_email_codes）
-- 是这种情况。
grant select, insert, update on public.dm_threads  to authenticated;
grant select, insert, update on public.dm_messages to authenticated;

-- 不给 anon：私信必须登录才能看。
-- 不给 delete：删会话会让对方那边的消息凭空消失，容易变成投诉。
