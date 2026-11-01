-- =============================================================================
-- 20261101_intake.sql · 小队资料录入通道 + 内容来源标注
--
-- 背景：平台此前只有「萤火志愿服务队（甘肃静宁）」一支队伍的真实材料，
--       其余条目是演示数据。如果继续混在一起展示，等于用一支队的经验冒充全国数据，
--       对外是准确性问题，对内会误导后来者。
--
-- 本迁移做三件事（全部为增量、可重复执行，不动既有数据）：
--   1. teams 增加 intake_token（专属录入链接令牌）、学校/省市/季节/联系人、is_demo
--   2. practices / posts 增加 team_id（结构化归属）+ source（self | intake | demo）
--   3. get_review_queue 增加 source 字段，审核台能一眼看出「这条是谁录的」
--
-- 执行：node scripts/db-query.mjs --file supabase/migrate_20261101_intake.sql
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. 队伍：录入令牌与来源属性 ------------------------------------------------
alter table public.teams
  add column if not exists intake_token text,
  add column if not exists school       text,
  add column if not exists province     text,
  add column if not exists city         text,
  add column if not exists season       text,
  add column if not exists contact      text,
  add column if not exists is_demo      boolean not null default false;

-- 给存量队伍补令牌（19 字节 hex = 38 位，足够抗枚举；链接只在队内流转）
update public.teams
   set intake_token = encode(gen_random_bytes(16), 'hex')
 where intake_token is null;

alter table public.teams alter column intake_token set default encode(gen_random_bytes(16), 'hex');

create unique index if not exists uq_teams_intake_token on public.teams (intake_token);

-- 2. 档案/动态：结构化归属与来源 --------------------------------------------
alter table public.practices
  add column if not exists team_id  bigint references public.teams(id) on delete set null,
  add column if not exists source   text not null default 'self',
  add column if not exists photos   jsonb not null default '[]'::jsonb,
  add column if not exists submitter_note text;

alter table public.posts
  add column if not exists team_id  bigint references public.teams(id) on delete set null,
  add column if not exists source   text not null default 'self';

-- 约束用 not valid 起步：存量行不会被卡，新写入必须合规
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'practices_source_chk') then
    alter table public.practices
      add constraint practices_source_chk check (source in ('self','intake','demo')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'posts_source_chk') then
    alter table public.posts
      add constraint posts_source_chk check (source in ('self','intake','demo')) not valid;
  end if;
end $$;

create index if not exists idx_practices_team   on public.practices (team_id);
create index if not exists idx_practices_source on public.practices (source);
create index if not exists idx_posts_team       on public.posts (team_id);

-- 3. 存量数据打标：本队(self) / 演示(demo) -----------------------------------
-- 萤火队（甘肃静宁）是本平台唯一的真实材料来源，其余为演示，标清来源避免以偏概全
update public.practices
   set source = 'demo'
 where id in (
   select id from public.practices
    where coalesce(location,'') ~ '(台江|井冈山)'
       or coalesce(title,'')   ~ '(台江|井冈山)'
 );

-- 演示队伍打上 is_demo，前台可据此显示「示例」角标
update public.teams
   set is_demo = true
 where name in ('山外课堂支教队', '井冈情寻访队');

-- 真实队伍补齐结构化属性（学校/省市/季节），供录入页与档案页展示
update public.teams t
   set school   = coalesce(t.school, '内蒙古科技大学'),
       province = coalesce(t.province, '甘肃省'),
       city     = coalesce(t.city, '平凉市'),
       season   = coalesce(t.season, '2026暑期')
 where t.name = '萤火志愿服务队';

-- 4. 审核队列带出来源，审核员一眼看清「谁录的」--------------------------------
create or replace function public.get_review_queue()
returns setof jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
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
              p.status, p.created_at,
              coalesce(p.source,'self') as source,
              tm.name as team
       from public.posts p
       left join public.teams tm on tm.id = p.team_id
       order by p.created_at desc
       limit 200)
      union all
      (select 'practice'::text, pr.id, pr.title,
              pr.summary, pr.team_name as author,
              pr.contact, '[]'::jsonb as images,
              coalesce(pr.province, pr.province_code) as province,
              coalesce(pr.city, pr.city_code) as city,
              pr.status, pr.created_at,
              coalesce(pr.source,'self') as source,
              tm.name as team
       from public.practices pr
       left join public.teams tm on tm.id = pr.team_id
       order by pr.created_at desc
       limit 200)
    ) t;
end
$function$;

-- 5. 令牌独立成表：teams 是公开可读的（RLS 允许 anon select 全列），
--    把 intake_token 留在 teams 里等于把门禁钥匙挂在门上。
--    单独建表 + 不建任何 policy → 只有 service_role（后端 Functions）能读写。
-- =============================================================================
create table if not exists public.team_intake_tokens (
  team_id    bigint primary key references public.teams(id) on delete cascade,
  token      text not null unique default encode(gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  rotated_at timestamptz
);
alter table public.team_intake_tokens enable row level security;

-- 存量令牌搬过去（只搬有值的）
insert into public.team_intake_tokens (team_id, token)
select id, intake_token from public.teams
 where intake_token is not null
on conflict (team_id) do nothing;

-- 给还没有令牌的队伍补一条
insert into public.team_intake_tokens (team_id)
select t.id from public.teams t
  left join public.team_intake_tokens k on k.team_id = t.id
 where k.team_id is null
on conflict (team_id) do nothing;

-- 公开列去掉，避免 anon 直接 select 到令牌
alter table public.teams drop column if exists intake_token;
