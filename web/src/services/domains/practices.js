/**
 * 领域：实践档案 practices
 * 表名约定（远端模式）：practices
 * 表列（snake_case）：
 *   id, team_name, title, summary, theme, school, service_target,
 *   province_code, city_code, county_code（6位GB/T2260）, province/city/location（文本回退列）,
 *   start_date, end_date, duration_hours, member_count,
 *   outputs(jsonb), pitfalls(jsonb), contact, cover,
 *   status(pending|published|rejected), created_by(=auth.uid()), created_at, updated_at
 *
 * 映射铁律：
 *  - 写入：camelCase payload → toRemoteRow() 逐字段显式映射，禁止整体展开 insert；
 *  - 读取：表行 → fromRow() 归一为 camelCase 视图模型（兼容旧 camelCase 本地 JSON）；
 *  - 页面组件只准通过 api.getPractices / getPractice / getMyPractices / getPendingQueue / createPractice 调用。
 *
 * 查询分支：
 *  - getPractices    公共列表：.eq('status','published')，pending/rejected 不得外露；
 *  - getMyPractices  我的投稿：.eq('created_by', auth.uid())，全部状态；
 *  - getPendingQueue 审核队列：.eq('status','pending')。
 */
import { supabase, getData, remoteOrLocal, sanitizeKeyword } from '../internal.js'
import { todayISO } from '../../utils/date.js'
import api from '../api.js'

const LS_PENDING_KEY = 'practices:pending-submissions'

/** 公开读取的显式列清单（与 PUBLIC_POST_COLUMNS 同模式）：所有 practices 查询统一用它，禁止 select('*')；
 *  不含 contact（同 posts：RLS 只管行不管列，须显式收紧） */
const PRACTICE_COLUMNS =
  'id,title,school,team_name,theme,province_code,city_code,county_code,province,city,location,' +
  'service_target,start_date,end_date,duration_hours,member_count,status,cover,summary,outputs,pitfalls,' +
  'timeline,demand_id,source,team_id,photos,created_at,updated_at'

/** timeline 是后加的列（migrate_20261029_practice_timeline.sql）。库还没跑迁移时整条 select 会 42703 报错，
 *  这里退一步用旧列清单，把「过程」区块降级为「未记录」，而不是让整个详情页白屏。 */
const PRACTICE_COLUMNS_LEGACY =
  'id,title,school,team_name,theme,province_code,city_code,county_code,province,city,location,' +
  'service_target,start_date,end_date,duration_hours,member_count,status,cover,summary,outputs,pitfalls,created_at,updated_at'
let timelineColumnMissing = false

/** 统一出口：先按新列查，缺列则记住并改走旧列（只降级一次，不每次请求都撞一次错） */
async function practiceSelect(build) {
  if (!timelineColumnMissing) {
    const first = await build(PRACTICE_COLUMNS)
    if (!first.error) return first
    const msg = `${first.error.message || ''} ${first.error.details || ''}`
    // 后加的列不止一个（timeline、demand_id），任何一个缺失都要降级，不能只认 timeline
    if (!/timeline|demand_id/i.test(msg)) return first
    timelineColumnMissing = true
  }
  return build(PRACTICE_COLUMNS_LEGACY)
}

const isRegionCode = (v) => /^\d{6}$/.test(String(v || ''))
const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''))
const emptyToNull = (v) => (v === '' || v == null ? null : v)

/** 过程节点的合法类型：立项/对接、实践期间、产出、复盘。未知类型一律归到 day，避免前端拿到无样式节点 */
const TIMELINE_KINDS = ['launch', 'day', 'output', 'review']
const cleanTimeline = (arr) => {
  const list = Array.isArray(arr) ? arr : []
  return list
    .filter((n) => n && String(n.title || '').trim())
    .slice(0, 60)
    .map((n, i) => ({
      id: n.id ?? i + 1,
      date: String(n.date || '').slice(0, 10),
      kind: TIMELINE_KINDS.includes(n.kind) ? n.kind : 'day',
      title: String(n.title).trim().slice(0, 60),
      desc: String(n.desc || '').trim().slice(0, 500),
      outputId: n.outputId ?? null,
      media: (Array.isArray(n.media) ? n.media : []).filter((m) => /^\/[\w./-]+$/.test(String(m))).slice(0, 4)
    }))
    // 按日期升序：过程要顺着读，倒序就变成了"新闻流"，失去了时间轴的意义
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** 前端 camelCase payload → practices 表 snake_case 行；未知键一律丢弃，防 PostgREST 未知列报错 */
function toRemoteRow(p, uid) {
  const teamName = String(p.teamName || '').trim()
  const title = String(p.title || '').trim() || `${teamName}的实践档案`
  const contact = String(p.contact || '').trim().slice(0, 50)
  const dur = parseInt(p.durationHours, 10)
  const mem = parseInt(p.memberCount, 10)
  return {
    status: 'pending',
    created_by: uid,
    title,
    school: String(p.school || '').trim() || '未填写',
    team_name: teamName,
    theme: ['支教', '调研', '助农', '红色寻访', '其他'].includes(p.theme) ? p.theme : '其他',
    // 级联选择传 6 位 GB/T 2260 代码 → *_code 列；文本回退传中文名 → 冗余文本列
    province_code: isRegionCode(p.province) ? String(p.province) : null,
    city_code: isRegionCode(p.city) ? String(p.city) : null,
    county_code: isRegionCode(p.location) ? String(p.location) : null,
    province: isRegionCode(p.province) ? null : emptyToNull(p.province),
    city: isRegionCode(p.city) ? null : emptyToNull(p.city),
    location: isRegionCode(p.location) ? null : emptyToNull(p.location),
    service_target: emptyToNull(String(p.serviceTarget || '').trim()),
    start_date: emptyToNull(p.startDate),
    end_date: emptyToNull(p.endDate),
    duration_hours: Number.isFinite(dur) && dur >= 0 ? dur : null,
    member_count: Number.isFinite(mem) && mem > 0 ? mem : null,
    summary: emptyToNull(String(p.summary || '').trim()),
    contact: contact || null,
    outputs: (Array.isArray(p.outputs) ? p.outputs : [])
      .filter((o) => o && String(o.title || '').trim())
      .slice(0, 20),
    pitfalls: (Array.isArray(p.pitfalls) ? p.pitfalls : [])
      .filter((x) => x && String(x.content || '').trim())
      .slice(0, 20),
    // 过程时间线（jsonb）：字段与 outputs/pitfalls 同构，未填时为空数组，前端据此降级
    timeline: cleanTimeline(p.timeline),
    // 来自需求对接立项时带上来源 id；自发实践为 null
    demand_id: emptyToNull(p.demandId ?? p.demand_id)
  }
}

/** snake_case 表行 → camelCase 视图模型；兼容旧 camelCase 本地 JSON */
function fromRow(row) {
  if (!row) return null
  return {
    ...row,
    id: row.id,
    teamName: row.team_name ?? row.teamName ?? '',
    title: row.title ?? '',
    summary: row.summary ?? '',
    theme: row.theme ?? '',
    school: row.school ?? '',
    serviceTarget: row.service_target ?? row.serviceTarget ?? '',
    // 展示/筛选沿用 province/city/location 键：优先代码列（反查名称），文本回退列原样展示
    province: row.province_code ?? row.province ?? '',
    city: row.city_code ?? row.city ?? '',
    location: row.county_code ?? row.location ?? '',
    startDate: row.start_date ?? row.startDate ?? '',
    endDate: row.end_date ?? row.endDate ?? '',
    durationHours: row.duration_hours ?? row.durationHours ?? '',
    memberCount: row.member_count ?? row.memberCount ?? '',
    outputs: Array.isArray(row.outputs) ? row.outputs : [],
    pitfalls: Array.isArray(row.pitfalls) ? row.pitfalls : [],
    // 远端 jsonb 可能以字符串返回（部分驱动），本地 JSON 直接是数组，两种都要能吃
    timeline: cleanTimeline(
      typeof row.timeline === 'string'
        ? (() => { try { return JSON.parse(row.timeline) } catch { return [] } })()
        : row.timeline
    ),
    demandId: row.demand_id ?? row.demandId ?? null,
    contact: row.contact ?? '',
    cover: row.cover ?? '',
    status: row.status ?? 'pending',
    // 来源标注：self=本队自填；intake=通过小队录入链接提交；demo=演示数据（不能当成真实案例）
    source: row.source ?? 'self',
    // 小队经录入链接上传的现场照片（jsonb 数组），公开档案里作为可信度依据展示
    photos: Array.isArray(row.photos) ? row.photos : [],
    // 演示数据前台必须看得见「示例」角标——把一支队的经验当全国样本展示，是准确性问题
    sample: row.source === 'demo' || row.sample === true,
    teamId: row.team_id ?? null,
    author: row.created_by ?? row.author ?? ''
  }
}

/** 省级归一：中文名 ↔ 6 位省级码前缀。
 *  本地模式下筛选条件可能来自 URL（?province=甘肃），而档案行可能存 6 位代码（620000），
 *  反之亦然——不做归一就会出现「明明有档案，筛完却是空列表」。 */
let provinceAlias = null
const shortProvince = (n) =>
  String(n || '').replace(/(壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市)$/, '')
function provinceIndex() {
  if (provinceAlias) return provinceAlias
  const raw = getData('regions', null)
  const rows = Array.isArray(raw) ? raw : raw?.regions
  const byName = new Map()
  if (Array.isArray(rows)) {
    rows.forEach((r) => {
      if (!r || (r.level && r.level !== 'province')) return
      const code = String(r.code || '')
      if (!isRegionCode(code) || !r.name) return
      byName.set(String(r.name), code.slice(0, 2))
      byName.set(shortProvince(r.name), code.slice(0, 2)) // 「甘肃」↔「甘肃省」、「内蒙古」↔「内蒙古自治区」
    })
  }
  provinceAlias = { byName }
  return provinceAlias
}
function normProvince(v) {
  const s = String(v ?? '').trim()
  if (!s) return ''
  if (isRegionCode(s)) return s.slice(0, 2)
  const { byName } = provinceIndex()
  return byName.get(s) || byName.get(shortProvince(s)) || s
}

/** 本地模式筛选（容错：数据缺失/为空返回 []）。
 *  公共列表只展示 published；pending/rejected 不进公共列表。
 *  合并源：种子数据 src/data/practices.json + 本地暂存区（practices:pending-submissions）
 *  中管理员已审核通过（status==='published'）的运行时档案，按 id 去重后按时间倒序。 */
function filterLocal({ theme, province, keyword } = {}) {
  const seed = Array.isArray(getData('practices', [])) ? getData('practices', []) : []
  // 运行时暂存区保留原始形态（可能是 camelCase 本地写入，也可能是 snake_case 远端快照），
  // 统一交给 fromRow 归一，避免重复映射
  const localPublished = readLocalRaw().filter((r) => r.status === 'published')

  const target = province ? normProvince(province) : ''
  const kw = keyword ? String(keyword).trim().toLowerCase() : ''
  const seen = new Set()
  const rows = []

  // 运行时档案优先：同一 id 以本地最新状态为准（种子可能滞后）
  for (const r of [...localPublished, ...seed]) {
    const id = String(r?.id ?? '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    if (r.status === 'pending' || r.status === 'rejected') continue
    if (theme && r.theme !== theme) continue
    if (target && normProvince(r.province_code ?? r.province ?? r.provinceCode) !== target) continue
    if (kw) {
      const hay = [r.title, r.summary, r.team_name, r.teamName, r.school, r.service_target, r.serviceTarget]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!hay.includes(kw)) continue
    }
    rows.push(fromRow(r))
  }

  // 按时间倒序（新审核通过的运行时档案排前）
  return rows.sort((a, b) =>
    String(b.created_at || b.date || '').localeCompare(String(a.created_at || a.date || ''))
  )
}

/** 本地模式：读取 localStorage 原始暂存记录（未归一，供筛选时同时拿到 code/文本列） */
function readLocalRaw() {
  try {
    const list = JSON.parse(localStorage.getItem(LS_PENDING_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** 本地模式：读取 localStorage 暂存的本人投稿（已归一为 camelCase，我的投稿/审核队列的本地实现） */
function readLocalPending() {
  return readLocalRaw().map(fromRow)
}

/**
 * 新建档案（提交后进入审核队列）。
 * 远端：insert 显式映射行 + created_by=auth.uid()；本地：写 localStorage 暂存（不碰 src/data）。
 */
async function createPractice(payload = {}) {
  // 敏感词检查：复用论坛同一套 api.containsSensitive，命中拒绝提交
  const hit = api.containsSensitive(
    [payload.title, payload.summary, ...(Array.isArray(payload.pitfalls) ? payload.pitfalls.map((x) => x?.content) : [])]
      .filter(Boolean).join(' ')
  )
  if (hit) throw new Error(`内容包含敏感词「${hit}」，请修改后再提交`)

  if (supabase) {
    // created_by 为 not null 外键，必须登录；且 camelCase 键名与表结构完全错位，
    // 直接展开 payload 会导致 PostgREST「未知列」报错——须经 toRemoteRow 显式映射
    const { data: userData } = await supabase.auth.getUser()
    const uid = userData?.user?.id
    if (!uid) throw new Error('请先登录再提交档案（账号由管理员开通）')
    const row = toRemoteRow(payload, uid)
    // 离线队列重放幂等（同 forum.createForumPost）：合法 uuid 才带上，23505 冲突视为已入库
    if (isUuid(payload.idempotencyKey)) row.idempotency_key = payload.idempotencyKey
    const { data, error } = await supabase.from('practices').insert(row).select().single()
    if (error) {
      if (error.code === '23505' && row.idempotency_key) return fromRow(row)
      throw error
    }
    return fromRow(data)
  }
  await new Promise((r) => setTimeout(r, 200))
  const record = {
    id: Date.now(),
    status: 'pending',
    author: payload.author || '我（学生用户）',
    date: todayISO(),
    cover: '',
    ...payload
  }
  try {
    const list = JSON.parse(localStorage.getItem(LS_PENDING_KEY) || '[]')
    list.push(record)
    localStorage.setItem(LS_PENDING_KEY, JSON.stringify(list))
  } catch (e) {
    console.warn('practices.create: localStorage 暂存失败', e)
  }
  return fromRow(record)
}

export default {
  /**
   * 公共列表：远端 .eq('status','published')，pending/rejected 不得外露。
   * 主题精确匹配；省份按 province_code 前 2 位（省级码）前缀匹配；关键词搜 title/summary/school/team_name（列均已存在）。
   */
  getPractices({ theme, province, keyword } = {}) {
    return remoteOrLocal(
      async () => {
        const { data, error } = await practiceSelect((cols) => {
          let q = supabase
            .from('practices')
            .select(cols)
            .eq('status', 'published')
            .order('id', { ascending: false })
          if (theme) q = q.eq('theme', theme)
          if (province) {
            // 统一归一成 2 位省级码再按前缀查：表单写入的行只有 province_code（province 文本列是 null），
            // 直接用中文名或 2 位码 .eq('province') 会恒为空。
            const code = normProvince(province)
            q = /^\d{2}$/.test(code)
              ? q.like('province_code', `${code}%`)
              : q.eq('province', String(province))
          }
          if (keyword) {
            const kw = sanitizeKeyword(keyword)
            if (kw) {
              q = q.or(
                `title.ilike.%${kw}%,summary.ilike.%${kw}%,school.ilike.%${kw}%,team_name.ilike.%${kw}%`
              )
            }
          }
          return q
        })
        if (error) throw error
        return (data || []).map(fromRow)
      },
      () => filterLocal({ theme, province, keyword })
    )
  },

  /** 单条档案详情（按 id）；不存在返回 null。
   *  本地模式必须同时查种子 + 运行时暂存区——否则「列表里能看到、点进去 404」，
   *  这是审批通过档案在详情页消失的根因。 */
  getPractice(id) {
    return remoteOrLocal(
      async () => {
        const { data, error } = await practiceSelect((cols) =>
          supabase.from('practices').select(cols).eq('id', id).single()
        )
        if (error) return null
        return fromRow(data)
      },
      () => {
        const key = String(id)
        const local = readLocalRaw().find((p) => String(p.id) === key)
        if (local) return fromRow(local)
        const seed = Array.isArray(getData('practices', [])) ? getData('practices', []) : []
        return fromRow(seed.find((p) => String(p.id) === key) || null)
      }
    )
  },

  /** 我的投稿：远端 .eq('created_by', auth.uid())，全部状态（pending/published/rejected）；本地读 localStorage 暂存 */
  getMyPractices() {
    return remoteOrLocal(
      async () => {
        const { data: userData } = await supabase.auth.getUser()
        const uid = userData?.user?.id
        if (!uid) return []
        const { data, error } = await practiceSelect((cols) =>
          supabase.from('practices').select(cols).eq('created_by', uid).order('id', { ascending: false })
        )
        if (error) throw error
        return (data || []).map(fromRow)
      },
      () => readLocalPending()
    )
  },

  /** 审核队列：远端 .eq('status','pending')；本地读 localStorage 暂存 */
  /** 行政区划数据（省-市-县三级数组）；文件缺失返回 null，页面据此回退为文本输入 */
  // getRegions 已移到 domains/regions.js 统一实现（那里多了 order('code') 和更全的本地兜底）。
  // 这里原先也有一份，api.js 用 Object.assign 合并时按文件名顺序后写覆盖，
  // regions.js 一直顶掉这份——留着只会让后来人误以为改这里生效。
  createPractice
}

// 弱网队列重放路由：联网后把离线时排队的新建档案补提交
if (typeof window !== 'undefined') {
  window.__offlineHandlers = window.__offlineHandlers || {}
  window.__offlineHandlers['practices.create'] = createPractice
}
