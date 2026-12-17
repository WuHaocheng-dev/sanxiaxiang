/**
 * 首屏 JS 预算：只统计 index.html 真正会加载的模块。
 * 目的不是追求极限小，而是防止又一次悄悄把大依赖塞回首屏。
 *
 * 当前基线（2026-12-08，gzip）：约 178 KB / 5 个模块
 * 预算：首屏合计 200 KB，单模块 80 KB。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const candidates = [path.join(root, 'web', 'dist'), path.join(root, 'dist')];
const dist = candidates.find(p => fs.existsSync(path.join(p, 'index.html')));
if (!dist) {
  console.error('找不到 dist/index.html，请先跑 npm run build');
  process.exit(1);
}

const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const refs = [...new Set([...html.matchAll(/\/assets\/[^"']+\.js/g)].map(m => m[0]))];
if (!refs.length) {
  console.error('index.html 里没有找到 /assets/*.js');
  process.exit(1);
}

const TOTAL_BUDGET = 200 * 1024;
const CHUNK_BUDGET = 80 * 1024;
let total = 0;
let failed = false;

for (const ref of refs) {
  const file = path.join(dist, ref.replace(/^\//, ''));
  const bytes = fs.statSync(file).size;
  const gzip = zlib.gzipSync(fs.readFileSync(file)).length;
  total += gzip;
  const kb = (gzip / 1024).toFixed(1);
  const flag = gzip > CHUNK_BUDGET ? ' ← 超过单模块预算' : '';
  console.log(`${ref}  ${kb} KB${flag}`);
  if (gzip > CHUNK_BUDGET) failed = true;
}

const totalKb = (total / 1024).toFixed(1);
console.log(`首屏 JS 合计 ${totalKb} KB（预算 ${TOTAL_BUDGET / 1024} KB，单模块 ${CHUNK_BUDGET / 1024} KB）`);
if (total > TOTAL_BUDGET) {
  console.error('首屏 JS 超出预算，请检查新增大依赖或把页面改为按需加载。');
  failed = true;
}
process.exit(failed ? 1 : 0);
