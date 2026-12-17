-- =============================================================================
-- 20261104 · 队伍城市码（组队阶段的「就近」判定）
--
-- 背景：teams 只有 province / city 两个自由文本字段，
--       「平凉·静宁」「包头」「甘肃省」这类写法无法做同城匹配，
--       组队大厅只能退化成「同省 + 邻省」。
--
-- 方案（与用户确认过的隐私边界一致）：
--   1. 不存用户精确坐标，不引入 PostGIS；
--   2. 只给队伍存两个六位城市码：
--        home_city_code     队伍常驻城市（一般是学校所在城市）
--        practice_city_code 实践所在城市（实际下乡目的地）
--   3. 旧文本字段 province / city 保留，继续用于展示与旧数据兼容；
--      前端用 web/src/data/cities.js 从旧文本反推城市码。
--
-- 执行：node scripts/db-query.mjs --file supabase/migrate_20261104_team_city_codes.sql
-- =============================================================================

alter table public.teams
  add column if not exists home_city_code     text,
  add column if not exists practice_city_code text;

comment on column public.teams.home_city_code     is '队伍常驻城市（GB/T 2260 六位码），用于同城组队推荐';
comment on column public.teams.practice_city_code is '实践所在城市（GB/T 2260 六位码），用于发现附近队伍';

-- 六位数字或空：脏值会在前端静默失效，不如写库时直接拦住
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'teams_city_code_chk') then
    alter table public.teams
      add constraint teams_city_code_chk check (
        (home_city_code     is null or home_city_code     ~ '^[0-9]{6}$') and
        (practice_city_code is null or practice_city_code ~ '^[0-9]{6}$')
      ) not valid;
  end if;
end $$;

create index if not exists idx_teams_home_city     on public.teams (home_city_code);
create index if not exists idx_teams_practice_city on public.teams (practice_city_code);

-- 存量回填：唯一一支有真实地区信息的队伍（甘肃省 / 平凉市）
update public.teams
   set practice_city_code = '620800'
 where id = 1
   and practice_city_code is null;

-- teams 的权限是列级的（Supabase 默认展开授权），新增列不会自动继承，
-- 必须补授权，否则页面 select 会直接 400（column does not exist / permission denied）。
grant select (home_city_code, practice_city_code) on public.teams to anon, authenticated, service_role;
grant insert (home_city_code, practice_city_code) on public.teams to authenticated, service_role;
grant update (home_city_code, practice_city_code) on public.teams to authenticated, service_role;
