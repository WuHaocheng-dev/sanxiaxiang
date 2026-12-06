# 自动化执行记录：数据库备份

- 2026-11-01 21:00 (UTC+8)：`node scripts/backup-db.mjs` 执行成功（exit 0）。
- 备份目录：`backups/db-2026-11-01-130059`（0.1 MB，35 张表，全部导出为 JSON）。
- 总行数 146 行；数据较多的表：regions 40、gallery 18、profiles 15、_auth_users 15、events 8、articles 7。
- 无失败表，无需 SUPABASE_ACCESS_TOKEN 提示。
- 2026-11-08 21:00 (UTC+8)：执行成功（exit 0）。备份目录 `backups/db-2026-11-08-130101`（0.1 MB，42 张表）。总行数 152 行；主要表：regions 40、gallery 18、notifications 17、events 8、resources 9、articles 7、audit_logs 7。无失败表，无需 token 提示。backups/ 下现存 4 份 db-* 备份。
- 2026-11-15 21:00 (UTC+8)：执行成功（exit 0）。备份目录 `backups/db-2026-11-15-130059`（0.1 MB，42 张表）。总行数 160 行；主要表：regions 40、gallery 18、notifications 17、articles 7、audit_logs 7、resources 9、profiles 5、_auth_users 5。无失败表，无需 token 提示。backups/ 下现存 5 份 db-* 备份，未触发 8 份上限清理。
- 2026-11-22 21:28 (UTC+8)：执行成功（exit 0）。备份目录 `backups/db-2026-11-22-132830`（0.1 MB，42 张表）。总行数 150 行；主要表：regions 40、gallery 18、notifications 17、subject_dist 12、resources 9、events 8、articles 7、audit_logs 7、profiles 5、_auth_users 5。无失败表，无需 token 提示。backups/ 下现存 6 份 db-* 备份，未触发 8 份上限清理。
- 2026-11-22 21:30 (UTC+8)：本次自动化在 2 分钟内重复触发（21:28 已跑过一次），按要求再次执行，成功（exit 0）。备份目录 `backups/db-2026-11-22-133026`（0.1 MB，42 张表，总行数 150，无失败表）。backups/ 下现存 7 份 db-* 备份。**注意：若今后看到两条 11-22 记录，属同一天重复触发，不是异常。**
