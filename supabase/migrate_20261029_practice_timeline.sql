-- =============================================================================
-- 实践过程时间线：practices.timeline
--
-- 为什么需要这一列：
--   一份实践档案真正的价值不是「一段摘要 + 几张图」，而是「这件事是怎么做成的」。
--   outputs / pitfalls 只回答"留下了什么"和"踩了什么坑"，缺了中间的过程。
--   这一列按时间顺序存节点：立项/对接 → 实践进行 → 产出交付 → 复盘归档。
--
-- 结构（与 outputs / pitfalls 同构，jsonb 数组，便于一次查出）：
--   [{ "id":1, "date":"2026-07-21", "kind":"day",
--      "title":"第 1 天 · 界石铺红军长征纪念馆",
--      "desc":"…", "outputId":1, "media":["/content/gallery/g03.jpg"] }]
--   kind 枚举：launch | day | output | review
--   outputId 指向 practices.outputs[].id，用于在过程里直接给出下载入口
--
-- 幂等：add column if not exists + 约束先查 pg_constraint 再建，可重复执行。
-- 兼容：前端读取时若本迁移未执行会退回旧列清单（见 services/domains/practices.js
--       的 practiceSelect），档案页不会因缺列而白屏。
-- =============================================================================

alter table public.practices
  add column if not exists timeline jsonb not null default '[]'::jsonb;

-- 只允许数组：写成对象会让前端 .map 直接抛错
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.practices'::regclass
      and conname = 'practices_timeline_is_array'
  ) then
    alter table public.practices
      add constraint practices_timeline_is_array
      check (jsonb_typeof(timeline) = 'array');
  end if;
end $$;

-- 节点上限 60 条：一天一条也够记录两个月，超出说明该拆成多期档案
comment on column public.practices.timeline is
  '实践过程节点（jsonb 数组，按日期升序）：launch|day|output|review，最多 60 条';

-- 说明：不建 jsonb 索引。时间线只在详情页按主键取单条，
-- 没有"按节点内容检索"的场景，建了只是白占写入成本。
