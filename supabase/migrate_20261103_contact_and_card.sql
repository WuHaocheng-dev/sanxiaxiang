-- =====================================================================
-- 2026-11-03  联系方式 + 用户卡片
-- ---------------------------------------------------------------------
-- 背景：
--   原私信是一套完整的「站内托管聊天」——存消息、做未读、要审核。
--   对一个小团队来说服务器压力与内容安全负担都不小。
--   本迁移把「联系」从「托管聊天」降级为「交换微信/QQ 后去站外聊」：
--     1) profiles 增加 wechat / qq / contact_public 三列；
--     2) 建 get_user_public_card(uid) —— 点头像看对方是谁、哪个小队、能不能联系，
--        明文微信/QQ 只在「对方公开」或「看自己」时返回，其余一律 null。
--   没执行本文件时，前端自动降级：联系方式留空、用户卡片只显示已知字段，不报错。
-- =====================================================================

-- 0) profiles 加联系方式列（幂等）
alter table if exists public.profiles
  add column if not exists wechat         text default '',
  add column if not exists qq            text default '',
  add column if not exists contact_public boolean not null default false;

comment on column public.profiles.wechat is '微信，仅当 contact_public=true 或本人可见';
comment on column public.profiles.qq is 'QQ，仅当 contact_public=true 或本人可见';
comment on column public.profiles.contact_public is '是否允许其他登录用户看到我的微信/QQ';

-- 1) 用户公开卡片：点头像看「谁 / 哪个小队 / 能否联系」
--    SECURITY DEFINER：以库 owner 身份读 contact 列（profiles 公开 GRANT 不含这两列），
--    再在函数内用 auth.uid() 判断是否泄露明文。
create or replace function public.get_user_public_card(target_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_is_self  boolean;
  p          record;
  tname      text;
begin
  select
    nickname, identity, school, verify_status, avatar_url,
    wechat, qq, contact_public
  into p
  from public.profiles
  where id = target_user;

  if p is null then
    return null;
  end if;

  v_is_self := (v_uid is not null and v_uid = target_user);

  -- 所属小队：取该用户 status='active' 的任一队伍名（队长优先）
  select tm.name
  into tname
  from public.team_members m
  join public.teams tm on tm.id = m.team_id
  where m.user_id = target_user
    and m.status = 'active'
  order by (m.role = 'leader') desc, m.joined_at asc
  limit 1;

  return jsonb_build_object(
    'id', target_user,
    'nickname', coalesce(p.nickname, ''),
    'identity', coalesce(p.identity, ''),
    'school', coalesce(p.school, ''),
    'verifyStatus', coalesce(p.verify_status, 'none'),
    'avatar', coalesce(p.avatar_url, ''),
    'team', coalesce(tname, ''),
    'contactPublic', p.contact_public,
    'wechat', case when (p.contact_public or v_is_self) then coalesce(p.wechat, '') else '' end,
    'qq', case when (p.contact_public or v_is_self) then coalesce(p.qq, '') else '' end,
    'isSelf', v_is_self
  );
end;
$$;

grant execute on function public.get_user_public_card(uuid) to anon, authenticated;

-- 2) 让已登录用户能更新自己的联系方式（列级，避免整行 UPDATE 越权）
--    profiles 已有「本人可改本人」的 RLS；这里补列级授权，保证 wechat/qq/contact_public 可写。
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='profiles' and column_name='wechat'
  ) then
    -- 仅当列存在时执行授权（重复执行幂等）
    execute 'grant update (wechat, qq, contact_public) on public.profiles to authenticated';
  end if;
end $$;
