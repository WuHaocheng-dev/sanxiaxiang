/**
 * 更新检查（Web / 安卓 / 桌面共用同一份清单协议）
 * ---------------------------------------------------------------
 * 清单地址：<UPDATE_BASE_URL>/<channel>/latest.json
 * 结构见 desktop/scripts/publish.js 生成的 latest.json
 */
import { Capacitor } from '@capacitor/core'
import { registerPlugin } from '@capacitor/core'

/* 版本信息由 vite.config.js 在构建时注入，避免运行时再去读包信息 */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0'
export const APP_VERSION_CODE = typeof __APP_VERSION_CODE__ !== 'undefined' ? Number(__APP_VERSION_CODE__) : 0

/* 更新源候选：用户手动指定 → 构建期注入 → 内置兜底，逐个探活，第一个能用的生效 */
const FALLBACK_BASE = ''
const LS_BASE = 'sx:update-base'
const CHANNEL = import.meta.env.VITE_UPDATE_CHANNEL || 'stable'

function normalizeBase(u) {
  return String(u || '').trim().replace(/\/+$/, '')
}

function readStoredBase() {
  try { return normalizeBase(localStorage.getItem(LS_BASE)) } catch { return '' }
}

/** 候选源列表（去重，保持优先级） */
export function candidateBases() {
  const list = [readStoredBase(), import.meta.env.VITE_UPDATE_BASE_URL, FALLBACK_BASE]
    .map(normalizeBase)
    .filter(Boolean)
  return [...new Set(list)]
}

/** 记住可用源，下次启动直接用它，少一次探活 */
export function rememberBase(url) {
  const b = normalizeBase(url)
  if (!b) return
  try { localStorage.setItem(LS_BASE, b) } catch { /* 隐私模式下写不了，忽略 */ }
}

/* 兼容旧引用：当前生效的源（未探活时取候选首位） */
export const UPDATE_BASE_URL = candidateBases()[0] || ''

export const isDesktopApp = typeof window !== 'undefined' && Boolean(window.sxDesktop)
export const isAndroidApp = (() => {
  try { return Capacitor.getPlatform() === 'android' } catch { return false }
})()

/** 原生更新插件（只在安卓包内存在） */
let nativeUpdater = null
function getNativeUpdater() {
  if (!isAndroidApp) return null
  if (!nativeUpdater) {
    try { nativeUpdater = registerPlugin('AppUpdater') } catch { nativeUpdater = null }
  }
  return nativeUpdater
}

export function manifestUrl(base = UPDATE_BASE_URL) {
  const b = normalizeBase(base) || candidateBases()[0]
  if (!b) return ''
  return `${b}/${CHANNEL}/latest.json`
}

function compareVersion(a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x - y
  }
  return 0
}

/** 带超时的单个源拉取；返回 manifest 或抛错 */
async function fetchManifest(base, timeoutMs = 5000) {
  const url = `${manifestUrl(base)}?t=${Date.now()}`
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  try {
    // 加时间戳绕过 CDN 缓存，版本更新要立即可见
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: ctrl?.signal
    })
    if (!res.ok) throw new Error(`http-${res.status}`)
    return await res.json()
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * 查询是否有新版本。
 * 依次尝试候选源，任意一个可用即返回；全部失败才报错。
 * 网络失败时返回 { ok:false }，界面据此显示"检查失败，可重试"，而不是谎报已是最新。
 */
export async function checkForUpdate() {
  const bases = candidateBases()
  if (!bases.length) return { ok: false, reason: 'unconfigured' }

  let lastErr = null
  for (const base of bases) {
    try {
      const m = await fetchManifest(base)
      rememberBase(base)

      const platKey = isAndroidApp ? 'android' : 'windows'
      const asset = m.platforms?.[platKey]
      const newer = isAndroidApp && m.versionCode
        ? Number(m.versionCode) > APP_VERSION_CODE
        : compareVersion(m.version, APP_VERSION) > 0

      return {
        ok: true,
        available: newer && Boolean(asset),
        manifest: m,
        asset,
        base,
        current: APP_VERSION,
        notes: Array.isArray(m.notes) ? m.notes : []
      }
    } catch (err) {
      lastErr = err
    }
  }
  return { ok: false, reason: 'network', message: lastErr?.message }
}

/* ---------------- 安卓：下载 + 调起安装 ---------------- */

export async function androidDownload(url, fileName, onProgress) {
  const p = getNativeUpdater()
  if (!p) return { ok: false, reason: 'no-native' }

  let listener = null
  try {
    if (onProgress) {
      listener = await p.addListener('progress', (e) => onProgress(e))
    }
    const r = await p.download({ url, fileName })
    return { ok: true, path: r.path }
  } catch (err) {
    return { ok: false, message: String(err?.message || err) }
  } finally {
    try { listener?.remove() } catch { /* 忽略 */ }
  }
}

export async function androidCanInstall() {
  const p = getNativeUpdater()
  if (!p) return true
  try {
    const r = await p.canInstall()
    return Boolean(r.allowed)
  } catch {
    return true
  }
}

export async function androidOpenInstallSettings() {
  const p = getNativeUpdater()
  try { await p?.openInstallSettings() } catch { /* 忽略 */ }
}

export async function androidInstall(path) {
  const p = getNativeUpdater()
  if (!p) return { ok: false }
  try {
    await p.install({ path })
    return { ok: true }
  } catch (err) {
    return { ok: false, message: String(err?.message || err) }
  }
}

export function androidApkUrl(fileName, base = '') {
  const b = normalizeBase(base) || candidateBases()[0]
  if (!b || !fileName) return ''
  return `${b}/${CHANNEL}/${encodeURIComponent(fileName)}`
}

export function formatBytes(n) {
  if (!n) return '—'
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
