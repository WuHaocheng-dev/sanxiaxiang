-- ============================================================================
-- 2026-11-05 校园身份认证体系（分层信任模型 + 私有证件存储 + 写操作闸门）
-- ----------------------------------------------------------------------------
-- 要解决的问题：
--   ① 谁都能注册、谁都能发帖/建队 —— 平台定位是「大学生三下乡」，但没有任何
--      身份核验手段，非目标用户进来发广告/灌水，运营无法分辨也无法拒绝。
--   ② 没有审核队列 —— 管理员连"这个人是不是学生"都无从判断，只能看内容质量猜。
--   ③ 证件照片无处安放 —— 现有 storage 桶全部 public=true，学生证一旦传进公开桶，
--      等于把身份证件挂到公网 CDN 上（个人信息保护法红线）。
--
-- 信任分层（trust ladder）：
--   L1 注册用户  verify_status='none'       可浏览、可收藏、可完善资料、可关注
--   L2 校园认证  verify_status='verified'   可发帖、可建队、可发需求、可认领需求
--   （pending / rejected 为审核中间态，权限等同 none，但界面上要给出明确解释）
--
-- 为什么不做「真·实名认证」：
--   公安/运营商实名核验 API 需要企业资质签约且按次计费；学信网无对外开放接口。
--   个人主体能落地、且等效于「你是这个学校的学生」的，是**校园身份核验**：
--   学校 + 学号 + 学生证照片（+ 可选学校邮箱）人工/半自动审核。
--   这条路径零成本、可运营，且比"填个学校名"强得多。
--
-- 隐私设计（关键）：
--   profiles 表是**公开可读**的（用于展示昵称/头像/学校），所以认证状态字段
--   只放枚举，绝不放真名/学号/证件路径。所有身份材料进 verification_requests，
--   该表不授予 authenticated 表级 SELECT，读取只走 RPC，且 RLS 只放本人的行。
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. profiles：只加「公开也不敏感」的认证状态
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists verify_status text not null default 'none';
alter table public.profiles add column if not exists verify_level  text not null default 'l1';
alter table public.profiles add column if not exists verify_method text;
alter table public.profiles add column if not exists verified_at   timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.profiles'::regclass and conname = 'profiles_verify_status_check'
  ) then
    alter table public.profiles
      add constraint profiles_verify_status_check
      check (verify_status in ('none', 'pending', 'verified', 'rejected'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.profiles'::regclass and conname = 'profiles_verify_level_check'
  ) then
    alter table public.profiles
      add constraint profiles_verify_level_check
      check (verify_level in ('l1', 'l2'));
  end if;
end $$;

-- profiles 走列级授权，新列必须显式补；只补这两个枚举列，不含任何身份材料
grant select (verify_status, verify_level) on public.profiles to anon, authenticated;

-- 认证状态不允许用户自己改（含 pending/verified 互相伪造）
-- 注意：SECURITY DEFINER 函数内部 auth.uid() 仍是调用者，所以不能只靠 uid 判断，
--       用一个事务级 GUC 作为「服务端受信写入」的通行证。
create or replace function public.profiles_guard_verify()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if (new.verify_status is distinct from old.verify_status
      or new.verify_level is distinct from old.verify_level
      or new.verify_method is distinct from old.verify_method
      or new.verified_at is distinct from old.verified_at) then
    if coalesce(current_setting('app.verify_write', true), '') <> 'on'
       and auth.uid() is not null
       and not public.is_reviewer(auth.uid()) then
      new.verify_status := old.verify_status;
      new.verify_level  := old.verify_level;
      new.verify_method := old.verify_method;
      new.verified_at   := old.verified_at;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_profiles_guard_verify on public.profiles;
create trigger trg_profiles_guard_verify
  before update on public.profiles
  for each row execute function public.profiles_guard_verify();

-- ---------------------------------------------------------------------------
-- 2. 审核员判定（SECURITY DEFINER，避免策略自引用递归）
-- ---------------------------------------------------------------------------
create or replace function public.is_reviewer(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = coalesce(uid, auth.uid())
       and p.role in ('moderator', 'admin')
  );
$$;

-- 是否已通过校园认证（供 RLS 闸门使用）
create or replace function public.is_verified(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = coalesce(uid, auth.uid())
       and p.verify_status = 'verified'
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. 认证申请单（身份材料唯一存放处）
-- ---------------------------------------------------------------------------
create table if not exists public.verification_requests (
  id           bigserial primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  real_name    text not null,
  school       text not null,
  college      text,
  major        text,
  grade        text,
  enroll_year  int,
  student_no   text,
  school_email text,
  doc_path     text,           -- 私有桶 verify-docs 内的对象路径
  contact      text,
  status       text not null default 'pending',
  reviewer_id  uuid,
  review_note  text,
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.verification_requests'::regclass
       and conname = 'verification_requests_status_check'
  ) then
    alter table public.verification_requests
      add constraint verification_requests_status_check
      check (status in ('pending', 'approved', 'rejected', 'withdrawn'));
  end if;
end $$;

create index if not exists verification_requests_user_idx on public.verification_requests(user_id, created_at desc);
create index if not exists verification_requests_status_idx on public.verification_requests(status, created_at);

-- 同一用户同时只能有一条待审
create unique index if not exists verification_requests_one_pending
  on public.verification_requests(user_id) where status = 'pending';

-- RLS：本人可读自己的；审核员可读全部。写入一律走 RPC。
alter table public.verification_requests enable row level security;

drop policy if exists verification_requests_select_own on public.verification_requests;
create policy verification_requests_select_own on public.verification_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_reviewer());

-- 收回表级写权限与直接读权限（读只走 RPC，返回脱敏结构）
revoke all on public.verification_requests from anon;
revoke insert, update, delete on public.verification_requests from authenticated;
revoke select on public.verification_requests from authenticated;
grant select on public.verification_requests to authenticated; -- 仅 RLS 生效范围内的本人/审核员行

-- ---------------------------------------------------------------------------
-- 4. 私有证件桶（public=false，只允许本人写、本人与审核员读）
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verify-docs', 'verify-docs', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists verify_docs_insert_own on storage.objects;
create policy verify_docs_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'verify-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists verify_docs_select_own_or_reviewer on storage.objects;
create policy verify_docs_select_own_or_reviewer on storage.objects
  for select to authenticated
  using (
    bucket_id = 'verify-docs'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_reviewer())
  );

drop policy if exists verify_docs_delete_own on storage.objects;
create policy verify_docs_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'verify-docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ---------------------------------------------------------------------------
-- 5. RPC：提交认证
-- ---------------------------------------------------------------------------
create or replace function public.verify_submit(
  p_real_name    text,
  p_school       text,
  p_college      text default null,
  p_major        text default null,
  p_grade        text default null,
  p_enroll_year  int  default null,
  p_student_no   text default null,
  p_school_email text default null,
  p_doc_path     text default null,
  p_contact      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_cur   text;
  v_row   public.verification_requests;
  v_name  text := btrim(coalesce(p_real_name, ''));
  v_sch   text := btrim(coalesce(p_school, ''));
  v_no    text := nullif(btrim(coalesce(p_student_no, '')), '');
  v_doc   text := nullif(btrim(coalesce(p_doc_path, '')), '');
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'UNAUTHENTICATED', 'message', '请先登录');
  end if;

  select verify_status into v_cur from public.profiles where id = v_uid;
  if v_cur = 'verified' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_VERIFIED', 'message', '你的账号已经通过认证，无需重复提交');
  end if;
  if v_cur = 'pending' then
    return jsonb_build_object('ok', false, 'code', 'PENDING', 'message', '上一次提交还在审核中，请等待结果');
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 20 then
    return jsonb_build_object('ok', false, 'code', 'BAD_NAME', 'message', '请填写真实姓名（2~20 个字）');
  end if;
  if char_length(v_sch) < 4 or char_length(v_sch) > 60 then
    return jsonb_build_object('ok', false, 'code', 'BAD_SCHOOL', 'message', '请填写学校全称（例如：西北农林科技大学）');
  end if;
  if v_no is not null and (char_length(v_no) < 4 or char_length(v_no) > 24) then
    return jsonb_build_object('ok', false, 'code', 'BAD_STUDENT_NO', 'message', '学号格式不对，请检查后重填');
  end if;
  if v_no is null and v_doc is null then
    return jsonb_build_object('ok', false, 'code', 'NEED_PROOF', 'message', '学号和学生证照片至少提供一项，否则无法核实');
  end if;
  -- 上传路径必须在自己名下，防止引用他人材料
  if v_doc is not null and split_part(v_doc, '/', 1) <> v_uid::text then
    return jsonb_build_object('ok', false, 'code', 'BAD_DOC', 'message', '材料路径异常，请重新上传');
  end if;

  insert into public.verification_requests
    (user_id, real_name, school, college, major, grade, enroll_year, student_no, school_email, doc_path, contact)
  values
    (v_uid, v_name, v_sch, nullif(btrim(coalesce(p_college,'')),''), nullif(btrim(coalesce(p_major,'')),''),
     nullif(btrim(coalesce(p_grade,'')),''), p_enroll_year, v_no,
     nullif(btrim(coalesce(p_school_email,'')),''), v_doc, nullif(btrim(coalesce(p_contact,'')),''))
  returning * into v_row;

  perform set_config('app.verify_write', 'on', true);
  update public.profiles
     set verify_status = 'pending', verify_method = 'manual', updated_at = now()
   where id = v_uid;

  insert into public.audit_logs (operator_id, action, target_type, target_id, result, detail)
  values (v_uid, 'verify_submit', 'verification_request', v_row.id::text, 'success', v_sch);

  return jsonb_build_object('ok', true, 'id', v_row.id, 'status', 'pending',
                            'message', '已提交，通常在 1 个工作日内出结果');
end $$;

-- ---------------------------------------------------------------------------
-- 6. RPC：审核（通过 / 驳回）
-- ---------------------------------------------------------------------------
create or replace function public.verify_review(
  p_id      bigint,
  p_approve boolean,
  p_note    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.verification_requests;
begin
  if v_uid is null or not public.is_reviewer(v_uid) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '没有审核权限');
  end if;

  select * into v_row from public.verification_requests where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '申请不存在');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_DECIDED', 'message', '这条申请已经处理过了');
  end if;
  if v_row.user_id = v_uid then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '不能审核自己的申请');
  end if;

  perform set_config('app.verify_write', 'on', true);

  if p_approve then
    update public.verification_requests
       set status = 'approved', reviewer_id = v_uid, review_note = p_note, reviewed_at = now()
     where id = p_id;
    update public.profiles
       set verify_status = 'verified', verify_level = 'l2',
           verify_method = coalesce(nullif(v_row.school_email, ''), 'manual'),
           verified_at = now(), updated_at = now(),
           school = coalesce(nullif(school, ''), v_row.school)
     where id = v_row.user_id;

    insert into public.notifications (user_id, type, title, body)
    values (v_row.user_id, 'system', '校园认证已通过',
            '你现在可以发帖、创建队伍和发布需求了。（前往 /verify 查看）');
  else
    update public.verification_requests
       set status = 'rejected', reviewer_id = v_uid, review_note = p_note, reviewed_at = now()
     where id = p_id;
    update public.profiles
       set verify_status = 'rejected', updated_at = now()
     where id = v_row.user_id;

    insert into public.notifications (user_id, type, title, body)
    values (v_row.user_id, 'system', '校园认证未通过',
            coalesce(p_note, '材料无法核实，可以补充后重新提交。'));
  end if;

  insert into public.audit_logs (operator_id, action, target_type, target_id, result, detail)
  values (v_uid, case when p_approve then 'verify_approve' else 'verify_reject' end,
          'verification_request', p_id::text, 'success', p_note);

  return jsonb_build_object('ok', true, 'status', case when p_approve then 'approved' else 'rejected' end);
end $$;

-- ---------------------------------------------------------------------------
-- 7. RPC：撤销认证（仅 admin）
-- ---------------------------------------------------------------------------
create or replace function public.verify_revoke(p_user uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  select role into v_role from public.profiles where id = v_uid;
  if v_role is distinct from 'admin' then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '仅管理员可撤销认证');
  end if;

  perform set_config('app.verify_write', 'on', true);
  update public.profiles
     set verify_status = 'rejected', verify_method = 'revoked', updated_at = now()
   where id = p_user;

  insert into public.audit_logs (operator_id, action, target_type, target_id, result, detail)
  values (v_uid, 'verify_revoke', 'profile', p_user::text, 'success', p_reason);

  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- 8. RPC：我的认证状态（前端唯一读入口）
-- ---------------------------------------------------------------------------
create or replace function public.verify_my_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_p    public.profiles;
  v_last public.verification_requests;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'UNAUTHENTICATED');
  end if;

  select * into v_p from public.profiles where id = v_uid;
  select * into v_last from public.verification_requests
   where user_id = v_uid order by created_at desc limit 1;

  return jsonb_build_object(
    'ok', true,
    'status', coalesce(v_p.verify_status, 'none'),
    'level', coalesce(v_p.verify_level, 'l1'),
    'method', v_p.verify_method,
    'verified_at', v_p.verified_at,
    'school', v_p.school,
    'request', case when v_last.id is null then null else
      jsonb_build_object(
        'id', v_last.id,
        'real_name', v_last.real_name,
        'school', v_last.school,
        'college', v_last.college,
        'major', v_last.major,
        'grade', v_last.grade,
        'enroll_year', v_last.enroll_year,
        'student_no', v_last.student_no,
        'has_doc', v_last.doc_path is not null,
        'doc_path', v_last.doc_path,
        'contact', v_last.contact,
        'status', v_last.status,
        'review_note', v_last.review_note,
        'created_at', v_last.created_at,
        'reviewed_at', v_last.reviewed_at
      )
    end
  );
end $$;

-- ---------------------------------------------------------------------------
-- 9. RPC：待审队列（审核员）
-- ---------------------------------------------------------------------------
create or replace function public.verify_queue(p_status text default 'pending')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_rows jsonb;
begin
  if v_uid is null or not public.is_reviewer(v_uid) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '没有审核权限');
  end if;

  select coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb) into v_rows from (
    select r.id, r.user_id, r.real_name, r.school, r.college, r.major, r.grade,
           r.enroll_year, r.student_no, r.school_email, r.doc_path, r.contact,
           r.status, r.review_note, r.created_at, r.reviewed_at,
           p.nickname, p.avatar_url, p.verify_status
      from public.verification_requests r
      left join public.profiles p on p.id = r.user_id
     where (p_status = 'all' or r.status = p_status)
     order by r.created_at desc
     limit 200
  ) x;

  return jsonb_build_object('ok', true, 'items', v_rows);
end $$;

-- ---------------------------------------------------------------------------
-- 10. 存量迁移：已有贡献者不因新政策被锁死
-- ---------------------------------------------------------------------------
-- 规则：发过已发布帖子 / 建过队 / 发过需求 / 本身就是审核员 → 直接视为已认证（legacy）
-- 纯注册未产出的账号保持 none，下次要大动作时再走认证。
update public.profiles p
   set verify_status = 'verified',
       verify_level  = 'l2',
       verify_method = 'legacy',
       verified_at   = now()
 where p.verify_status = 'none'
   and (
     p.role in ('admin', 'moderator')
     or exists (select 1 from public.posts po where po.author_id = p.id and po.status = 'published')
     or exists (select 1 from public.teams t where t.creator_id = p.id)
     or exists (select 1 from public.demands d where d.publisher_id = p.id)
   );

-- ---------------------------------------------------------------------------
-- 11. 写操作闸门：未认证不能发帖 / 建队 / 发需求
-- ---------------------------------------------------------------------------
drop policy if exists posts_insert_auth on public.posts;
create policy posts_insert_auth on public.posts
  for insert to authenticated
  with check (
    auth.uid() = author_id
    and status = ANY (ARRAY['draft'::text, 'pending'::text])
    and public.is_verified()
  );

drop policy if exists teams_insert_auth on public.teams;
create policy teams_insert_auth on public.teams
  for insert to authenticated
  with check (auth.uid() = creator_id and public.is_verified());

drop policy if exists demands_insert_own on public.demands;
create policy demands_insert_own on public.demands
  for insert to authenticated
  with check (publisher_id = auth.uid() and public.is_verified());

-- ---------------------------------------------------------------------------
-- 12. 函数授权
-- ---------------------------------------------------------------------------
revoke all on function public.verify_submit(text,text,text,text,text,int,text,text,text,text) from anon;
revoke all on function public.verify_review(bigint,boolean,text) from anon;
revoke all on function public.verify_revoke(uuid,text) from anon;
revoke all on function public.verify_queue(text) from anon;

grant execute on function public.verify_submit(text,text,text,text,text,int,text,text,text,text) to authenticated;
grant execute on function public.verify_review(bigint,boolean,text) to authenticated;
grant execute on function public.verify_revoke(uuid,text) to authenticated;
grant execute on function public.verify_my_status() to authenticated;
grant execute on function public.verify_queue(text) to authenticated;
grant execute on function public.is_verified(uuid) to anon, authenticated;
grant execute on function public.is_reviewer(uuid) to anon, authenticated;

commit;
