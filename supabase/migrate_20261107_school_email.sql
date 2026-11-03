-- ============================================================
-- v1.9.0  写权限分级：发帖放开，建队/发需求收回认证后面
--         + 学校邮箱验证（自动通道，发信由 Pages Function 负责）
-- ============================================================
-- 背景：
--   v1.7.0 把认证从「准入证」降级为「加速器」，解决了「发不出去」的问题，
--   但代价是：昵称 + 学校随便填就能建队、发需求——这两类动作是**代表学校对外**
--   的（占用校名、对外招募、约村委），比发一条帖子影响大得多。
--   运营反馈「不是三下乡的都来弄会很乱」，乱的主要不是帖子，是这些对外动作。
--
-- 新规则（写权限分级）：
--   发帖 / 回帖 / 评论    昵称完整即可（额度未认证 3 条/天、认证 20 条/天）
--   建队 / 发布需求        必须 verify_status = 'verified'
--   浏览 / 收藏 / 关注 / 私信  登录即可
--
-- 学校邮箱验证：
--   「随便编一个邮箱」的担心，解法不是加格式校验（填什么格式都合法），
--   而是**真的发一封邮件到那个邮箱**。edu.cn 是中国教育网专属域名，
--   只有有办学资质的学校能注册，社会人员拿不到；能收到信 ≈ 与该校有真实关系。
--   流程：Pages Function 生成 6 位码 → 写本表(hash) → 发信 → 用户回填 → RPC 校验。
--   明文码只在 Function 内存里存在，不进库、不回前端。
--
-- 幂等：本文件可重复执行。
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. 写权限分级
-- ------------------------------------------------------------
create or replace function public.can_write(p_kind text default 'content')
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when auth.uid() is null then false

    -- 建队 / 发需求：代表学校对外，必须有可信的学生身份
    when p_kind in ('team', 'demand') then public.is_verified()

    -- 发帖 / 回帖：填了名字就能写，靠额度和审核控制质量
    else exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and coalesce(btrim(p.nickname), '') <> ''
    )
  end;
$$;

comment on function public.can_write(text) is
  '写操作准入：content=发帖/回帖（昵称完整即可），team/demand=建队/发需求（须已认证）。';

revoke all on function public.can_write(text) from public;
grant execute on function public.can_write(text) to authenticated;

-- demands 改用 demand 档位（原来是 content，等于谁都能发）
drop policy if exists demands_insert_own on public.demands;

create policy demands_insert_own on public.demands
  for insert
  to authenticated
  with check (
    publisher_id = auth.uid()
    and public.can_write('demand')
  );

-- teams 已经用 can_write('team')，函数改了语义即可，这里重建一次保证幂等
drop policy if exists teams_insert_auth on public.teams;

create policy teams_insert_auth on public.teams
  for insert
  to authenticated
  with check (
    auth.uid() = creator_id
    and public.can_write('team')
  );


-- ------------------------------------------------------------
-- 2. 学校邮箱域名规则
--    「以 .edu.cn 结尾」是硬规则：edu.cn 二级域只能由有办学资质的单位注册，
--    这不是格式美观问题，是域名注册资质问题。
--    白名单只用来「显示校名」和「露出已知学校」，不参与放行判定——
--    否则漏一所学校就会把真学生挡在门外。
-- ------------------------------------------------------------
create table if not exists public.school_email_domains (
  domain    text primary key,
  school    text not null,
  province  text,
  enabled   boolean not null default true
);

comment on table public.school_email_domains is
  '学校邮箱域名 → 校名映射，仅用于展示与预筛；放行判定只看 .edu.cn 后缀 + 收信验证。';

alter table public.school_email_domains enable row level security;

drop policy if exists school_domains_read on public.school_email_domains;
create policy school_domains_read on public.school_email_domains
  for select to anon, authenticated using (enabled);

-- 判定：是否是可用的学校邮箱（只看后缀，不查表）
-- 必须至少一级子域：a@edu.cn 本身不是邮箱域，edu.cn 是注册管理机构
create or replace function public.is_school_email(p_email text)
returns boolean
language sql
immutable
as $$
  select case
    when p_email is null then false
    when position('@' in p_email) = 0 then false
    else lower(p_email) ~ '^[a-z0-9._%+-]+@([a-z0-9-]+\.)+edu\.cn$'
     and length(p_email) <= 80
  end;
$$;

comment on function public.is_school_email(text) is
  '是否形如 xxx@<子域>.edu.cn。真正的证明靠收信验证，这只做第一道格式筛。';

grant execute on function public.is_school_email(text) to anon, authenticated;


-- ------------------------------------------------------------
-- 3. 已验证邮箱（私有表：profiles 是公开可读的，邮箱绝不能放进去）
-- ------------------------------------------------------------
create table if not exists public.user_school_emails (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text not null unique,
  domain      text not null,
  verified_at timestamptz not null default now()
);

comment on table public.user_school_emails is
  '已通过收信验证的学校邮箱。一个邮箱只能绑一个账号，防止学姐邮箱注册十个号。';

alter table public.user_school_emails enable row level security;

drop policy if exists use_read_own on public.user_school_emails;
create policy use_read_own on public.user_school_emails
  for select to authenticated using (user_id = auth.uid());

-- 写入只走 SECURITY DEFINER 函数，不开放 insert/update
revoke all on public.user_school_emails from anon, authenticated;
grant select on public.user_school_emails to authenticated;


-- ------------------------------------------------------------
-- 4. 一次性验证码（只存 hash，明文不落库）
-- ------------------------------------------------------------
create table if not exists public.school_email_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  email      text not null,
  code_hash  text not null,
  attempts   int  not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes'
);

create index if not exists sec_user_idx on public.school_email_codes (user_id, created_at desc);
create index if not exists sec_email_idx on public.school_email_codes (email, created_at desc);

comment on table public.school_email_codes is
  '学校邮箱验证码。只存 md5(uid|code)，明文由 Pages Function 拿到后立即发信，不落库。';

alter table public.school_email_codes enable row level security;
-- 无任何 policy：anon/authenticated 一律不可见，只能经 definer 函数访问
revoke all on public.school_email_codes from anon, authenticated;


-- ------------------------------------------------------------
-- 5. 生成验证码（仅服务端：service_role 调用，明文回给 Function 发信）
-- ------------------------------------------------------------
create or replace function public.create_school_email_code(p_user_id uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_domain text;
  v_code   text;
  v_recent int;
  v_taken  uuid;
begin
  if p_user_id is null then
    return jsonb_build_object('ok', false, 'reason', 'no-user');
  end if;

  if not public.is_school_email(v_email) then
    return jsonb_build_object('ok', false, 'reason', 'bad-domain');
  end if;

  v_domain := split_part(v_email, '@', 2);

  -- 这个邮箱已经被别的账号绑了
  select user_id into v_taken from public.user_school_emails where email = v_email;
  if v_taken is not null and v_taken <> p_user_id then
    return jsonb_build_object('ok', false, 'reason', 'email-taken');
  end if;

  -- 已经是这个邮箱认证过了，不必再发
  if exists (
    select 1 from public.user_school_emails
     where user_id = p_user_id and email = v_email
  ) then
    return jsonb_build_object('ok', false, 'reason', 'already-verified');
  end if;

  -- 限流：同一用户 10 分钟一次、24 小时 5 次；同一邮箱 24 小时 5 次
  select count(*) into v_recent
    from public.school_email_codes
   where user_id = p_user_id
     and created_at > now() - interval '10 minutes';
  if v_recent > 0 then
    return jsonb_build_object('ok', false, 'reason', 'too-frequent');
  end if;

  select count(*) into v_recent
    from public.school_email_codes
   where (user_id = p_user_id or email = v_email)
     and created_at > now() - interval '1 day';
  if v_recent >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'daily-limit');
  end if;

  v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');

  insert into public.school_email_codes (user_id, email, code_hash)
  values (p_user_id, v_email, md5(p_user_id::text || '|' || v_code));

  return jsonb_build_object('ok', true, 'code', v_code, 'email', v_email, 'domain', v_domain);
end $$;

comment on function public.create_school_email_code(uuid, text) is
  '生成学校邮箱验证码。只授予 service_role：明文码必须由服务端拿到后发信，不能回前端。';

revoke all on function public.create_school_email_code(uuid, text) from public, anon, authenticated;
grant execute on function public.create_school_email_code(uuid, text) to service_role;


-- ------------------------------------------------------------
-- 6. 校验验证码 → 自动认证（用户 JWT 调用）
-- ------------------------------------------------------------
create or replace function public.confirm_school_email_code(p_email text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_code   text := btrim(coalesce(p_code, ''));
  v_row    public.school_email_codes%rowtype;
  v_domain text;
  v_dup    uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth');
  end if;

  if v_email = '' or v_code !~ '^[0-9]{6}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad-input');
  end if;

  select * into v_row
    from public.school_email_codes
   where user_id = v_uid
     and email = v_email
     and consumed_at is null
   order by created_at desc
   limit 1;

  if v_row.id is null then
    return jsonb_build_object('ok', false, 'reason', 'no-code');
  end if;

  if v_row.expires_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  if v_row.attempts >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'too-many-tries');
  end if;

  if v_row.code_hash <> md5(v_uid::text || '|' || v_code) then
    update public.school_email_codes set attempts = attempts + 1 where id = v_row.id;
    return jsonb_build_object('ok', false, 'reason', 'wrong-code',
                              'left', 5 - (v_row.attempts + 1));
  end if;

  -- 邮箱唯一：同一邮箱不能绑两个号
  select user_id into v_dup from public.user_school_emails where email = v_email;
  if v_dup is not null and v_dup <> v_uid then
    return jsonb_build_object('ok', false, 'reason', 'email-taken');
  end if;

  v_domain := split_part(v_email, '@', 2);

  update public.school_email_codes
     set consumed_at = now()
   where id = v_row.id;

  insert into public.user_school_emails (user_id, email, domain)
  values (v_uid, v_email, v_domain)
  on conflict (user_id) do update
    set email = excluded.email,
        domain = excluded.domain,
        verified_at = now();

  -- 置为已认证。触发器 profiles_guard_verify 只放行事务级 GUC = 'on' 的写入，
  -- 这里正是「服务端受信写入」的场景。
  perform set_config('app.verify_write', 'on', true);

  update public.profiles
     set verify_status = 'verified',
         verify_level  = 'l2',
         verify_method = 'school_email',
         verified_at   = now(),
         updated_at    = now()
   where id = v_uid;

  perform set_config('app.verify_write', 'off', true);

  return jsonb_build_object('ok', true, 'status', 'verified', 'method', 'school_email', 'domain', v_domain);
end $$;

comment on function public.confirm_school_email_code(text, text) is
  '校验学校邮箱验证码，通过即自动认证（verify_method=school_email），无需人工。';

revoke all on function public.confirm_school_email_code(text, text) from public, anon;
grant execute on function public.confirm_school_email_code(text, text) to authenticated;


-- ------------------------------------------------------------
-- 7. 查询自己的学校邮箱状态（打码返回，前端不拿完整邮箱）
-- ------------------------------------------------------------
create or replace function public.my_school_email()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (
      select jsonb_build_object(
               'email', email,
               'masked', regexp_replace(email, '^(.).*(@.*)$', '\1***\2'),
               'domain', domain,
               'verified_at', verified_at,
               'school', (select school from public.school_email_domains d where d.domain = e.domain)
             )
        from public.user_school_emails e
       where e.user_id = auth.uid()
    ),
    '{}'::jsonb
  );
$$;

revoke all on function public.my_school_email() from public, anon;
grant execute on function public.my_school_email() to authenticated;

commit;

-- ------------------------------------------------------------
-- 8. 自检
-- ------------------------------------------------------------
-- 期望：team / demand 两条策略的 with_check 里是 can_write('team') / can_write('demand')
select tablename, policyname, with_check
  from pg_policies
 where schemaname = 'public'
   and policyname in ('teams_insert_auth', 'demands_insert_own', 'posts_insert_auth')
 order by tablename;
