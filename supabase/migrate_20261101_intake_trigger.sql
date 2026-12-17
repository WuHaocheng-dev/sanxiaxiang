-- 新建队伍自动配一把录入钥匙（2026-11-01）
--
-- 为什么用触发器：录入链接是「把材料收上来」的唯一入口，漏建一行 token，
-- 这支队的链接就是空的，管理员得手工补。与其靠人记得，不如建队即生成。
-- 令牌单独一张表（无 RLS 策略），只有 service_role 能读，公开接口拿不到。

create or replace function public.create_team_intake_token()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.team_intake_tokens (team_id)
  values (new.id)
  on conflict (team_id) do nothing;
  return new;
end
$function$;

drop trigger if exists trg_team_intake_token on public.teams;
create trigger trg_team_intake_token
  after insert on public.teams
  for each row execute function public.create_team_intake_token();

-- 存量补齐：任何还没有钥匙的队伍都补一把
insert into public.team_intake_tokens (team_id)
select t.id from public.teams t
  left join public.team_intake_tokens k on k.team_id = t.id
 where k.team_id is null
on conflict (team_id) do nothing;
