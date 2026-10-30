-- =============================================================================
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
-- =============================================================================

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
