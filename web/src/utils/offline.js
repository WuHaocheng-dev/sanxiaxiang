/**
 * 弱网操作队列（IndexedDB 持久化，重启不丢）
 *
 * API：
 *  enqueue({ type, payload })      入队；payload.idempotencyKey 缺失时自动生成 UUID
 *  flush()                         在线时按序重放并出队（返回 { flushed, pending }）
 *  pendingCount()                  队列长度（异步）
 *  isOffline()                     当前是否离线
 *  onStatusChange(cb)             ★新增：订阅状态变化，UI 显示「离线模式·已排队 N 条」
 *  saveDraft(key,data)/loadDraft(key)/clearDraft(key)  ★新增：表单草稿（刷新不丢）
 *
 * 幂等约定：同一逻辑动作的重复入队（如双击提交）因 idempotencyKey 相同而自动去重；
 * flush 重放时携带 idempotencyKey，域层据此在服务端去重，防重放重复数据。
 * 凭证约定：mock 模式无会话；真实模式每次 flush 的域层 handler 必须先
 * await supabase.auth.getSession() 取新会话，不信任 localStorage 旧凭证。
 *
 * 双轨重放：页面 'online' 事件自动 flush（Firefox/Safari 兜底）；
 * Service Worker 'sync' 事件（Chrome/Edge Background Sync）触发后向客户端发消息再 flush，
 * 单一队列来源，幂等键兜底防重。
 */

const DB_NAME = 'sx-offline-db'
const QUEUE_STORE = 'queue'
const DRAFT_STORE = 'drafts'

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: 'idempotencyKey' })
      }
      if (!db.objectStoreNames.contains(DRAFT_STORE)) {
        db.createObjectStore(DRAFT_STORE, { keyPath: 'key' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx(store, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode)
        const s = t.objectStore(store)
        const out = fn(s)
        t.oncomplete = () => resolve(out?.result !== undefined ? out.result : out)
        t.onerror = () => reject(t.error)
      })
  )
}

const queueAll = () => tx(QUEUE_STORE, 'readonly', (s) => s.getAll())
const putQueue = (item) => tx(QUEUE_STORE, 'readwrite', (s) => s.put(item))
const replaceQueue = (items) =>
  tx(QUEUE_STORE, 'readwrite', (s) => { s.clear(); items.forEach((i) => s.put(i)); return { result: items.length } })

// ---------- 状态订阅 ----------
const statusListeners = new Set()
function emit() {
  queueAll().then((list) => {
    const snapshot = { offline: isOffline(), count: list.length }
    statusListeners.forEach((cb) => { try { cb(snapshot) } catch (e) { console.error(e) } })
  })
}

export function onStatusChange(cb) {
  statusListeners.add(cb)
  return () => statusListeners.delete(cb)
}

export function isOffline() {
  return typeof navigator === 'object' ? !navigator.onLine : false
}

export async function pendingCount() {
  return (await queueAll()).length
}

// ---------- 入队 / 重放 ----------
export async function enqueue({ type, payload }) {
  const source = payload || {}
  const idem =
    source.idempotencyKey ||
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
  // 同 saveDraft：payload 里常带 reactive 数组/对象，入队前必须转纯数据，
  // 否则离线队列也只是"看起来排上了"，一关页就没了。
  const plain = toPlain({ ...source, idempotencyKey: idem })
  if (plain == null) return { queued: false }
  const item = {
    idempotencyKey: idem,
    type,
    payload: plain,
    createdAt: Date.now()
  }
  const existing = await queueAll()
  if (existing.some((i) => i.idempotencyKey === idem)) {
    emit()
    return { deduped: true }
  }
  await putQueue(item)
  emit()
  return { queued: true }
}

export async function flush() {
  if (isOffline()) return { flushed: 0, pending: await pendingCount() }
  const items = await queueAll()
  const remaining = []
  let flushed = 0
  for (const item of items) {
    const handler = window.__offlineHandlers?.[item.type]
    if (!handler) {
      remaining.push(item)
      continue
    }
    try {
      // 真实模式：handler 内部须先 await supabase.auth.getSession()
      await handler(item.payload)
      flushed++
    } catch {
      remaining.push(item)
    }
  }
  await replaceQueue(remaining)
  emit()
  return { flushed, pending: remaining.length }
}

// ---------- 草稿 ----------
/**
 * IndexedDB 只接受"结构化可克隆"的纯数据，而 Vue 的 reactive/ref 是 Proxy，
 * 直接 put 会抛 DataCloneError（控制台报 `#<Object> could not be cloned`）。
 * 这个异常在 Promise 里被吞掉，表现就是「草稿一直存不上，刷新后全丢」——
 * 不报错、不提示，只是功能悄悄不生效，是最难查的一类 bug。
 * 所有写入前统一过一遍 JSON 序列化：草稿与离线队列本来就只装纯数据。
 */
function toPlain(data) {
  try {
    return JSON.parse(JSON.stringify(data))
  } catch {
    return null
  }
}

export async function saveDraft(key, data) {
  const plain = toPlain(data)
  if (plain == null) return
  return tx(DRAFT_STORE, 'readwrite', (s) => s.put({ key, data: plain, updatedAt: Date.now() }))
}
export async function loadDraft(key) {
  return tx(DRAFT_STORE, 'readonly', (s) => s.get(key)).then((r) => r?.data ?? null)
}
export async function clearDraft(key) {
  return tx(DRAFT_STORE, 'readwrite', (s) => s.delete(key))
}

// ---------- 双轨重放：页面事件 + SW sync 消息 ----------
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flush())
  window.addEventListener('offline', () => emit())
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.type === 'SX_OFFLINE_SYNC') flush()
  })
  // 调试钩子（scripts/check-offline.mjs 通过 CDP 页面上下文调用）
  window.__offlineTest = { enqueue, flush, pendingCount, isOffline }
}
