/**
 * 实践档案“被参考”轻量服务
 *
 * 不新建表：服务端把事件写进 app_events（event='practice_ref'），
 * 由同一 sid + 档案去重；档案页据此显示“已被 N 人参考”。
 * 这是内容复用闭环的第一个信号，不涉及个人身份，匿名 sid 只存浏览器本地。
 */
import { isRemoteMode } from '../internal.js'
import { getSid } from '../../utils/track.js'

async function readJson(res) {
  try { return await res.json() } catch { return null }
}

export default {
  /** 返回当前档案被参考的人次；接口不可用/未配置时返回 0，不阻断详情页 */
  async getPracticeRefCount(id) {
    if (!isRemoteMode || !id) return 0
    try {
      const res = await fetch(`/api/practice-ref?id=${encodeURIComponent(String(id))}`, {
        headers: { accept: 'application/json' }
      })
      const data = await readJson(res)
      return Number.isFinite(Number(data?.count)) ? Number(data.count) : 0
    } catch {
      return 0
    }
  },

  /** 标记“参考了这份”；同一浏览器重复点击由服务端去重 */
  async markPracticeReferenced(id) {
    if (!isRemoteMode || !id) return { ok: false, count: 0 }
    try {
      const sid = getSid()
      if (!sid) return { ok: false, count: 0 }
      const res = await fetch('/api/practice-ref', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ id: String(id), sid })
      })
      const data = await readJson(res)
      return {
        ok: Boolean(data?.ok),
        already: Boolean(data?.already),
        count: Number.isFinite(Number(data?.count)) ? Number(data.count) : 0
      }
    } catch {
      return { ok: false, count: 0 }
    }
  }
}
