/**
 * prep-dist.mjs —— 构建前先把旧 dist 挪开，而不是"删干净"
 *
 * 背景：Windows 上 dist 里的文件经常被 Defender、资源管理器缩略图预览、
 * 或上一次还在退出的 node 进程抓着，rm -rf 直接 EBUSY。Vite 构建开头就要清空
 * outDir，删不掉就整个构建失败（表现为"改了代码但打不出包"）。
 *
 * 做法：把旧 dist 改名成 ../.dist-stale-<时间戳>，改名不动文件内容，
 * 不会被句柄阻止；构建照常在新目录里进行。旧目录随后尽力删除，
 * 删不掉也无所谓 —— 它在仓库外一层，跑一次 `npm run clean:stale` 即可清空。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(WEB, 'dist')
const ROOT = path.resolve(WEB, '..')

let moved = null
if (fs.existsSync(DIST)) {
  const tag = `.dist-stale-${Date.now()}`
  try {
    fs.renameSync(DIST, path.join(ROOT, tag))
    moved = tag
    console.log(`[prep-dist] 旧 dist 已移到 ${tag}（构建完自动清理）`)
  } catch (e) {
    console.warn(`[prep-dist] 旧 dist 挪不开（${e.code || '占用'}），交给 vite 自己清：`, e.message)
  }
}

// 顺手清掉更早遗留的 stale 目录（删不掉就留着，不影响构建）
if (moved) {
  for (const name of fs.readdirSync(ROOT)) {
    if (!name.startsWith('.dist-stale-') || name === moved) continue
    try {
      fs.rmSync(path.join(ROOT, name), { recursive: true, force: true })
    } catch {
      /* 忽略：下次再说 */
    }
  }
}
