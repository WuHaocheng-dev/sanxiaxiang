-- ============================================================================
-- 2026-11-01 资料字段补齐（persona）
--
-- 背景：前端 stores/auth.js 与 OnboardingView 读写 profiles 的
--       nickname / grade / identity / tags 四个字段，但 schema.sql 里没有 ——
--       接上新库后 profile 查询必报 42703，个人中心与注册补全流程整条断掉。
--       这里补列并回填，全部幂等，可重复执行。
-- ============================================================================

alter table public.profiles add column if not exists nickname text;
alter table public.profiles add column if not exists grade    text;
alter table public.profiles add column if not exists identity text;
alter table public.profiles add column if not exists tags     jsonb not null default '[]'::jsonb;

comment on column public.profiles.nickname is '展示昵称，缺省回落 username';
comment on column public.profiles.grade    is '年级，如「2024 级」';
comment on column public.profiles.identity is '身份：本科生 / 研究生 / 指导老师 等';
comment on column public.profiles.tags     is '兴趣/技能标签数组';

-- 老行回填：nickname 缺失时用 username，避免前端到处判空
update public.profiles set nickname = username where nickname is null or nickname = '';

-- 昵称查询走索引（列表页按昵称搜索）
create index if not exists idx_profiles_nickname on public.profiles (nickname);

-- 新注册用户自动带出 nickname
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  uname text;
begin
  uname := coalesce(new.raw_user_meta_data ->> 'username', '同学_' || substr(new.id::text,1,6));
  insert into public.profiles (id, username, nickname)
  values (new.id, uname, uname);
  return new;
end $$;
