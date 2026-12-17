/**
 * 领域：联系方式 / 用户公开卡片
 *
 * 设计目标（对应「削减私信」需求）：
 *   站内私信作为辅助联系方式保留在平台数据库，仅双方可见、注销时删除；
 *   鼓励交换微信/QQ 后去站外聊，降低站内聊天压力。
 *   本文件只负责「取对方的公开卡片」——点头像看到对方是谁、哪个小队、能否联系。
 *   明文微信/QQ 由后端 get_user_public_card 把关：仅对方公开或看自己时返回。
 *
 * 降级策略：
 *   - 本地演示模式 / RPC 未安装（迁移没跑）→ getUserCard 返回 null，
 *     调用方（UserCard）会自动用已知字段（昵称/队伍）兜底，绝不报错。
 */
import { supabase, isRemoteMode } from '../internal.js'
import { useAuthStore } from '../../stores/auth.js'

/** 取某用户的公开卡片；拿不到（无权限 / 未部署迁移 / 本地演示）返回 null */
export async function getUserCard(uid) {
  if (!uid || !isRemoteMode || !supabase) return null
  try {
    const { data, error } = await supabase.rpc('get_user_public_card', { target_user: uid })
    if (error) {
      // 函数不存在（PGRST202/42883）等：静默降级，不抛错打断 UI
      if (/PGRST202|42883|does not exist/i.test(String(error.message || ''))) return null
      return null
    }
    if (!data) return null
    return {
      id: data.id,
      nickname: data.nickname || '',
      identity: data.identity || '',
      school: data.school || '',
      verifyStatus: data.verifyStatus || 'none',
      avatar: data.avatar || '',
      team: data.team || '',
      maskedName: data.maskedName || '',
      contactPublic: Boolean(data.contactPublic),
      wechat: data.wechat || '',
      qq: data.qq || '',
      isSelf: Boolean(data.isSelf)
    }
  } catch {
    return null
  }
}

/** 读取「我」自己的联系方式（来自 auth store 镜像） */
export function getMyContact() {
  const auth = useAuthStore()
  const p = auth.profile || {}
  return {
    wechat: p.wechat || '',
    qq: p.qq || '',
    contactPublic: Boolean(p.contactPublic)
  }
}

/**
 * 保存「我」的联系方式。
 * 经 auth.updateProfile 落库（那里已处理「列不存在时静默降级」），保证核心资料不丢。
 */
export async function updateContact(patch = {}) {
  const auth = useAuthStore()
  return auth.updateProfile({
    wechat: String(patch.wechat || '').trim().slice(0, 40),
    qq: String(patch.qq || '').trim().slice(0, 40),
    contactPublic: Boolean(patch.contactPublic)
  })
}

export default { getUserCard, getMyContact, updateContact }
