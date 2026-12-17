/**
 * 校园身份认证服务（verify 域）
 *
 * 背景：平台定位是「大学生三下乡」，但注册只要一个邮箱。为了让运营能分辨
 * 「真学生」和「进来灌水的人」，把写操作（发帖/建队/发需求）挂到认证状态后面。
 *
 * 信任分层：
 *   none      可浏览、可收藏、可完善资料
 *   pending   材料已提交，等审核
 *   verified  可发帖 / 建队 / 发需求 / 认领需求
 *   rejected  材料没通过，可以补充后重交
 *
 * 所有身份材料（真名、学号、学生证照片）不进 profiles——那张表是公开可读的。
 * 材料只在 verification_requests 里，前端只能通过 RPC 拿到自己那一条。
 */
import { supabase, isRemoteMode } from '../internal.js'
import { compressImage } from '../../utils/media.js'

const LS_KEY = 'sx:verify-local'
const BUCKET = 'verify-docs'

/** 演示模式（未配置 Supabase）下的假状态，让 UI 全流程可走通 */
function localRead() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || 'null')
  } catch {
    return null
  }
}

function localWrite(v) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(v))
  } catch { /* 隐私模式下忽略 */ }
}

const EMPTY = {
  ok: true,
  status: 'none',
  level: 'l1',
  method: null,
  verifiedAt: null,
  school: '',
  request: null
}

/** 把后端 jsonb 统一成前端好用的驼峰结构 */
function mapStatus(raw) {
  if (!raw) return { ...EMPTY }
  const r = raw.request
  return {
    ok: raw.ok !== false,
    status: raw.status || 'none',
    level: raw.level || 'l1',
    method: raw.method || null,
    verifiedAt: raw.verified_at || null,
    school: raw.school || '',
    request: r
      ? {
          id: r.id,
          realName: r.real_name || '',
          school: r.school || '',
          college: r.college || '',
          major: r.major || '',
          grade: r.grade || '',
          enrollYear: r.enroll_year || null,
          studentNo: r.student_no || '',
          hasDoc: Boolean(r.has_doc),
          docPath: r.doc_path || '',
          contact: r.contact || '',
          status: r.status || 'pending',
          reviewNote: r.review_note || '',
          createdAt: r.created_at || null,
          reviewedAt: r.reviewed_at || null
        }
      : null
  };
}

export default {
  /** 当前用户的认证状态（页面进主入口） */
  async fetchMyStatus() {
    if (!isRemoteMode || !supabase) {
      const local = localRead()
      return local ? { ...EMPTY, ...local } : { ...EMPTY }
    }
    const { data, error } = await supabase.rpc('verify_my_status')
    if (error) throw error
    return mapStatus(data)
  },

  /**
   * 发送学校邮箱验证码。
   *
   * 为什么走 Pages Function 而不是直接调 RPC：
   * 码的证明力来自「只有能登录该邮箱的人才收得到」，所以明文码不能经过前端。
   * 服务端生成 → 库里只存 hash → 直接发信，前端全程看不到码。
   *
   * @returns {Promise<{ok:boolean, reason?:string, masked?:string, ttl?:number}>}
   */
  async sendSchoolEmailCode(email, realName) {
    const addr = String(email || '').trim().toLowerCase()
    if (!isRemoteMode || !supabase) {
      return { ok: false, reason: 'demo' }
    }
    const { data: sess } = await supabase.auth.getSession()
    const token = sess?.session?.access_token
    if (!token) return { ok: false, reason: 'auth' }

    try {
      const r = await fetch('/api/school-email', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ email: addr, realName: String(realName || '').trim() })
      })
      const data = await r.json().catch(() => null)
      if (!data) return { ok: false, reason: 'server' }
      return data
    } catch {
      return { ok: false, reason: 'network' }
    }
  },

  /** 回填 6 位码；校验通过即自动认证，不需要人工审核 */
  async confirmSchoolEmailCode(email, code) {
    if (!isRemoteMode || !supabase) return { ok: false, reason: 'demo' }
    const { data, error } = await supabase.rpc('confirm_school_email_code', {
      p_email: String(email || '').trim().toLowerCase(),
      p_code: String(code || '').trim()
    })
    if (error) return { ok: false, reason: 'server', message: error.message }
    return data || { ok: false, reason: 'server' }
  },

  /** 邮箱验证通道是否已配置（决定页面显示「邮箱秒过」还是直接引导人工） */
  async mailChannelReady() {
    if (!isRemoteMode) return false
    try {
      const r = await fetch('/api/school-email')
      const data = await r.json().catch(() => null)
      return Boolean(data?.configured)
    } catch {
      return false
    }
  },

  /** 已绑定的学校邮箱（打码返回，前端不拿完整地址） */
  async mySchoolEmail() {
    if (!isRemoteMode || !supabase) return {}
    const { data, error } = await supabase.rpc('my_school_email')
    if (error) return {}
    return data || {}
  },

  /**
   * 上传学生证/校园卡照片到**私有桶**。
   * 路径第一段必须是自己的 uid —— 存储策略按这段做归属校验，
   * 也是 verify_submit 里拒绝他人路径的依据。
   * @returns {Promise<{path:string}>}
   */
  async uploadDoc(file) {
    if (!file) throw new Error('请选择图片')
    if (!isRemoteMode || !supabase) throw new Error('演示模式无法上传，请登录后重试')

    const { data: userData, error: userErr } = await supabase.auth.getUser()
    const uid = userData?.user?.id
    if (userErr || !uid) throw new Error('登录状态已失效，请重新登录')

    // 长边 1400 足够看清证件文字，又不至于让审核台拉半天
    const { blob } = await compressImage(file, { maxEdge: 1400, quality: 0.82 })
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${uid}/${Date.now()}.${ext}`

    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
      contentType: blob.type || 'image/jpeg',
      upsert: false,
      cacheControl: '3600'
    })
    if (error) {
      if (/bucket/i.test(error.message || '')) {
        throw new Error('证件存储未就绪，请稍后再试或联系管理员')
      }
      throw new Error(error.message || '上传失败，请重试')
    }
    return { path }
  },

  /** 提交认证申请 */
  async submit(payload = {}) {
    const body = {
      p_real_name: String(payload.realName || '').trim(),
      p_school: String(payload.school || '').trim(),
      p_college: String(payload.college || '').trim() || null,
      p_major: String(payload.major || '').trim() || null,
      p_grade: String(payload.grade || '').trim() || null,
      p_enroll_year: payload.enrollYear ? Number(payload.enrollYear) : null,
      p_student_no: String(payload.studentNo || '').trim() || null,
      p_school_email: String(payload.schoolEmail || '').trim() || null,
      p_doc_path: payload.docPath || null,
      p_contact: String(payload.contact || '').trim() || null
    }

    if (!isRemoteMode || !supabase) {
      const state = { status: 'pending', level: 'l1', request: { ...body, status: 'pending' } }
      localWrite(state)
      return { ok: true, status: 'pending', message: '已提交（演示模式，不会真的有人审）' }
    }

    const { data, error } = await supabase.rpc('verify_submit', body)
    if (error) return { ok: false, message: error.message || '提交失败' }
    if (!data?.ok) return { ok: false, code: data?.code, message: data?.message || '提交失败' }
    return { ok: true, status: data.status, id: data.id, message: data.message }
  },

  /** 审核队列（仅 moderator / admin；前端不构成安全边界，服务端会再判一次） */
  async queue(status = 'pending') {
    if (!isRemoteMode || !supabase) return { ok: true, items: [] }
    const { data, error } = await supabase.rpc('verify_queue', { p_status: status })
    if (error) return { ok: false, items: [], message: error.message }
    if (!data?.ok) return { ok: false, items: [], message: data?.message || '没有审核权限' }
    return {
      ok: true,
      items: (data.items || []).map((r) => ({
        id: r.id,
        userId: r.user_id,
        realName: r.real_name || '',
        school: r.school || '',
        college: r.college || '',
        major: r.major || '',
        grade: r.grade || '',
        enrollYear: r.enroll_year || null,
        studentNo: r.student_no || '',
        schoolEmail: r.school_email || '',
        docPath: r.doc_path || '',
        contact: r.contact || '',
        status: r.status,
        reviewNote: r.review_note || '',
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
        nickname: r.nickname || '',
        avatar: r.avatar_url || ''
      }))
    }
  },

  /** 审核通过 / 驳回 */
  async review(id, approve, note = '') {
    if (!isRemoteMode || !supabase) return { ok: false, message: '演示模式不支持' }
    const { data, error } = await supabase.rpc('verify_review', {
      p_id: Number(id),
      p_approve: Boolean(approve),
      p_note: note || null
    })
    if (error) return { ok: false, message: error.message }
    if (!data?.ok) return { ok: false, code: data?.code, message: data?.message || '操作失败' }
    return { ok: true, status: data.status }
  },

  /** 撤销认证（仅 admin） */
  async revoke(userId, reason = '') {
    if (!isRemoteMode || !supabase) return { ok: false, message: '演示模式不支持' }
    const { data, error } = await supabase.rpc('verify_revoke', {
      p_user: userId,
      p_reason: reason || null
    })
    if (error) return { ok: false, message: error.message }
    if (!data?.ok) return { ok: false, message: data?.message || '操作失败' }
    return { ok: true }
  },

  /**
   * 取证件照片的临时可读地址。
   * 私有桶不能公开访问，只能签名；有效期 5 分钟，只在审核台内部用。
   */
  async docUrl(path) {
    if (!path || !isRemoteMode || !supabase) return ''
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300)
    if (error) return ''
    return data?.signedUrl || ''
  },

  /** 同一用户是否可以执行写操作 */
  canWrite(status) {
    return status === 'verified'
  }
}
