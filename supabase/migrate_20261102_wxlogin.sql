-- 微信扫码登录票据表
--
-- 为什么用「票据」而不是直接回调：微信小程序不能把 openid 直接给网页，
-- 网页也不能直接调微信接口（AppSecret 必须留在服务端）。于是中间放一张一次性票据：
--   网页 create → 拿到 ticket，展示小程序码
--   小程序扫码 → 云函数带 ticket + openid 回调 confirm
--   网页 poll   → 拿到 token_hash，就地换成 Supabase 会话
--
-- 安全要点：
--   · ticket 一次性、5 分钟过期、poll 取到即作废（consumed_at）
--   · 表开 RLS 但不建任何 policy → 只有 service_role 能读写，
--     否则 anon key 能直接 select 出别人的 token_hash（等于拿到别人的会话）
create table if not exists public.wx_login_tickets (
  ticket      text primary key,
  status      text not null default 'pending',  -- pending | confirmed
  openid      text,
  user_id     uuid,
  token_hash  text,
  is_new_user boolean not null default false,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  consumed_at timestamptz
);

alter table public.wx_login_tickets enable row level security;

-- 过期清理用（每次 create 顺手删一批，不需要定时任务）
create index if not exists wx_login_tickets_expires_idx on public.wx_login_tickets (expires_at);

comment on table public.wx_login_tickets is '微信扫码登录一次性票据；无 RLS policy，仅 service_role 可访问';
