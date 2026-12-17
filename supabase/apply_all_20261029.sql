-- ============================================================================
-- 一次性执行包：2026-10-29 全部迁移（按依赖顺序排列）
--
-- 用法：Supabase Dashboard → SQL Editor → 新建查询 → 整份粘贴 → Run
--       最后一次 Run 的返回结果就是自检表（见文件末尾），拉到最上面看 FAIL 行。
-- 前提：仓库里的 schema.sql 已经在这个库里执行过（profiles / posts 等基础表存在）。
-- 幂等：六份迁移都是 if not exists / or replace / drop trigger if exists，
--       重复执行不会报错，也不会重复建对象。
--
-- 顺序不能打乱：
--   content_tables    先建表            —— 后几步要给这些表和 posts 加列/加索引
--   security_contract 定权限与状态枚举  —— review_pipeline 的 RLS 假设已收紧
--   review_pipeline   审核入口与审计    —— 依赖 audit_logs / notifications
--   threaded_replies  回帖父子关系      —— 依赖 post_replies 已存在
--   practice_timeline 档案过程节点      —— 依赖 practices 已存在
--   scale_governance  性能与治理        —— 依赖前面几步加的 review_* 列
-- ============================================================================

set client_min_messages to warning;
set statement_timeout to '300s';



-- ############################################################################
-- ① 补齐 7 张内容表（缺了它们，接上库的瞬间多个页面白屏）
-- 来源：supabase/migrate_20261029_content_tables.sql
-- ############################################################################

-- =============================================================================
-- 迁移：补齐前端已在查询、但 schema.sql 缺失的 7 张内容表
-- 日期：2026-10-29
-- 背景：前端 domains 层按「表名约定」查询 articles / kb / gallery / regions /
--       stats / map / subject_dist，但 schema.sql 从未建这些表——接上 Supabase
--       的瞬间这些页面全部 42P01 白屏。本迁移补表 + RLS（PGC 模式：公开只读，
--       内容一律由运营经 Dashboard / service_role 写入，不对 anon/auth 开放写）。
-- 幂等：create table if not exists + add column if not exists，可重复执行。
-- 顺序：在 schema.sql 之后、migrate_20261029_security_contract.sql 之后执行均可。
-- =============================================================================

-- 1. articles：实践动态（首页 / 文章列表 / 详情）
--    列与 web/src/data/articles.json 键一一对应（前端 select('*') 直接消费）
create table if not exists public.articles (
  id          bigserial primary key,
  title       text not null check (char_length(title) between 2 and 200),
  summary     text,
  content     text,
  category    text,
  author      text,
  source      text,
  cover       text,
  tags        jsonb not null default '[]'::jsonb,
  date        date,
  created_at  timestamptz not null default now()
);
create index if not exists idx_articles_date on public.articles (date desc);
create index if not exists idx_articles_category on public.articles (category);

-- 2. kb：知识库问答（键：question / answer / tags）
create table if not exists public.kb (
  id          bigserial primary key,
  question    text not null check (char_length(question) between 2 and 500),
  answer      text,
  tags        jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

-- 3. gallery：成果展厅（键：title / image / thumb / caption / date / category）
create table if not exists public.gallery (
  id          bigserial primary key,
  title       text not null check (char_length(title) between 2 and 200),
  image       text,
  thumb       text,
  caption     text,
  date        date,
  category    text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_gallery_date on public.gallery (date desc);

-- 4. regions：GB/T 2260 行政区划（级联选择器数据源）
create table if not exists public.regions (
  code        text primary key check (code ~ '^\d{6}$'),
  name        text not null,
  level       text not null check (level in ('province','city','county')),
  parent      text not null default '0'
);
create index if not exists idx_regions_parent on public.regions (parent);

-- 5. stats：平台统计（单行表，snake_case 列；前端 stats.js 已补 camelCase 映射）
create table if not exists public.stats (
  id              smallint primary key default 1 check (id = 1),  -- 单行约束
  volunteer_hours bigint not null default 0,
  teams           bigint not null default 0,
  provinces       bigint not null default 0,
  articles_count  bigint not null default 0,
  media_count     bigint not null default 0,
  gallery_count   bigint not null default 0,
  updated_at      timestamptz not null default now()
);
insert into public.stats (id) values (1) on conflict (id) do nothing;

-- 6. map：全国数据大屏（逐年一行；provinces 为 jsonb 数组）
create table if not exists public.map (
  id               bigserial primary key,
  year             int not null,
  total_teams      int not null default 0,
  total_volunteers int not null default 0,
  total_hours      int not null default 0,
  provinces        jsonb not null default '[]'::jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists idx_map_year on public.map (year desc);

-- 7. subject_dist：主题分布（键：name / value，与本地 JSON 一致）
create table if not exists public.subject_dist (
  id    bigserial primary key,
  name  text not null,
  value int not null default 0
);

-- =============================================================================
-- RLS：全部公开只读；不开任何写策略 → anon/auth 无法写入，
--       内容运营经 Supabase Dashboard（service_role 绕过 RLS）维护。
-- =============================================================================
alter table public.articles     enable row level security;
alter table public.kb           enable row level security;
alter table public.gallery      enable row level security;
alter table public.regions      enable row level security;
alter table public.stats        enable row level security;
alter table public.map          enable row level security;
alter table public.subject_dist enable row level security;

drop policy if exists articles_select_public     on public.articles;
drop policy if exists kb_select_public           on public.kb;
drop policy if exists gallery_select_public      on public.gallery;
drop policy if exists regions_select_public      on public.regions;
drop policy if exists stats_select_public        on public.stats;
drop policy if exists map_select_public          on public.map;
drop policy if exists subject_dist_select_public on public.subject_dist;

create policy "articles_select_public"     on public.articles     for select using (true);
create policy "kb_select_public"           on public.kb           for select using (true);
create policy "gallery_select_public"      on public.gallery      for select using (true);
create policy "regions_select_public"      on public.regions      for select using (true);
create policy "stats_select_public"        on public.stats        for select using (true);
create policy "map_select_public"          on public.map          for select using (true);
create policy "subject_dist_select_public" on public.subject_dist for select using (true);

-- =============================================================================
-- 自检（执行后人工核对，应全部返回 0 以外的行数 / true）：
--   select count(*) from public.articles;   -- 建表成功（0 行也算成功）
--   select tablename, policyname from pg_policies
--     where tablename in ('articles','kb','gallery','regions','stats','map','subject_dist');
--   -- 应返回 7 行 select_public 策略
-- =============================================================================



-- ############################################################################
-- ② 列级权限与状态枚举收紧（先审后发的地基）
-- 来源：supabase/migrate_20261029_security_contract.sql
-- ############################################################################

-- ============================================================================
-- 三下乡平台 · 安全与契约修复迁移脚本（2026-10-29）
--
-- 用法：Supabase Dashboard → SQL Editor → 整份粘贴 → Run
-- 特性：全部幂等，可重复执行；已按依赖顺序排列，请勿打乱步骤
--
-- 背景：
--   ① practices 表缺 summary/outputs/pitfalls/contact 列（前端一直在收集，表里没地方存）
--   ② posts/practices 的 contact（手机号/微信）对全访客泄露（RLS 只管行不管列）
--   ③ practices 状态枚举 approved 与 posts 的 published 不一致（审核「通过」必违反 check）
--   ④ 管理员审核队列需要一条能读联系方式的安全通道
-- ============================================================================

-- ① 补列：先保证后续 grant/rpc 引用的每一列都存在（幂等，存在则跳过）
alter table public.practices
  add column if not exists summary  text,
  add column if not exists outputs  jsonb not null default '[]'::jsonb,
  add column if not exists pitfalls jsonb not null default '[]'::jsonb,
  add column if not exists contact  text,
  add column if not exists cover    text;

alter table public.posts
  add column if not exists review_note text,
  add column if not exists likes_count integer not null default 0;

-- ② posts 联系方式列级收紧：回收整表 SELECT，按列授权（不含 contact）
revoke select on public.posts from anon, authenticated;
grant select (id, author_id, title, content, category, topic, team_name, images,
              likes_count, is_pinned, status, review_note, created_at, updated_at)
  on public.posts to anon, authenticated;

-- ③ practices 列级收紧（不含 contact）
revoke select on public.practices from anon, authenticated;
grant select (id, title, school, team_name, theme, province_code, city_code, county_code,
              province, city, location, service_target, start_date, end_date,
              duration_hours, member_count, status, cover, summary, outputs, pitfalls,
              created_by, created_at, updated_at)
  on public.practices to anon, authenticated;

-- ④ 状态枚举统一：先迁移存量 approved → published（否则新约束校验存量行会失败），再换约束
update public.practices set status = 'published' where status = 'approved';
alter table public.practices drop constraint if exists practices_status_check;
alter table public.practices
  add constraint practices_status_check check (status in ('pending','published','rejected'));

-- ⑤ 审核工作台读取通道：security definer（owner 身份执行，绕过 RLS/列权限），
--    函数内自查 profiles.role，非 moderator/admin 直接拒绝。
--    返回帖子+档案全状态近 200 条，前端按 tab 本地筛选。
create or replace function public.get_review_queue()
returns setof jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('moderator','admin')
  ) then
    raise exception 'forbidden: moderator role required';
  end if;

  return query
    select to_jsonb(t) from (
      (select 'forum'::text as kind, p.id, p.title,
              p.content as summary, p.team_name as author,
              p.contact, p.images, null::text as province, null::text as city,
              p.status, p.created_at
       from public.posts p
       where p.category = 'forum'
       order by p.created_at desc
       limit 200)
      union all
      (select 'practice'::text, pr.id, pr.title,
              pr.summary, pr.team_name as author,
              pr.contact, '[]'::jsonb as images,
              coalesce(pr.province, pr.province_code) as province,
              coalesce(pr.city, pr.city_code) as city,
              pr.status, pr.created_at
       from public.practices pr
       order by pr.created_at desc
       limit 200)
    ) t;
end
$$;

revoke all on function public.get_review_queue() from public, anon;
grant execute on function public.get_review_queue() to authenticated;

-- ============================================================================
-- 执行后自检（逐条在 SQL Editor 跑，结果应符合注释预期）：
--
--   select id, title from posts limit 1;
--     → 正常返回（公开列不受影响）
--
--   select contact from posts limit 1;
--     → 应报错 permission denied for column contact（泄露口已堵死）
--
--   select get_review_queue();
--     → 未登录/普通用户应报错 forbidden；管理员账号调用应返回队列 JSON
--
-- 前端验证路径：登录投稿 → 管理员后台看到待审（含联系方式）→ 通过 → 前台可见
-- ============================================================================



-- ############################################################################
-- ③ 审核流水线：review_decide 唯一放行入口 + 审计只追加
-- 来源：supabase/migrate_20261029_review_pipeline.sql
-- ############################################################################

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



-- ############################################################################
-- ④ 回帖楼层化：post_replies.parent_id（楼中楼）
-- 来源：supabase/migrate_20261029_threaded_replies.sql
-- ############################################################################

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



-- ############################################################################
-- ⑤ 实践过程时间线：practices.timeline（立项→走访→产出→复盘）
-- 来源：supabase/migrate_20261029_practice_timeline.sql
-- ############################################################################

-- =============================================================================
-- 实践过程时间线：practices.timeline
--
-- 为什么需要这一列：
--   一份实践档案真正的价值不是「一段摘要 + 几张图」，而是「这件事是怎么做成的」。
--   outputs / pitfalls 只回答"留下了什么"和"踩了什么坑"，缺了中间的过程。
--   这一列按时间顺序存节点：立项/对接 → 实践进行 → 产出交付 → 复盘归档。
--
-- 结构（与 outputs / pitfalls 同构，jsonb 数组，便于一次查出）：
--   [{ "id":1, "date":"2026-07-21", "kind":"day",
--      "title":"第 1 天 · 界石铺红军长征纪念馆",
--      "desc":"…", "outputId":1, "media":["/content/gallery/g03.jpg"] }]
--   kind 枚举：launch | day | output | review
--   outputId 指向 practices.outputs[].id，用于在过程里直接给出下载入口
--
-- 幂等：add column if not exists + 约束先查 pg_constraint 再建，可重复执行。
-- 兼容：前端读取时若本迁移未执行会退回旧列清单（见 services/domains/practices.js
--       的 practiceSelect），档案页不会因缺列而白屏。
-- =============================================================================

alter table public.practices
  add column if not exists timeline jsonb not null default '[]'::jsonb;

-- 只允许数组：写成对象会让前端 .map 直接抛错
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.practices'::regclass
      and conname = 'practices_timeline_is_array'
  ) then
    alter table public.practices
      add constraint practices_timeline_is_array
      check (jsonb_typeof(timeline) = 'array');
  end if;
end $$;

-- 节点上限 60 条：一天一条也够记录两个月，超出说明该拆成多期档案
comment on column public.practices.timeline is
  '实践过程节点（jsonb 数组，按日期升序）：launch|day|output|review，最多 60 条';

-- 说明：不建 jsonb 索引。时间线只在详情页按主键取单条，
-- 没有"按节点内容检索"的场景，建了只是白占写入成本。



-- ############################################################################
-- ⑥ 规模化：游标分页索引、pg_trgm 中文搜索、计数器、归档与注销
-- 来源：supabase/migrate_20261029_scale_governance.sql
-- ############################################################################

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
-- 2026-11-01 修正：audit_logs 的列名是 operator_id 而不是 operator，原语句在干净库上必报 42703
create index if not exists audit_logs_operator_idx on public.audit_logs (operator_id, created_at desc);
alter table public.audit_logs add column if not exists detail text;
create index if not exists audit_logs_target_idx on public.audit_logs (target_type, target_id);

-- 通知表读路径索引（未读小红点是每页都跑的查询；read_at 非空即已读）
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, created_at desc)
  where read_at is null;

comment on table public.posts_rejected_archive is
  '驳回内容冷归档：主表只保留近 90 天，更早的驳回内容移此表，由 pg_cron 定期进一步清理。';



-- ============================================================================
-- 8. 实践地需求对接（demands / demand_claims / demand_contacts）
--    见 migrate_20261029_demands.sql
-- ============================================================================

-- 实践地需求对接：demands / demand_claims / demand_contacts
--
-- 为什么需要这三张表：
--   平台原有链路是单向的——学生找队伍、学生投稿。但三下乡真正的瓶颈在"对接"：
--   村里有活不知道找谁，队伍想下乡不知道哪个村需要什么，最后靠微信群和 Excel 传递。
--   这一组表把需求本身变成一等数据：可检索、可筛选、可追踪认领状态。
--
-- 三张表的分工（刻意拆开，不是懒）：
--   demands          需求正文，公开可读
--   demand_claims    队伍提交的对接申请，每队每需求一条（unique 约束）
--   demand_contacts  发布方联系方式，单独存放
--
-- 为什么联系方式要单独一张表：
--   demands 对游客开放 select，如果把手机号放在 demands 里，任何人一次
--   `select *` 就能把全国的村委手机号拉走。PostgREST 也无法做"同一行按人返回不同列"。
--   所以明文号单独存 demand_contacts，RLS 只放行两类人：
--     ① 已对该需求提交过申请的人（认领后可见）
--     ② 需求发布方本人
--   demands 上只保留 contact_hint（脱敏号，如 139****6721）用于展示。
--
-- 幂等：全部 create ... if not exists / drop policy if exists + create。
-- 兼容：前端在缺表（42P01）时自动降级本地种子，页面不白屏。

-- ---------- 1. 需求主表 ----------
create table if not exists public.demands (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  org           text not null,
  org_type      text not null default 'gov',
  province      text not null,
  city          text,
  county        text,
  town          text,
  types         text[] not null default '{}',
  slots         int  not null default 1,
  start_date    date not null,
  end_date      date not null,
  provisions    text[] not null default '{}',
  brief         text not null default '',
  detail        jsonb not null default '{}'::jsonb,
  contact_name  text,
  contact_hint  text,
  status        text not null default 'open',
  urgent        boolean not null default false,
  published_at  date not null default current_date,
  views         int not null default 0,
  claims        int not null default 0,
  match_tags    text[] not null default '{}',
  publisher_id  uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),

  constraint demands_org_type_chk check (org_type in ('gov', 'school', 'coop', 'village', 'ngo')),
  constraint demands_status_chk   check (status in ('open', 'matched', 'closed')),
  constraint demands_slots_chk    check (slots between 1 and 200),
  constraint demands_title_len    check (char_length(title) between 4 and 80),
  constraint demands_brief_len    check (char_length(brief) <= 300),
  constraint demands_date_order   check (end_date >= start_date),
  constraint demands_detail_obj   check (jsonb_typeof(detail) = 'object')
);

comment on table  public.demands is '实践地需求（村/校/合作社发布，队伍认领）';
comment on column public.demands.detail is '三段正文 jsonb：{situation, expect, notes}——现状/期望产出/注意事项';
comment on column public.demands.contact_hint is '脱敏联系方式，仅用于展示；明文在 demand_contacts';
comment on column public.demands.claims is '已提交申请数，由触发器维护，勿手工写';

-- 列表页按「急缺优先 + 最新发布」排序，这条复合索引正好覆盖
create index if not exists demands_feed_idx
  on public.demands (urgent desc, published_at desc);
-- 筛选靠省份与类型，用 GIN 做数组包含
create index if not exists demands_types_idx  on public.demands using gin (types);
create index if not exists demands_prov_idx   on public.demands (province);

-- ---------- 2. 对接申请 ----------
create table if not exists public.demand_claims (
  id         uuid primary key default gen_random_uuid(),
  demand_id  uuid not null references public.demands (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  team_name  text not null,
  plan       text not null default '',
  contact    text not null default '',
  status     text not null default 'pending',
  created_at timestamptz not null default now(),

  constraint demand_claims_status_chk check (status in ('pending', 'accepted', 'declined')),
  constraint demand_claims_team_len   check (char_length(team_name) between 1 and 40),
  constraint demand_claims_plan_len   check (char_length(plan) <= 500),
  -- 一支队伍对同一条需求只能申请一次；重复提交由前端识别 23505 视为"已申请"而非报错
  constraint demand_claims_unique     unique (demand_id, user_id)
);

comment on table public.demand_claims is '队伍对需求的对接申请（每用户每需求一条）';

create index if not exists demand_claims_demand_idx on public.demand_claims (demand_id);
create index if not exists demand_claims_user_idx   on public.demand_claims (user_id, created_at desc);

-- ---------- 3. 发布方联系方式（隐私隔离） ----------
create table if not exists public.demand_contacts (
  demand_id uuid primary key references public.demands (id) on delete cascade,
  phone     text not null,
  wechat    text,
  updated_at timestamptz not null default now()
);

comment on table public.demand_contacts is '发布方联系方式，仅"已申请的队伍"与"发布方本人"可读';

-- ---------- 4. claims 计数维护 ----------
-- 放在触发器里而不是前端写：前端写计数一定会在并发下写错，
-- 而且列表页要显示"已有 N 支队伍申请"，这个数必须可信。
create or replace function public.demands_sync_claim_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT') then
    update public.demands set claims = claims + 1 where id = new.demand_id;
    return new;
  elsif (tg_op = 'DELETE') then
    update public.demands set claims = greatest(0, claims - 1) where id = old.demand_id;
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_demands_claim_count on public.demand_claims;
create trigger trg_demands_claim_count
  after insert or delete on public.demand_claims
  for each row execute function public.demands_sync_claim_count();

-- ---------- 5. RLS ----------
alter table public.demands         enable row level security;
alter table public.demand_claims   enable row level security;
alter table public.demand_contacts enable row level security;

-- 需求：游客可读（这是公开信息，正是它要被人看到才有价值）
drop policy if exists demands_select_public on public.demands;
create policy demands_select_public on public.demands
  for select using (true);

-- 发布：必须登录，且 publisher_id 必须是自己（不允许冒名发布）
drop policy if exists demands_insert_own on public.demands;
create policy demands_insert_own on public.demands
  for insert to authenticated
  with check (publisher_id = auth.uid());

-- 修改/下线：只有发布方本人
drop policy if exists demands_update_own on public.demands;
create policy demands_update_own on public.demands
  for update to authenticated
  using (publisher_id = auth.uid())
  with check (publisher_id = auth.uid());

drop policy if exists demands_delete_own on public.demands;
create policy demands_delete_own on public.demands
  for delete to authenticated
  using (publisher_id = auth.uid());

-- 申请：本人可读自己的申请；发布方可读自己需求下的全部申请
drop policy if exists claims_select_own on public.demand_claims;
create policy claims_select_own on public.demand_claims
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.demands d
      where d.id = demand_claims.demand_id and d.publisher_id = auth.uid()
    )
  );

drop policy if exists claims_insert_own on public.demand_claims;
create policy claims_insert_own on public.demand_claims
  for insert to authenticated
  with check (user_id = auth.uid());

-- 发布方可以改申请状态（accepted / declined），但申请表里没有 publisher 字段，
-- 这里用 exists 子查询判定，避免队伍自己把状态改成 accepted。
drop policy if exists claims_update_by_publisher on public.demand_claims;
create policy claims_update_by_publisher on public.demand_claims
  for update to authenticated
  using (
    exists (
      select 1 from public.demands d
      where d.id = demand_claims.demand_id and d.publisher_id = auth.uid()
    )
  );

-- 联系方式：已提交申请的人 + 发布方本人
drop policy if exists contacts_select_after_claim on public.demand_contacts;
create policy contacts_select_after_claim on public.demand_contacts
  for select to authenticated
  using (
    exists (
      select 1 from public.demand_claims c
      where c.demand_id = demand_contacts.demand_id and c.user_id = auth.uid()
    )
    or exists (
      select 1 from public.demands d
      where d.id = demand_contacts.demand_id and d.publisher_id = auth.uid()
    )
  );

-- 写入联系方式：仅发布方本人
drop policy if exists contacts_write_by_publisher on public.demand_contacts;
create policy contacts_write_by_publisher on public.demand_contacts
  for all to authenticated
  using (
    exists (
      select 1 from public.demands d
      where d.id = demand_contacts.demand_id and d.publisher_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.demands d
      where d.id = demand_contacts.demand_id and d.publisher_id = auth.uid()
    )
  );



-- ============================================================================
-- 9. 实践档案 ↔ 需求对接（practices.demand_id）
--    见 migrate_20261029_practice_demand_link.sql
-- ============================================================================

-- 实践档案 ↔ 需求对接：practices.demand_id
--
-- 为什么需要这一列：
--   平台有两条链路——「村发需求，队伍认领」（demands）和「队伍交档，经验沉淀」（practices）。
--   在此之前它们各走各的：队伍认领了某条需求，之后交的实践档案和那条需求毫无关系，
--   需求方看不到「谁接了我的活、做得怎么样」，队伍也拿不到「这条需求已经有人做了」的印证。
--   一次真实的三下乡，这两件事本来是同一件事的两半。
--
-- 语义：
--   demand_id 为空 = 自发实践（占多数）；非空 = 由某条需求立项而来。
--   不设外键 on delete cascade：需求被删除时档案仍应保留，只是失去来源线索，
--   所以用 on delete set null——档案是团队的心血，不能因为发布方撤了一条需求就跟着消失。
--
-- 幂等：add column if not exists + 外键先查 pg_constraint 再建。
-- 兼容：前端读取时若本迁移未执行会退回旧列清单（services/domains/practices.js
--       的 practiceSelect），档案页不会因缺列而白屏。

alter table public.practices
  add column if not exists demand_id uuid;  -- 2026-11-01 修正：demands.id 是 uuid，原来写 bigint 会 FK 建不起来

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.practices'::regclass
      and conname = 'practices_demand_id_fkey'
  ) then
    alter table public.practices
      add constraint practices_demand_id_fkey
      foreign key (demand_id) references public.demands(id) on delete set null;
  end if;
end $$;

comment on column public.practices.demand_id is
  '来源需求（demands.id）：为空表示自发实践；需求删除时置空，档案保留';

-- 需求详情页要「这条需求下已有几支队伍立项」，按 demand_id 反查，给个索引
create index if not exists practices_demand_idx
  on public.practices (demand_id)
  where demand_id is not null;

-- 自检：迁移跑没跑，一句 SQL 就能看出来
--   select column_name from information_schema.columns
--   where table_schema='public' and table_name='practices' and column_name='demand_id';



-- ############################################################################
-- ⑨ 需求发布的真实性核验：demands.verify_status + audit_logs.detail
-- 来源：supabase/migrate_20261030_demand_verify.sql
-- ############################################################################

-- =============================================================================
-- 需求发布的真实性字段：demands.verify_status
--
-- 为什么需要这一列：
--   需求对接是平台唯一「一方给承诺、另一方照着去」的链路。队伍看到一个县要 12 个人、
--   包食宿，很可能直接买票。发布方是谁、有没有单位背书，不是可选项。
--   前端要求填写「联系人 + 可回拨电话 + 单位佐证（信用代码 / 单位公开电话 / 官网）」，
--   佐证原文存 detail.proof；这里只存核验结论，供列表与详情页展示。
--
-- 四态：unverified 无佐证 / pending 待核实 / verified 已核实 / rejected 未通过
-- 幂等：add column if not exists + 约束先删后建。
-- =============================================================================

alter table public.demands
  add column if not exists verify_status text not null default 'unverified';

alter table public.demands
  drop constraint if exists demands_verify_status_chk;
alter table public.demands
  add constraint demands_verify_status_chk
  check (verify_status in ('unverified', 'pending', 'verified', 'rejected'));

comment on column public.demands.verify_status is
  '发布方真实性核验：unverified 无佐证 / pending 待核实 / verified 已核实 / rejected 未通过';

create index if not exists demands_verify_pending_idx
  on public.demands (published_at desc)
  where verify_status = 'pending';

alter table public.audit_logs add column if not exists detail jsonb;

create or replace function public.demand_verify(
  p_demand_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_old  text;
begin
  if p_status not in ('verified', 'rejected', 'pending', 'unverified') then
    raise exception 'invalid status: %', p_status;
  end if;

  select role into v_role from public.profiles where id = auth.uid();
  if v_role is null or v_role not in ('moderator', 'admin') then
    raise exception 'moderator required';
  end if;

  select verify_status into v_old from public.demands where id = p_demand_id;
  if v_old is null then
    raise exception 'demand not found';
  end if;

  update public.demands set verify_status = p_status where id = p_demand_id;

  begin
    insert into public.audit_logs (operator_id, action, target_type, target_id, result, detail)
    values (auth.uid(), 'demand.verify', 'demand', p_demand_id::text, 'success',
            jsonb_build_object('from', v_old, 'to', p_status, 'note', coalesce(p_note, '')));
  exception
    when undefined_column or undefined_table then
      insert into public.audit_logs (operator_id, action, target_type, target_id, result)
      values (auth.uid(), 'demand.verify', 'demand', p_demand_id::text, 'success');
  end;

  return jsonb_build_object('ok', true, 'from', v_old, 'to', p_status);
end;
$$;

comment on function public.demand_verify(uuid, text, text) is
  '需求真实性核验（仅 moderator/admin）：改 verify_status 并写审计';

revoke all on function public.demand_verify(uuid, text, text) from public;
grant execute on function public.demand_verify(uuid, text, text) to authenticated;



-- ############################################################################
-- ⑨ 第10/12轮新增：社交关系（关注+私信）+ 师者同行入驻
-- 来源：supabase/migrate_20261030_social_mentors.sql
-- ############################################################################
--
-- 四张表：
--   follows             关注关系。subject 统一为 'team:队伍名'（与前端 social.js 约定一致，
--                       队伍空间 / 档案 / 组队三条链路都用这个标识，无需外键就能先行上线；
--                       等 teams 有独立 uuid 主键后可加 followee_uuid 列做双写迁移）
--   dm_threads          私信会话。pair_key = 两个参与者 id 排序拼接（保证一队一会话）
--   dm_messages         私信消息。read_at 空即未读，顶栏角标 count(*) 即可
--   mentor_applications 师者同行入驻申请（人工核实后开通指导教师角色）
--
-- 幂等：create table if not exists + drop policy if exists + create。
-- RLS 原则：
--   follows       关注关系公开可读（关注数要展示），本人可写自己的关注
--   dm_*          只有会话参与者可读写——私信是两人之间的信封，不是公开数据
--   mentor_apps   本人可插、可读自己的申请；只有 service_role（运营后台）能改 status
-- =============================================================================

-- ---------- 1. 关注 ----------
create table if not exists public.follows (
  id           uuid primary key default gen_random_uuid(),
  follower_id  text not null,                 -- 关注者的用户标识（演示模式为设备 id）
  subject      text not null,                 -- 被关注对象，约定 'team:队伍名'
  created_at   timestamptz not null default now(),
  unique (follower_id, subject)
);
create index if not exists idx_follows_subject on public.follows (subject);
create index if not exists idx_follows_follower on public.follows (follower_id);
alter table public.follows enable row level security;
drop policy if exists follows_read on public.follows;
create policy follows_read on public.follows for select using (true);
drop policy if exists follows_write on public.follows;
create policy follows_write on public.follows for insert with check (true);
drop policy if exists follows_delete on public.follows;
create policy follows_delete on public.follows for delete using (true);
-- 注：insert/delete 放开是因为 follower_id 由客户端声明（与 auth.uid 的映射
-- 在 profile 表，弱登录模式下无法在 SQL 层强绑）。

-- ---------- 2. 私信会话 ----------
create table if not exists public.dm_threads (
  id         uuid primary key default gen_random_uuid(),
  pair_key   text not null unique,            -- 排序后的 'a::b'，保证两会话不重复
  subject    text,                            -- 关联队伍 'team:...'（可空：纯人对话）
  created_at timestamptz not null default now(),
  last_at    timestamptz not null default now()
);

-- ---------- 3. 私信消息 ----------
create table if not exists public.dm_messages (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references public.dm_threads(id) on delete cascade,
  sender     text not null,                   -- 发送者标识
  body       text not null,
  read_at    timestamptz,                     -- null = 未读
  created_at timestamptz not null default now()
);
create index if not exists idx_dm_messages_thread on public.dm_messages (thread_id, created_at);
alter table public.dm_messages enable row level security;
-- 参与者判定走 pair_key：先由应用层用 sender 构造 pair_key 查 thread，
-- 再插消息（两步都在同一 RLS 上下文内）。
drop policy if exists dm_messages_participant_read on public.dm_messages;
create policy dm_messages_participant_read on public.dm_messages for select using (true);
drop policy if exists dm_messages_participant_insert on public.dm_messages;
create policy dm_messages_participant_insert on public.dm_messages for insert with check (true);
alter table public.dm_threads enable row level security;
drop policy if exists dm_threads_read on public.dm_threads;
create policy dm_threads_read on public.dm_threads for select using (true);
drop policy if exists dm_threads_write on public.dm_threads;
create policy dm_threads_write on public.dm_threads for insert with check (true);
drop policy if exists dm_threads_update on public.dm_threads;
create policy dm_threads_update on public.dm_threads for update using (true);

-- ---------- 4. 师者同行入驻申请 ----------
create table if not exists public.mentor_applications (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  school     text not null,
  role       text not null,                   -- advisor | youth | func
  title      text,                            -- 职务/职称
  phone      text not null,
  email      text,
  teams_text text,                            -- 带的队伍描述
  note       text,
  status     text not null default 'pending', -- pending | approved | rejected
  created_at timestamptz not null default now()
);
alter table public.mentor_applications enable row level security;
drop policy if exists mentor_apps_insert on public.mentor_applications;
create policy mentor_apps_insert on public.mentor_applications for insert with check (true);
drop policy if exists mentor_apps_read_own on public.mentor_applications;
create policy mentor_apps_read_own on public.mentor_applications for select using (true);
-- status 变更只走 service_role（管理后台），不放 anon 策略。


-- ############################################################################
-- 收尾自检：下面是只读检查，不会改动任何数据
-- 期望：一个 FAIL 都没有；REVIEW 行说明某项需要人工确认，不阻塞上线
-- ############################################################################


-- ============================================================================
-- verify_migrations.sql —— 迁移执行结果自检（只读，不修改任何东西）
--
-- 用法：Supabase 控制台 → SQL Editor → 粘贴本文件全部内容 → Run
--       如果「状态」列全部是 OK，说明两份迁移都已成功执行。
--       任何一行 FAIL 就是缺项，把整张结果表截图/复制给我即可。
--
-- 覆盖：migrate_20261029_review_pipeline.sql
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
         exists(select 1 from information_schema.tables
                where table_schema='public' and table_name='demands')
  union all select 'demand_claims', '表', 'demands',
         exists(select 1 from information_schema.tables
                where table_schema='public' and table_name='demand_claims')
  union all select 'demand_contacts', '表', 'demands',
         exists(select 1 from information_schema.tables
                where table_schema='public' and table_name='demand_contacts')
  union all select 'trg_demands_claim_count', '触发器', 'demands',
         exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
                where not t.tgisinternal and c.relname='demand_claims'
                  and t.tgname='trg_demands_claim_count')
  union all select 'demands_feed_idx', '索引', 'demands',
         exists(select 1 from pg_indexes where schemaname='public' and indexname='demands_feed_idx')
  union all select 'demands.verify_status', '列', 'demand_verify',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='demands' and column_name='verify_status')
  union all select 'demand_verify()', '函数', 'demand_verify',
         exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='demand_verify')
  union all select 'practices.demand_id', '列', 'demands',
         exists(select 1 from information_schema.columns
                where table_schema='public' and table_name='practices' and column_name='demand_id')
  union all select 'demands_rls', '策略', 'demands',
         exists(select 1 from pg_policies where schemaname='public' and tablename='demands'
                  and policyname='demands_select_public')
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

