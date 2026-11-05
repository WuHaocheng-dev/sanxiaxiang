-- ============================================================================
-- profiles 联系方式收口：微信 / QQ / contact_public 只允许本人读取
--
-- 背景：profiles 表一直保留着 Supabase 默认的整表 select 授权，
--       而 RLS 的 select 策略是 using (true)。于是任何拿到 anon key 的人
--       都能直接 GET /rest/v1/profiles?select=id,wechat,qq，
--       绕过 contact_public 开关把全站联系方式拉走；get_user_public_card
--       里的脱敏逻辑对「直连表」并不生效。
--
-- 做法：撤销整表 select，按「当前实际列」动态授予除 wechat/qq/contact_public
--       以外的所有列（不写死列名，后续加列不会因漏授而白屏）；
--       本人读取自己联系方式改走 SECURITY DEFINER 函数 get_my_contacts()。
--
-- 执行：Supabase SQL Editor 里整段执行。前端已做兼容降级，
--       先发前端或先跑 SQL 都不会白屏（执行前联系方式块读不到，执行后恢复）。
-- ============================================================================

do $$
declare
  c record;
begin
  revoke select on public.profiles from anon, authenticated;

  for c in
    select column_name
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'profiles'
       and column_name not in ('wechat', 'qq', 'contact_public')
  loop
    execute format('grant select (%I) on public.profiles to anon, authenticated', c.column_name);
  end loop;
end $$;

create or replace function public.get_my_contacts()
returns table (wechat text, qq text, contact_public boolean)
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(p.wechat, '')::text,
         coalesce(p.qq, '')::text,
         coalesce(p.contact_public, false)
    from public.profiles p
   where p.id = auth.uid()
$$;

-- Supabase 的默认权限会给新建函数同时授予 anon（不只是 PUBLIC），
-- 只 revoke PUBLIC 仍会留下 anon 的显式授权，必须连 anon 一起收回。
revoke all on function public.get_my_contacts() from public;
revoke all on function public.get_my_contacts() from anon;
grant execute on function public.get_my_contacts() to authenticated;

comment on function public.get_my_contacts() is
  '返回当前登录用户自己的微信/QQ/公开开关；用于个人资料页回填，避免给整表联系方式开 select。';
