/**
 * 站点级配置（单一事实源）
 *
 * 联系邮箱只在这里维护：页脚、用户协议、隐私政策、登录邀请提示统一引用。
 * 修改后无需再去各页面搜索硬编码地址。
 */
export const CONTACT_EMAIL = '3354819162@qq.com'

/** 生成带主题的 mailto 链接，主题按场景区分，便于运营分拣。 */
export function contactMailto(subject = '乡土青行联系与申诉') {
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`
}
