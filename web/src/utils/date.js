/**
 * 本地日期工具。
 *
 * 背景：全站多处用 `new Date().toISOString().slice(0, 10)` 取「今天」，
 * 但 toISOString 返回 UTC —— 北京时间 00:00–07:59 的用户，UTC 日期仍是前一天，
 * 于是日期下限、未读「今天」计数、本地记录的创建日期都会整体偏一天。
 * 站内面向国内用户，应按本地时区取日期，统一用这里的 todayISO()。
 *
 * 服务端限流日界（functions/api/*.js 里的 UTC 日键）保持 UTC 不影响正确性，
 * 只是每天在北京时间 08:00 换日，属可接受的既定行为，不在此处改。
 */
export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
