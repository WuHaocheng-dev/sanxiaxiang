/**
 * 领域：实践地需求对接 demands
 *
 * 这是平台唯一"反向"的链路：以前只有学生找队伍，现在 village/合作社/学校 也能发需求，
 * 队伍去认领。表名约定（远端模式）：demands、demand_claims。
 *
 * 双模式：
 *  - 远端：读 public.demands（RLS 允许游客读 open/matched），认领写 demand_claims
 *  - 本地：读 src/data/demands.json，认领写 localStorage（演示）
 *
 * 隐私约定（重要，不是可选项）：contact_phone 属于发布方个人信息，
 * 只在该需求被当前用户认领后返回明文，列表接口一律脱敏成 139****6721。
 */
import { supabase, getData, remoteOrLocal, sanitizeKeyword } from '../internal.js'
import { todayISO } from '../../utils/date.js'

const LS_CLAIMS = 'demands:claims'
const LS_PREFS = 'demands:prefs'
// 本机发布的需求（本地演示模式没有后端，但"发出去能看到"这件事必须成立，
// 否则发布表单提交完就消失，用户会以为没成功）
const LS_LOCAL = 'demands:local'
const LS_SEEN = 'demands:seen-at'

// ---------- 行 → 前端结构 ----------
/** 手机号脱敏：保留前三后四，中间打星 */
export function maskPhone(phone) {
  const s = String(phone || '')
  if (!s) return ''
  if (s.includes('*')) return s
  return s.length >= 8 ? `${s.slice(0, 3)}****${s.slice(-4)}` : s
}

function normalize(row) {
  if (!row) return null
  const d = row.detail || {}
  return {
    id: row.id,
    title: row.title,
    org: row.org,
    orgType: row.org_type ?? row.orgType,
    province: row.province,
    city: row.city,
    county: row.county,
    town: row.town,
    types: row.types || [],
    slots: row.slots,
    startDate: row.start_date ?? row.startDate,
    endDate: row.end_date ?? row.endDate,
    provisions: row.provisions || [],
    brief: row.brief,
    situation: row.situation ?? d.situation ?? '',
    expect: row.expect ?? d.expect ?? '',
    notes: row.notes ?? d.notes ?? '',
    contactName: row.contact_name ?? row.contactName,
    // 远端表只存脱敏号（contact_hint），明文在 demand_contacts，见 getDemandContact
    contactPhone: maskPhone(row.contact_hint ?? row.contact_phone ?? row.contactPhone),
    status: row.status,
    urgent: Boolean(row.urgent),
    publishedAt: row.published_at ?? row.publishedAt,
    views: row.views ?? 0,
    claims: row.claims ?? 0,
    matchTags: row.match_tags ?? row.matchTags ?? [],
    // 真实性核验状态：unverified 未提供佐证 / pending 已提供待核实 / verified 已核实
    verifyStatus: row.verify_status ?? 'unverified',
    publisherId: row.publisher_id ?? null,
    mine: Boolean(row.mine)
  }
}

/** 认领记录统一形状：远端 uuid 和本地演示记录都要能进同一套 UI */
function normalizeClaim(row) {
  if (!row) return null
  return {
    id: String(row.id || `${row.demand_id || row.demandId}-${row.at || row.created_at || ''}`),
    demandId: String(row.demand_id ?? row.demandId ?? ''),
    teamName: row.team_name ?? row.teamName ?? '',
    plan: row.plan ?? '',
    contact: row.contact ?? '',
    status: row.status || 'pending',
    createdAt: row.created_at ?? row.at ?? null
  }
}

function readLocalDemands() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_LOCAL) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
function writeLocalDemands(list) {
  localStorage.setItem(LS_LOCAL, JSON.stringify(list.slice(0, 100)))
}

function localRows() {
  const seed = getData('demands', [])
  const rows = Array.isArray(seed) ? seed : []
  // 本机新发的排最前：刚发布完回到列表，第一眼必须看到自己那条
  return [...readLocalDemands(), ...rows]
}

// ---------- 认领记录（本地演示） ----------
function readClaims() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_CLAIMS) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
function writeClaims(list) {
  localStorage.setItem(LS_CLAIMS, JSON.stringify(list))
}

export default {
  /**
   * 需求列表。
   * 过滤在内存里做：单页数据量在千条以内，远端过滤反而容易踩 PostgREST 的
   * 数组包含语法（cs/ov）和 ilike 转义坑，一次取回再筛选更稳。
   */
  async getDemands({ type = '', province = '', status = '', keyword = '', urgentOnly = false } = {}) {
    const rows = await remoteOrLocal(
      () =>
        supabase
          .from('demands')
          .select('*')
          .order('urgent', { ascending: false })
          .order('published_at', { ascending: false }),
      () => localRows()
    )

    let list = (rows || []).map(normalize).filter(Boolean)

    if (type) list = list.filter((d) => (d.types || []).includes(type))
    if (province) list = list.filter((d) => d.province === province)
    if (status) list = list.filter((d) => d.status === status)
    if (urgentOnly) list = list.filter((d) => d.urgent && d.status === 'open')
    const kw = sanitizeKeyword(keyword).toLowerCase()
    if (kw) {
      list = list.filter((d) =>
        [d.title, d.org, d.county, d.town, d.brief, ...(d.types || []), ...(d.matchTags || [])]
          .join(' ')
          .toLowerCase()
          .includes(kw)
      )
    }
    return list
  },

  /** 单条需求详情（联系方式已脱敏） */
  async getDemand(id) {
    const localFind = () => localRows().map(normalize).find((d) => String(d.id) === String(id)) || null
    if (supabase) {
      try {
        const { data, error } = await supabase.from('demands').select('*').eq('id', id).single()
        if (error) throw error
        return normalize(data)
      } catch (e) {
        console.warn('[demands] 远端读取失败，降级本地数据：', e?.message || e)
        return localFind()
      }
    }
    await new Promise((r) => setTimeout(r, 180))
    return localFind()
  },

  /** 可用于筛选的省份列表（按出现频次排序，常见省份排前面） */
  async getDemandProvinces() {
    const list = await this.getDemands({})
    const count = new Map()
    list.forEach((d) => {
      if (d.province) count.set(d.province, (count.get(d.province) || 0) + 1)
    })
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0])
  },

  /**
   * 认领需求（提交对接申请）。
   * 远端：写 demand_claims（RLS 要求 user_id = auth.uid()），重复认领由 unique 约束拦。
   * 本地：写 localStorage。
   * 返回 { ok, status, needAuth?, message }。
   */
  async claimDemand(demandId, { teamName = '', plan = '', contact = '' } = {}) {
    const payload = {
      demandId: String(demandId),
      teamName: String(teamName).slice(0, 40),
      plan: String(plan).slice(0, 500),
      contact: String(contact).slice(0, 60),
      status: 'pending',
      at: Date.now()
    }

    if (!payload.teamName) {
      return { ok: false, status: 'invalid', message: '请填写你的队伍或团队名称' }
    }

    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) {
        return { ok: false, needAuth: true, status: 'unauthenticated', message: '登录后才能提交对接申请' }
      }
      const { error } = await supabase.from('demand_claims').insert({
        demand_id: demandId,
        user_id: uid,
        team_name: payload.teamName,
        plan: payload.plan,
        contact: payload.contact
      })
      if (!error) return { ok: true, status: 'pending', message: '对接申请已提交' }
      if (error.code === '23505') {
        return { ok: true, status: 'pending', message: '你已经提交过一次申请，对方会联系你' }
      }
      if (error.code === '23503') {
        // 需求只存在于演示种子（远端没有这条），退回本地记录
        const list = readClaims()
        if (!list.some((c) => c.demandId === payload.demandId)) list.push(payload)
        writeClaims(list)
        return { ok: true, status: 'pending', local: true, message: '申请已记录（演示数据）' }
      }
      return { ok: false, status: 'error', message: error.message || '提交失败，请稍后重试' }
    }

    await new Promise((r) => setTimeout(r, 220))
    const list = readClaims()
    if (list.some((c) => c.demandId === payload.demandId)) {
      return { ok: true, status: 'pending', message: '你已经提交过一次申请' }
    }
    list.push(payload)
    writeClaims(list)
    return { ok: true, status: 'pending', message: '对接申请已提交，发布方会通过你留的方式联系' }
  },

  /**
   * 发布方查看某条需求收到的对接申请。
   * 远端 RLS 已允许「需求发布方」读自己需求下的 claims；这里只做查询，不做越权兜底。
   */
  async getDemandClaims(demandId) {
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('demand_claims')
          .select('id,demand_id,user_id,team_name,plan,contact,status,created_at')
          .eq('demand_id', demandId)
          .order('created_at', { ascending: false })
        if (error) throw error
        return (data || []).map(normalizeClaim).filter(Boolean)
      } catch (e) {
        console.warn('[demands] 申请列表读取失败（可能不是发布方）：', e?.message || e)
        return []
      }
    }
    return readClaims()
      .filter((c) => String(c.demandId) === String(demandId))
      .map(normalizeClaim)
      .filter(Boolean)
  },

  /** 发布方接受 / 拒绝一条申请；RLS 要求当前用户是需求发布方 */
  async decideClaim(claimId, status) {
    const next = status === 'accepted' ? 'accepted' : status === 'declined' ? 'declined' : ''
    if (!next) return { ok: false, message: '无效的处理结果' }

    if (supabase) {
      const { data, error } = await supabase
        .from('demand_claims')
        .update({ status: next })
        .eq('id', claimId)
        .select('id,status')
        .maybeSingle()
      if (error) return { ok: false, message: error.message || '操作失败' }
      if (!data) return { ok: false, message: '没有权限处理这条申请，或申请不存在' }
      return { ok: true, status: data.status }
    }

    const list = readClaims()
    const row = list.find((c) => String(c.id || `${c.demandId}-${c.at || ''}`) === String(claimId))
    if (!row) return { ok: false, message: '申请不存在（可能已被删除）' }
    row.status = next
    writeClaims(list)
    return { ok: true, status: next }
  },

  /** 我的认领记录（远端读自己的 claim，本地读 localStorage）；详情页用来回显状态 */
  async getMyClaim(demandId) {
    if (supabase) {
      try {
        const { data: userData } = await supabase.auth.getUser()
        const uid = userData?.user?.id
        if (uid) {
          const { data, error } = await supabase
            .from('demand_claims')
            .select('id,demand_id,team_name,plan,contact,status,created_at')
            .eq('demand_id', demandId)
            .eq('user_id', uid)
            .maybeSingle()
          if (error) throw error
          if (data) return normalizeClaim(data)
        }
      } catch (e) {
        console.warn('[demands] 我的申请读取失败，降级本地记录：', e?.message || e)
      }
    }
    return normalizeClaim(
      readClaims().find((c) => String(c.demandId) === String(demandId)) || null
    )
  },
  /**
   * 认领后取发布方手机号明文。
   * 远端：demand_contacts 的 RLS 只放行「已提交申请的人 / 发布方本人」，
   *       没申请过会返回空数组——这不是错误，页面按"对方会主动联系你"处理。
   * 本地：种子数据里只有脱敏号，原样返回。
   * 返回 { phone, wechat } 或 null。
   */
  async getDemandContact(demandId) {
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('demand_contacts')
          .select('phone, wechat')
          .eq('demand_id', demandId)
          .maybeSingle()
        if (error) throw error
        return data ? { phone: data.phone, wechat: data.wechat || '' } : null
      } catch (e) {
        console.warn('[demands] 联系方式不可读（未申请或被 RLS 拒绝）：', e?.message || e)
        return null
      }
    }
    const row = localRows().map(normalize).find((d) => String(d.id) === String(demandId))
    if (!row) return null
    return { phone: row.contactPhone, wechat: '', masked: String(row.contactPhone || '').includes('*') }
  },

  /** 统计：用于列表页头部的三个数字 */
  // ---------------- 发布需求（村/校/合作社一侧） ----------------

  /**
   * 发布一条需求。
   *
   * 为什么校验写在这里而不是只在表单里：
   * 表单校验是"帮用户改",服务层校验是"保证数据能落地"。远端有 check 约束
   * （标题 4—80 字、名额 1—200、结束不早于开始），本地模式没有数据库兜底，
   * 两边规则必须一致，否则同一份数据在演示模式和线上长得不一样。
   *
   * 真实性（P1）：必须留下 ①联系人姓名 ②可回拨的电话 ③单位佐证（统一社会信用代码
   * 或单位公开电话/官网）。三者齐全才置 verify_status='pending'，列表上显示「待核实」；
   * 审核员核实后才变 verified。电话明文只进 demand_contacts，主表只留脱敏号。
   *
   * 返回 { ok, id?, status?, needAuth?, message, verifyStatus? }
   */
  async createDemand(input = {}) {
    const f = input
    const title = String(f.title || '').trim()
    const org = String(f.org || '').trim()
    const brief = String(f.brief || '').trim()
    const contactName = String(f.contactName || '').trim()
    const phone = String(f.phone || '').replace(/[\s-]/g, '')
    const proofValue = String(f.proofValue || '').trim()
    const types = (f.types || []).filter(Boolean)

    if (title.length < 4) return { ok: false, message: '标题至少 4 个字，写清「做什么」即可' }
    if (title.length > 80) return { ok: false, message: '标题不要超过 80 个字' }
    if (!org) return { ok: false, message: '请填写发布方名称' }
    if (!types.length) return { ok: false, message: '至少选择一类需求' }
    if (!f.province || !f.city) return { ok: false, message: '请选择所在省份与城市' }
    if (!f.startDate || !f.endDate) return { ok: false, message: '请填写起止日期' }
    if (f.endDate < f.startDate) return { ok: false, message: '结束日期不能早于开始日期' }
    const slots = Math.round(Number(f.slots) || 0)
    if (!(slots >= 1 && slots <= 200)) return { ok: false, message: '需要人数请填 1—200 之间' }
    if (brief.length < 10) return { ok: false, message: '简述至少 10 个字，队伍要据此判断能不能接' }
    if (!contactName) return { ok: false, message: '请填写联系人姓名' }
    if (!/^(1[3-9]\d{9}|0\d{2,3}\d{7,8})$/.test(phone)) {
      return { ok: false, message: '请填写有效的手机号或带区号的固定电话' }
    }
    if (proofValue.length < 4) {
      return { ok: false, message: '请填写单位佐证：统一社会信用代码，或单位公开电话 / 官网' }
    }

    const detail = {
      situation: String(f.situation || '').trim(),
      expect: String(f.expect || '').trim(),
      notes: String(f.notes || '').trim(),
      // 佐证原文随需求一起入库，审核员核对时不必再问发布方要一遍
      proof: { type: String(f.proofType || 'credit'), value: proofValue },
      role: String(f.contactRole || '').trim()
    }
    const today = todayISO()
    const hint = maskPhone(phone)

    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) {
        return { ok: false, needAuth: true, message: '登录后才能发布需求（需要可追溯的发布方身份）' }
      }
      const row = {
        title,
        org,
        org_type: f.orgType || 'gov',
        province: String(f.province).slice(0, 20),
        city: String(f.city).slice(0, 30),
        county: String(f.county || '').slice(0, 30),
        town: String(f.town || '').slice(0, 30),
        types,
        slots,
        start_date: f.startDate,
        end_date: f.endDate,
        provisions: (f.provisions || []).filter(Boolean).slice(0, 8),
        brief: brief.slice(0, 300),
        detail,
        contact_name: contactName.slice(0, 20),
        contact_hint: hint,
        status: 'open',
        urgent: Boolean(f.urgent),
        published_at: today,
        match_tags: (f.matchTags || []).filter(Boolean).slice(0, 8),
        publisher_id: uid,
        verify_status: 'pending'
      }
      let { data, error } = await supabase.from('demands').insert(row).select('id').single()
      // 老库还没跑 20261030 迁移时没有 verify_status 列：去掉它再试一次，
      // 不能让"少一个字段"变成"发不出去"。
      if (error && (error.code === '42703' || /verify_status/.test(error.message || ''))) {
        const { verify_status, ...legacy } = row
        void verify_status
        ;({ data, error } = await supabase.from('demands').insert(legacy).select('id').single())
      }
      if (error) {
        if (error.code === '42P01') {
          return { ok: false, message: '需求表尚未初始化，请联系运营执行迁移后再试' }
        }
        return { ok: false, message: error.message || '发布失败，请稍后重试' }
      }
      const id = data?.id
      // 明文联系方式单独一张表；写失败不让整条需求回滚——主表已有脱敏号，
      // 审核员仍可按单位佐证联系，比"什么都没发出去"好。
      const { error: cErr } = await supabase
        .from('demand_contacts')
        .insert({ demand_id: id, phone, wechat: String(f.wechat || '').slice(0, 40) })
      if (cErr) console.warn('[demands] 联系方式写入失败：', cErr.message)
      return { ok: true, id, status: 'pending', verifyStatus: 'pending', message: '需求已发布，等待核实' }
    }

    // 本地演示：落 localStorage，并在列表里排最前
    await new Promise((r) => setTimeout(r, 260))
    const list = readLocalDemands()
    // 双击/断网重试导致的重复提交：同一发布方 5 分钟内同名标题视为一次
    const dup = list.find(
      (d) => d.title === title && d.org === org && Date.now() - Number(d.created_at || 0) < 300000
    )
    if (dup) return { ok: true, id: dup.id, status: 'pending', verifyStatus: 'pending', duplicate: true, message: '这条需求刚刚已经发布过了' }

    const id = `L-${Date.now().toString(36)}`
    list.unshift({
      id,
      title,
      org,
      org_type: f.orgType || 'gov',
      province: f.province,
      city: f.city,
      county: f.county || '',
      town: f.town || '',
      types,
      slots,
      start_date: f.startDate,
      end_date: f.endDate,
      provisions: (f.provisions || []).filter(Boolean).slice(0, 8),
      brief: brief.slice(0, 300),
      detail,
      contact_name: contactName.slice(0, 20),
      contact_hint: hint,
      contact_phone: phone, // 本地演示：详情页认领后可直接回显
      status: 'open',
      urgent: Boolean(f.urgent),
      published_at: today,
      views: 0,
      claims: 0,
      match_tags: (f.matchTags || []).filter(Boolean).slice(0, 8),
      verify_status: 'pending',
      mine: true,
      created_at: Date.now()
    })
    writeLocalDemands(list)
    return { ok: true, id, status: 'pending', verifyStatus: 'pending', local: true, message: '需求已发布（本机演示）' }
  },

  /** 我发布的需求：远端按 publisher_id，本地读本机发布记录 */
  async getMyDemands() {
    if (supabase) {
      try {
        const { data: userData } = await supabase.auth.getUser()
        const uid = userData?.user?.id
        if (!uid) return []
        const { data, error } = await supabase
          .from('demands')
          .select('*')
          .eq('publisher_id', uid)
          .order('published_at', { ascending: false })
        if (error) throw error
        return (data || []).map(normalize).filter(Boolean).map((d) => ({ ...d, mine: true }))
      } catch (e) {
        console.warn('[demands] 我的需求读取失败：', e?.message || e)
        return readLocalDemands().map(normalize).filter(Boolean)
      }
    }
    await new Promise((r) => setTimeout(r, 160))
    return readLocalDemands().map(normalize).filter(Boolean)
  },

  /** 下线自己的需求（本地演示用；远端走 RLS，publisher_id 本人） */
  async closeDemand(id) {
    if (supabase) {
      const { error } = await supabase.from('demands').update({ status: 'closed' }).eq('id', id)
      if (error) return { ok: false, message: error.message }
      return { ok: true }
    }
    const list = readLocalDemands()
    const row = list.find((d) => String(d.id) === String(id))
    if (!row) return { ok: false, message: '未找到这条需求' }
    row.status = 'closed'
    writeLocalDemands(list)
    return { ok: true }
  },

  // ---------------- 审核侧：需求真实性核实 ----------------

  /**
   * 待核实的需求队列（仅审核员可用）。
   * 远端：直读 demands（RLS 对游客也放开读，所以这里不构成越权，只是筛选）；
   * 本地：读本机发布记录。返回带佐证原文（detail.proof）与联系人，供核对。
   */
  async getPendingDemands() {
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('demands')
          .select('*')
          .eq('verify_status', 'pending')
          .order('published_at', { ascending: false })
          .limit(50)
        if (error) throw error
        return (data || []).map((r) => this._decorateVerify(r))
      } catch (e) {
        console.warn('[demands] 待核实队列读取失败：', e?.message || e)
        return readLocalDemands()
          .filter((r) => r.verify_status === 'pending')
          .map((r) => this._decorateVerify(r))
      }
    }
    await new Promise((r) => setTimeout(r, 180))
    return readLocalDemands()
      .filter((r) => r.verify_status === 'pending')
      .map((r) => this._decorateVerify(r))
  },

  /** 把一行原始数据整理成审核台需要的形状（佐证、联系人、地区一句话） */
  _decorateVerify(row) {
    const d = normalize(row)
    const proof = row?.detail?.proof || {}
    return {
      ...d,
      proofType: proof.type || '',
      proofValue: proof.value || '',
      contactName: row?.contact_name || d.contactName || '',
      // 审核要能回拨，所以这里给明文；只在审核台出现，不出现在对外页面
      phone: row?.contact_phone || row?.contact_hint || d.contactPhone || '',
      regionText: [d.province, d.city, d.county, d.town].filter(Boolean).join(' · ')
    }
  },

  /**
   * 核实结论：verified / rejected。
   * 远端走 demand_verify()（函数内自查 moderator/admin 并写审计）；
   * 函数不存在（迁移未跑）时退回直连 update——只在审核员登录态下才会成功。
   */
  async verifyDemand(id, status, note = '') {
    const next = status === 'rejected' ? 'rejected' : 'verified'
    if (supabase) {
      const { data, error } = await supabase.rpc('demand_verify', {
        p_demand_id: id,
        p_status: next,
        p_note: String(note || '').slice(0, 200) || null
      })
      if (!error && data?.ok) return { ok: true, status: next }
      if (error && !/could not find the function|does not exist|schema cache/i.test(error.message || '')) {
        return { ok: false, message: error.message || '操作失败' }
      }
      const { error: upErr } = await supabase.from('demands').update({ verify_status: next }).eq('id', id)
      if (upErr) return { ok: false, message: upErr.message }
      return { ok: true, status: next, degraded: true }
    }
    const list = readLocalDemands()
    const row = list.find((d) => String(d.id) === String(id))
    if (!row) return { ok: false, message: '这条需求不存在（可能已被删除）' }
    row.verify_status = next
    writeLocalDemands(list)
    return { ok: true, status: next }
  },

  // ---------------- 回访：自上次来访新增多少条 ----------------
  /** 记录"已看过"，返回当前值供页面展示 */
  markSeenAt() {
    localStorage.setItem(LS_SEEN, String(Date.now()))
    return Date.now()
  },
  getSeenAt() {
    const v = Number(localStorage.getItem(LS_SEEN) || 0)
    return Number.isFinite(v) ? v : 0
  },
  /** 我的匹配偏好（本地保存，不登录也可用；不采集任何身份信息） */
  getPrefs() {
    try {
      const v = JSON.parse(localStorage.getItem(LS_PREFS) || 'null')
      if (!v || typeof v !== 'object') return null
      return { skills: v.skills || [], province: v.province || '', types: v.types || [] }
    } catch {
      return null
    }
  },

  savePrefs(prefs) {
    const clean = {
      skills: (prefs?.skills || []).filter(Boolean).slice(0, 6),
      province: String(prefs?.province || '').slice(0, 20),
      types: (prefs?.types || []).filter(Boolean).slice(0, 5)
    }
    localStorage.setItem(LS_PREFS, JSON.stringify(clean))
    return clean
  },

  clearPrefs() {
    localStorage.removeItem(LS_PREFS)
  },

  /** 运营端：需求核实待审数（管理员仪表盘用的轻量查询） */
  async getPendingDemandCount() {
    if (!supabase) {
      const all = JSON.parse(localStorage.getItem(LS_DEMANDS) || '[]')
      return all.filter((d) => d.verify_status === 'pending').length
    }
    const { count, error } = await supabase
      .from('demands')
      .select('*', { count: 'exact', head: true })
      .eq('verify_status', 'pending')
      .limit(1)
    if (error) throw error
    return count || 0
  }
}
