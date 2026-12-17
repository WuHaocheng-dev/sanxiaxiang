/**
 * 字号下限检查：组件与样式层不允许再出现 9/10/10.5px 这类"发虚"的小字。
 * 全站最小正文脚注为 11.5px；更小的字在 1x 屏上会糊，中文尤其明显。
 *
 * 用法：node scripts/check-type-scale.mjs
 * CI 在构建前跑一次，违例直接失败并列出文件:行号。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const MIN_PX = 11.5
const EXT = /\.(vue|css|scss)$/
const RULE = /font-size:\s*([0-9]*\.?[0-9]+)px/g

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return walk(full)
    return EXT.test(entry.name) ? [full] : []
  })
}

const violations = []
for (const file of walk(SRC)) {
  const text = readFileSync(file, 'utf8')
  text.split('\n').forEach((line, i) => {
    for (const match of line.matchAll(RULE)) {
      const px = Number(match[1])
      if (px < MIN_PX) violations.push(`${relative(SRC, file)}:${i + 1}  ${px}px`)
    }
  })
}

if (violations.length) {
  console.error(`✗ 字号低于 ${MIN_PX}px（${violations.length} 处）：`)
  for (const v of violations) console.error('  ' + v)
  process.exit(1)
}
console.log(`✓ 字号下限检查通过（最小 ${MIN_PX}px）`)
