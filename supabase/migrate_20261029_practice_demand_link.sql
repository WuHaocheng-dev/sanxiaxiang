-- =============================================================================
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
-- =============================================================================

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
