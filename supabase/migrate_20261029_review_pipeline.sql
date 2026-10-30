-- ============================================================================
-- 审核流水线迁移（2026-10-29）
-- 主题：全量先审后发 + AI 预审（只拦截不放行）+ 多管理员人工审核 + 不可篡改审计
--
-- 用法：Supabase Dashboard → SQL Editor → 整份粘贴 → Run
-- 特性：全部幂等，可重复执行
-- 依赖：supabase/schema.sql（含 profiles / posts / practices / audit_logs / notifications）
--       、supabase/migrate_20261029_security_contract.sql（列级权限与状态枚举统一）
--
-- 设计红线（与 docs/PRODUCT_UPGRADE_DECISIONS.md §10 一致）：
--   1. AI 只标记不得放行：ai_label='block' 仅止步为「待人工复核」，无权改 status
--   2. 放行权只在人：status 变 published 只能由 review_decide() 完成，且调用者必须是 moderator/admin
--   3. 一切留痕：任何人工决策同时写 review_* 字段 + audit_logs；audit_logs 只允许插查
--   4. 防并发抢单：claimed_by 30 分钟有效，他人锁定期间不可裁决
-- ============================================================================

-- ---------------------------------------------------------------------------
-- ① 审核元数据列（posts）
-- ---------------------------------------------------------------------------
alter table public.posts
  add column if not exists ai_score       integer,                     -- AI 风险分 0-100
  add column if not exists ai_label       text default 'pending',      -- pass|risk|block|pending
  add column if not exists ai_reasons     jsonb not null default '[]'::jsonb,
  add column if not exists ai_model       text,
  add column if not exists ai_checked_at  timestamptz,
  add column if not exists review_state   text not null default 'queued', -- queued|claimed|done
  add column if not exists claimed_by     uuid references public.profiles(id) on delete set null,
  add column if not exists claimed_at     timestamptz,
  add column if not exists reviewed_by    uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at    timestamptz,
  add column if not exists published_at   timestamptz;

alter table public.practices
  add column if not exists ai_score       integer,
  add column if not exists ai_label       text default 'pending',
  add column if not exists ai_reasons     jsonb not null default '[]'::jsonb,
  add column if not exists ai_model       text,
  add column if not exists ai_checked_at  timestamptz,
  add column if not exists review_state   text not null default 'queued',
  add column if not exists claimed_by     uuid references public.profiles(id) on delete set null,
  add column if not exists claimed_at     timestamptz,
  add column if not exists reviewed_by    uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at    timestamptz,
  add column if not exists published_at   timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'posts_ai_label_check') then
    alter table public.posts add constraint posts_ai_label_check
      check (ai_label in ('pending','pass','risk','block'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'posts_review_state_check') then
    alter table public.posts add constraint posts_review_state_check
      check (review_state in ('queued','claimed','done'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'practices_ai_label_check') then
    alter table public.practices add constraint practices_ai_label_check
      check (ai_label in ('pending','pass','risk','block'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'practices_review_state_check') then
    alter table public.practices add constraint practices_review_state_check
      check (review_state in ('queued','claimed','done'));
  end if;
end $$;

create index if not exists idx_posts_review   on public.posts (status, review_state, created_at desc);
create index if not exists idx_prac_review    on public.practices (status, review_state, created_at desc);

-- ---------------------------------------------------------------------------
-- ② 角色判定助手（供所有审核 RPC 复用，避免各函数各写一遍导致口径漂移）
-- ---------------------------------------------------------------------------
create or replace function public.is_moderator(uid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid and p.role in ('moderator','admin')
  );
$$;
revoke all on function public.is_moderator(uuid) from public, anon;
grant execute on function public.is_moderator(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- ③ audit_logs 只追加：禁止 UPDATE / DELETE，任何人（含 superuser 之外的角色）都改不动
-- ---------------------------------------------------------------------------
create or replace function public.audit_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'audit_logs 为只追加表，禁止修改或删除（action=%）', old.action;
end $$;

drop trigger if exists trg_audit_append_only on public.audit_logs;
create trigger trg_audit_append_only
  before update or delete on public.audit_logs
  for each row execute function public.audit_append_only();

-- ---------------------------------------------------------------------------
-- ④ 决策人通知：状态变为 published / rejected 时告知作者（兜底层级触发，
--    即便有人绕过 RPC 直接改库，作者也能收到结果，且 audit_decide 不再重复通知）
-- ---------------------------------------------------------------------------
create or replace function public.notify_author_on_decision()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_author uuid;
  v_title  text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status not in ('published','rejected') then return new; end if;

  -- 由 review_decide() 发起的变更会先置 (tg_op='UPDATE') 并写 reviewed_by，
  -- 这里统一处理，避免双份通知
  v_author := coalesce(new.author_id, new.created_by);
  if v_author is null then return new; end if;

  if new.status = 'published' then
    v_title := '你的投稿已发布';
  else
    v_title := '你的投稿未通过审核';
  end if;

  insert into public.notifications (user_id, type, title, body, actor_id, created_at)
  values (
    v_author, 'system', v_title,
    left(coalesce(new.review_note, new.title, ''), 300),
    coalesce(new.reviewed_by, auth.uid()),
    now()
  );
  return new;
end $$;

drop trigger if exists trg_posts_decision_notify on public.posts;
create trigger trg_posts_decision_notify
  after update of status on public.posts
  for each row execute function public.notify_author_on_decision();

drop trigger if exists trg_practices_decision_notify on public.practices;
create trigger trg_practices_decision_notify
  after update of status on public.practices
  for each row execute function public.notify_author_on_decision();

-- ---------------------------------------------------------------------------
-- ⑤ 唯一决策入口 review_decide()
--    kind: 'post' | 'practice'
--    action: 'claim'（领单，30 分钟软锁） | 'release'（放手）
--            | 'approve'（放行，唯一让内容公开的入口）
--            | 'reject'（驳回，必须给理由）
-- 任何人调用均需通过 is_moderator 校验；失败也写审计，供事后追溯。
-- ---------------------------------------------------------------------------
create or replace function public.review_decide(
  kind    text,
  tid     bigint,
  action  text,
  reason  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_tbl      text;
  v_old      jsonb;
  v_claim_by uuid;
  v_claim_at timestamptz;
  v_cur      text;
  v_author   uuid;
  v_new_status text;
begin
  if v_uid is null then raise exception 'forbidden: anonymous'; end if;
  if not public.is_moderator(v_uid) then
    raise exception 'forbidden: moderator required';
  end if;
  if kind not in ('post','practice') then raise exception 'kind must be post|practice'; end if;
  if action not in ('claim','release','approve','reject') then raise exception 'unknown action'; end if;

  v_tbl := case when kind = 'post' then 'posts' else 'practices' end;

  execute format(
    'select to_jsonb(t) from (select * from public.%I where id = $1) t', v_tbl
  ) into v_old using tid;
  if v_old is null then raise exception 'target not found: %s', tid; end if;

  v_cur      := v_old ->> 'status';
  v_claim_by := (v_old ->> 'claimed_by')::uuid;
  v_claim_at := (v_old ->> 'claimed_at')::timestamptz;
  v_author   := coalesce((v_old ->> 'author_id')::uuid, (v_old ->> 'created_by')::uuid);

  -- 抢单检测：他人 30 分钟内锁定且未超时 → 拒绝（超时自动释放）
  if action in ('approve','reject','claim')
     and v_claim_by is not null
     and v_claim_by <> v_uid
     and v_claim_at > now() - interval '30 minutes' then
    raise exception '该条已被其他审核员领取，请刷新队列';
  end if;

  if action = 'claim' then
    execute format('update public.%I set review_state=%L, claimed_by=%L, claimed_at=now() where id=$1',
                   v_tbl, 'claimed', v_uid) using tid;
  elsif action = 'release' then
    execute format('update public.%I set review_state=%L, claimed_by=null, claimed_at=null where id=$1',
                   v_tbl, 'queued') using tid;
  elsif action = 'approve' then
    v_new_status := 'published';
    execute format(
      'update public.%I set status=%L, review_state=%L, review_note=$2, reviewed_by=$3, reviewed_at=now(), published_at=now(), updated_at=now() where id=$1',
      v_tbl, v_new_status, 'done') using tid, coalesce(reason,''), v_uid;
  elsif action = 'reject' then
    if reason is null or char_length(reason) < 5 then
      raise exception '驳回必须填写至少 5 个字的理由';
    end if;
    v_new_status := 'rejected';
    execute format(
      'update public.%I set status=%L, review_state=%L, review_note=$2, reviewed_by=$3, reviewed_at=now(), updated_at=now() where id=$1',
      v_tbl, v_new_status, 'done') using tid, reason, v_uid;
  end if;

  insert into public.audit_logs (operator_id, action, target_type, target_id, result, ip)
  values (v_uid, 'review.' || action, kind, tid::text, 'success', null);

  return jsonb_build_object(
    'ok', true, 'kind', kind, 'id', tid, 'action', action,
    'from', v_cur, 'to', coalesce(v_new_status, v_cur)
  );
exception
  when others then
    -- 失败同样留痕：谁在什么时候试图做什么（result=fail）
    insert into public.audit_logs (operator_id, action, target_type, target_id, result, ip)
    values (auth.uid(), 'review.' || coalesce(action,'?'), coalesce(kind,'?'), coalesce(tid::text,'?'), 'fail', SQLERRM);
    raise;
end $$;

revoke all on function public.review_decide(text, bigint, text, text) from public, anon;
grant execute on function public.review_decide(text, bigint, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- ⑥ AI 预审结果落库 svc recording（由服务端 Worker 调用，走 service_role）
--    ai_label 只影响展示与排序，**绝不改 status**：AI 无放行权、也无永久否决权。
-- ---------------------------------------------------------------------------
create or replace function public.record_ai_screen(
  kind text, tid bigint, score integer, label text, reasons jsonb, model text
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_tbl text;
begin
  if kind not in ('post','practice') then raise exception 'bad kind'; end if;
  if label not in ('pass','risk','block') then raise exception 'bad label'; end if;
  v_tbl := case when kind = 'post' then 'posts' else 'practices' end;
  execute format(
    'update public.%I set ai_score=$2, ai_label=$3, ai_reasons=$4, ai_model=$5, ai_checked_at=now() where id=$1',
    v_tbl) using tid, score, label, coalesce(reasons,'[]'::jsonb), model;
  insert into public.audit_logs (operator_id, action, target_type, target_id, result, ip)
  values (auth.uid(), 'ai.screen', kind, tid::text, 'success', null);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.record_ai_screen(text, bigint, integer, text, jsonb, text) from public, anon;
-- 服务端用 service_role 调用；如需模型侧自治再单独授权，不开放给普通登录用户
grant execute on function public.record_ai_screen(text, bigint, integer, text, jsonb, text) to service_role;

-- ---------------------------------------------------------------------------
-- ⑦ Realtime：队列新投稿提醒（管理后台）与前台"有新内容"气泡的数据源
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'posts'
    ) then
      alter publication supabase_realtime add table public.posts;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'practices'
    ) then
      alter publication supabase_realtime add table public.practices;
    end if;
  end if;
end $$;

-- ===========================================================================
-- 执行后自检（逐条跑，结果应符合注释）
--
--   select is_moderator(auth.uid());                    → 普通用户 false，审核员 true
--   update audit_logs set result='fail' where id=1;     → 报错：只追加表禁止修改
--   select review_decide('post', 1, 'approve');         → 普通用户 forbidden；审核员 ok:true
--   select review_decide('post', 1, 'reject', '理由');  → 空/短理由直接拒绝
--   select ai_label, review_state, reviewed_by from posts limit 3;  → 字段已就位
-- ===========================================================================
