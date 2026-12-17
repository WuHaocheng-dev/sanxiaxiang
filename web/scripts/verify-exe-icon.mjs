#!/usr/bin/env node
/**
 * verify-exe-icon.mjs —— 从成品 exe 里把图标抠出来，确认它真的是新标
 *
 * 为什么需要它：安装包图标没有任何运行时反馈。改完 build 配置、打完包，
 * 你看到的仍然是"命令成功了"，而 Windows 上显示的可能还是旧的缓存图标或空白。
 * 唯一可靠的办法是回到二进制里看：读 PE 的 .rsrc，取 RT_ICON 的像素。
 *
 * 用法：
 *   node scripts/verify-exe-icon.mjs ../deliverables/三下乡交流平台-Setup-1.2.0.exe [out.png]
 *
 * 输出：各尺寸清单 + 最大尺寸的 PNG（供肉眼比对）
 */
import fs from 'node:fs'
import sharp from 'sharp'

function parsePE(buf) {
  const peOff = buf.readUInt32LE(0x3c)
  if (buf.toString('ascii', peOff, peOff + 4) !== 'PE\0\0') throw new Error('不是 PE 文件')
  const coff = peOff + 4
  const numSections = buf.readUInt16LE(coff + 2)
  const optSize = buf.readUInt16LE(coff + 16)
  const opt = coff + 20
  const magic = buf.readUInt16LE(opt)
  const ddOff = opt + (magic === 0x20b ? 112 : 96)
  const rsrcRva = buf.readUInt32LE(ddOff + 2 * 8)
  const rsrcSize = buf.readUInt32LE(ddOff + 2 * 8 + 4)
  const secOff = opt + optSize
  const sections = []
  for (let i = 0; i < numSections; i++) {
    const o = secOff + i * 40
    sections.push({
      name: buf.toString('ascii', o, o + 8).replace(/\0+$/, ''),
      vaddr: buf.readUInt32LE(o + 12),
      vsize: buf.readUInt32LE(o + 8),
      rawPtr: buf.readUInt32LE(o + 20)
    })
  }
  const sec = sections.find((s) => rsrcRva >= s.vaddr && rsrcRva < s.vaddr + Math.max(s.vsize, 1))
  if (!sec) throw new Error('找不到资源节')
  const base = sec.rawPtr + (rsrcRva - sec.vaddr)
  return { buf, base, rsrcSize, sec, sections }
}

function entries(buf, base, off) {
  const n = buf.readUInt16LE(base + off + 12) + buf.readUInt16LE(base + off + 14)
  const out = []
  for (let i = 0; i < n; i++) {
    const e = base + off + 16 + i * 8
    const name = buf.readUInt32LE(e)
    const data = buf.readUInt32LE(e + 4)
    out.push({ id: name & 0x80000000 ? null : name, dir: !!(data & 0x80000000), off: data & 0x7fffffff })
  }
  return out
}

const file = process.argv[2]
const { buf, base, sections } = parsePE(fs.readFileSync(file))
// 资源数据条目里存的是 RVA，必须按节表换算成文件偏移（直接加 base 是错的）
const toFileOff = (rva) => {
  for (const s of sections) {
    if (rva >= s.vaddr && rva < s.vaddr + Math.max(s.vsize, 1)) return s.rawPtr + (rva - s.vaddr)
  }
  return rva
}
const icons = []
for (const type of entries(buf, base, 0)) {
  if (type.id !== 3) continue // RT_ICON
  for (const name of entries(buf, base, type.off)) {
    for (const lang of entries(buf, base, name.off)) {
      const de = base + lang.off
      const rva = buf.readUInt32LE(de)
      const size = buf.readUInt32LE(de + 4)
      const dataRvaOff = toFileOff(rva)
      const img = buf.subarray(dataRvaOff, dataRvaOff + size)
      if (!size) continue
      const w = img.readInt32LE(4)
      const h = img.readInt32LE(8) / 2
      icons.push({ w, h, img })
    }
  }
}
icons.sort((a, b) => b.w - a.w)
console.log('  尺寸：', icons.map((i) => `${i.w}×${i.h}`).join('  '))
const big = icons[0]
// 取右上角一块：金币光点在那里；再看中心是否红
const px = big.img.subarray(40) // 跳过 BITMAPINFOHEADER
const raw = Buffer.alloc(big.w * big.h * 4)
for (let y = 0; y < big.h; y++) {
  const s = (big.h - 1 - y) * big.w * 4
  for (let x = 0; x < big.w; x++) {
    const si = s + x * 4
    const di = y * big.w * 4 + x * 4
    raw[di] = px[si + 2]
    raw[di + 1] = px[si + 1]
    raw[di + 2] = px[si]
    raw[di + 3] = px[si + 3]
  }
}
await sharp(raw, { raw: { width: big.w, height: big.h, channels: 4 } })
  .resize(256, 256)
  .png()
  .toFile(process.argv[3] || 'zz-exe-icon.png')
console.log('saved', process.argv[3] || 'zz-exe-icon.png')
