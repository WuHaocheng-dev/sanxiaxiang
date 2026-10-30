/**
 * 师者同行——老师/团委端入驻。
 *
 * 平台三方定位的第三端（大学生端 / 乡约计划地方端 / 师者同行老师端）。
 * 最小版：一张入驻申请表 + 本地暂存；远端模式写 mentor_applications 表，
 * 由平台运营人工核实教工身份后开通「指导教师」角色。
 *
 * 为什么不直接给角色：老师身份造假成本极低（填个学校就行），
 * 所以流程是「申请 → 人工核实 → 开通」，表单里就说明这一点。
 */
import { supabase, isRemoteMode } from '../internal.js'

const LS_KEY = 'mentor:applications'

function readLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]') } catch { return [] }
}
function writeLocal(list) {
  localStorage.setItem(LS_KEY, JSON.stringify(list))
}

export default {
  /** 提交入驻申请（免登录——老师不一定注册过，先表后账） */
  async applyMentor(input = {}) {
    const f = input
    const name = String(f.name || '').trim()
    const school = String(f.school || '').trim()
    const phone = String(f.phone || '').replace(/[\s-]/g, '')
    const role = String(f.role || '').trim()

    if (name.length < 2) return { ok: false, message: '请填写真实姓名（至少 2 个字）' }
    if (name.length > 20) return { ok: false, message: '姓名不要超过 20 个字' }
    if (!school) return { ok: false, message: '请填写学校 / 单位全称' }
    if (!role) return { ok: false, message: '请选择您的身份' }
    if (!/^1\d{10}$/.test(phone)) return { ok: false, message: '请填写 11 位手机号，方便工作人员核实身份' }

    const rec = {
      id: 'ma-' + Date.now().toString(36),
      name, school, role, phone,
      title: String(f.title || '').trim(),
      email: String(f.email || '').trim(),
      teamsText: String(f.teamsText || '').trim(),
      note: String(f.note || '').trim(),
      status: 'pending', // pending → approved / rejected（运营侧）
      createdAt: new Date().toISOString(),
      demo: !isRemoteMode
    }

    if (isRemoteMode) {
      // 远端模式：写 Supabase；表未建时优雅降级为本地暂存（不阻断老师提交）
      try {
        const { error } = await supabase.from('mentor_applications').insert(rec)
        if (error) throw error
        return { ok: true, id: rec.id }
      } catch { /* fallthrough */ }
    }
    const list = readLocal()
    list.unshift(rec)
    writeLocal(list.slice(0, 20))
    return { ok: true, id: rec.id, demo: rec.demo }
  },

  /** 我的申请（本机视角；远端模式按当前登录人查，最小版先只看本机） */
  getMine() {
    return readLocal()
  }
}
