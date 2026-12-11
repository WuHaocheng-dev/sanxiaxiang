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
      // 表结构是 snake_case，id 是 uuid 由数据库生成。
      // 早期版本把上面这个前端结构原样插进去（teamsText / createdAt / id='ma-xxx'），
      // 三处全对不上 → insert 必然 42703 / 22P02，再被 catch 吞掉退回 localStorage，
      // 页面显示「提交成功」，运营端一条也收不到。现在按表结构显式映射。
      // 2026-12-11 起不再直插 mentor_applications：匿名 INSERT 又没有限流，
      // 等于把公开写入口暴露给脚本党（两轮安全审计都点名过）。统一走
      // /api/mentor-apply：Origin 校验 + IP 每日限流 + 敏感词，服务端用 anon key
      // 落库，RLS 仍是最终裁决。
      try {
        const res = await fetch('/api/mentor-apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: rec.name,
            school: rec.school,
            role: rec.role,
            phone: rec.phone,
            title: rec.title || null,
            email: rec.email || null,
            teams_text: rec.teamsText || null,
            note: rec.note || null
          })
        })
        if (res.ok) return { ok: true }
        // 接口未部署（404）或未配置（503）：与旧「表还没建」同策略，降级本地暂存，
        // 页面如实说明「还没真正送达」。
        if (res.status === 404 || res.status === 503) {
          const list = readLocal()
          list.unshift(rec)
          writeLocal(list.slice(0, 20))
          return { ok: true, id: rec.id, pendingSync: true }
        }
        // 服务端明确拒绝（429 限流 / 400 校验 / 403 Origin）必须让老师看到原因，
        // 否则又是一次静默丢失。
        let msg = ''
        try { msg = String((await res.json())?.error || '') } catch { /* 非 JSON 响应 */ }
        console.warn('[mentor] 入驻申请被拒：', res.status, msg)
        return { ok: false, message: '提交失败：' + (msg || '服务暂时不可用') + '，请稍后重试或直接联系平台' }
      } catch (e) {
        // 网络不通：落本地，并在提示里说清楚「还没真正送达」
        console.warn('[mentor] 入驻申请网络异常：', String(e?.message || e))
        const list = readLocal()
        list.unshift(rec)
        writeLocal(list.slice(0, 20))
        return { ok: true, id: rec.id, pendingSync: true }
      }
    }
    const list = readLocal()
    list.unshift(rec)
    writeLocal(list.slice(0, 20))
    return { ok: true, id: rec.id, demo: rec.demo }
  },

  /** 运营端：导师入驻申请列表（RLS 只放行 moderator / admin） */
  async listApplications(status = 'pending') {
    if (!isRemoteMode || !supabase) return readLocal()
    let q = supabase.from('mentor_applications')
      .select('id, name, school, role, title, phone, email, teams_text, note, status, created_at')
      .order('created_at', { ascending: false }).limit(200)
    if (status && status !== 'all') q = q.eq('status', status)
    const { data, error } = await q
    if (error) {
      console.warn('[mentor] 读取申请列表失败：', error.message)
      return []
    }
    return (data || []).map((r) => ({
      id: r.id,
      name: r.name,
      school: r.school,
      role: r.role,
      title: r.title || '',
      phone: r.phone,
      email: r.email || '',
      teamsText: r.teams_text || '',
      note: r.note || '',
      status: r.status,
      createdAt: r.created_at
    }))
  },

  /** 运营端：通过 / 驳回 */
  async reviewApplication(id, approve, note = '') {
    if (!isRemoteMode || !supabase) return { ok: false, message: '演示模式不支持' }
    const { error } = await supabase.from('mentor_applications')
      .update({ status: approve ? 'approved' : 'rejected', note: note || null })
      .eq('id', id)
    if (error) return { ok: false, message: error.message }
    return { ok: true }
  },

  /** 我的申请（本机视角；远端模式按当前登录人查，最小版先只看本机） */
  getMine() {
    return readLocal()
  }
}
