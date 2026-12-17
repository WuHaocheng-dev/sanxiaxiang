#!/usr/bin/env bash
# supabase/backup/pg_dump.sh
# 本地手动备份脚本（macOS / Linux / WSL）。Windows 用户见 DEPLOY.md §7.5 的 PowerShell 等价命令。
#
# 用法：
#   export SUPABASE_DB_URL="postgresql://postgres.xxxx:你的密码@aws-0-region.pooler.supabase.com:5432/postgres"
#   bash supabase/backup/pg_dump.sh
#
# 产物：./backup/sanxia_YYYYMMDD.sql

set -euo pipefail

if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "错误：请先 export SUPABASE_DB_URL=..." >&2
  exit 1
fi

mkdir -p backup
OUT="backup/sanxia_$(date +%Y%m%d).sql"

pg_dump "$SUPABASE_DB_URL" \
  --schema=public \
  --no-owner \
  --no-privileges \
  -F p \
  -f "$OUT"

echo "✅ 备份完成：$OUT（$(du -h "$OUT" | cut -f1)）"
echo "建议：每周跑一次；每月把上一个月的文件拷到网盘或 R2。"
