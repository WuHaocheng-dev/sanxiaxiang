-- =============================================================================
-- 需求发布的真实性字段：demands.verify_status
--
-- 为什么需要这一列：
--   需求对接是平台唯一「一方给承诺、另一方照着去」的链路。队伍看到一个县要 12 个人、
--   包食宿，很可能直接买票。发布方是谁、有没有单位背书，不是可选项——没有它，
--   一条假需求就能骗走一支队伍的一个暑假。
--   前端已要求填写「联系人 + 可回拨电话 + 单位佐证（信用代码 / 单位公开电话 / 官网）」，
--   佐证原文存在 detail.proof；这里只存核验结论，供列表与详情页展示。
--
-- 三态（刻意不叫 verified/unverified 两态）：
--   unverified  没留佐证（历史数据、演示种子）
--   pending     留了佐证，等待核实——新发布的默认值
--   verified    审核员核对通过
--   rejected    核对不通过（信息对不上），页面按"已下架"处理，不删数据留痕
--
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

-- 审核台按「待核实 + 最新发布」取队列，部分索引只为这一个小集合服务
create index if not exists demands_verify_pending_idx
  on public.demands (published_at desc)
  where verify_status = 'pending';

-- 核验动作只放开给审核员/管理员：走 security definer 函数，避免前端直改列。
-- 与 review_decide 同风格：函数内自查角色，前端拿不到"假装自己是审核员"的口子。
--
-- 审计留痕：原来 audit_logs 只能记"做了什么"，记不下"从什么改成什么"。
-- 核验结论恰恰要看前后值（一条需求被驳回过又被通过，是有意义的信号），
-- 所以补一列 detail jsonb；补不了也不阻断核验（嵌套异常块只回滚 insert 本身）。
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

  update public.demands
     set verify_status = p_status
   where id = p_demand_id;

  -- 留痕：谁在什么时候把一条需求判成了什么，出问题要能倒查。
  -- 用嵌套块：audit_logs 缺列/缺表时只回滚这一次 insert，核验结果照常保留。
  begin
    insert into public.audit_logs (operator_id, action, target_type, target_id, result, detail)
    values (
      auth.uid(),
      'demand.verify',
      'demand',
      p_demand_id::text,
      'success',
      jsonb_build_object('from', v_old, 'to', p_status, 'note', coalesce(p_note, ''))
    );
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
