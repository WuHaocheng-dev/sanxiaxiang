# 本机出网：GitHub 被 hosts 劫持时怎么办

> 面向本机开发环境（Windows + Steam++），与线上部署无关。上线站点本身不受影响。

## 症状

- `git push` / `gh` / 浏览器访问 GitHub 全部失败，报 `schannel: server closed abruptly`、
  `SSL connect error`、`Empty reply from server`，而且是**毫秒级失败**（不是超时）。
- `curl -v https://api.github.com` 显示 `CONNECT` 阶段还行，TLS 握手瞬间被掐。
- 但 `https://<站点>.pages.dev`、`baidu.com` 正常。

## 根因

`C:\Windows\System32\drivers\etc\hosts` 第 31–234 行有一段 `# Steam++ Start … # Steam++ End`，
把 27 条 GitHub 相关域名连同 Steam / Google / hCaptcha / Roblox 等一起指向 `127.0.0.1`：

```
127.0.0.1 github.com
127.0.0.1 api.github.com
127.0.0.1 uploads.github.com
127.0.0.1 raw.githubusercontent.com
...
```

Steam++（Watt Toolkit）本来会用本地 443 端口反代这些域名来加速。但 GitHub 这几条大概率是
**旧版加速列表的残留**：Steam++ 已不再代理 `github.com` 的 SNI，于是 TCP 能连上、TLS 立刻被拒，
表现为「网络好的时候也秒失败」。

判断办法：

```bash
tasklist | grep -i steam            # Steam++.Accelerator.exe 在跑
netstat -ano | grep ":443"          # 0.0.0.0:443 被它占着
```

## 修复

### 方案 A：管理员执行清理脚本（推荐，可回滚）

脚本会先备份到 `%USERPROFILE%\hosts.bak-<时间戳>.txt`，然后把 Steam++ 段内的 GitHub 条目
**注释掉**（不删除，保留审计），最后刷新 DNS。已在副本上演练：27 条命中，行数不变，其他条目不受影响。

1. 开始菜单搜「PowerShell」→ 右键**以管理员身份运行**
2. 粘贴执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\fix-hosts-github.ps1"
```

回滚：

```powershell
Copy-Item "$env:USERPROFILE\hosts.bak-<时间戳>.txt" "$env:SystemRoot\System32\drivers\etc\hosts" -Force
ipconfig /flushdns
```

### 方案 B：在 Steam++ 客户端里关掉 hosts 写入

设置 → 网络加速 → 关闭「Hosts 加速」（或取消勾选 GitHub 相关条目）。
好处是它退出时会自己把整段清干净；坏处是不同版本菜单位置不一样。

> 注意：只要 Steam++ 还在写 hosts，清理后它下次启动/退出有可能把旧条目再写回来。
> 如果发现又坏了，重跑一次脚本，并在 Steam++ 里确认 GitHub 没被勾选。

## 临时绕行（无需管理员）

`scripts/ghproxy.mjs`：本地 CONNECT 代理，自带 DoH 解析（223.5.5.5 / 1.12.12.12），
忽略 hosts 直连真实 IP，并按「已知可用 IP」优先排序。

```bash
node scripts/ghproxy.mjs 8899
# 另开一个终端
HTTPS_PROXY=http://127.0.0.1:8899 git push origin main
curl -x http://127.0.0.1:8899 https://api.github.com/
```

实测要点（2026-11-01）：

- `github.com`：`20.27.177.113` / `140.82.112.4` 可用；DoH 默认返回的 `20.205.243.166` 常被 RST。
- `api.github.com`：`20.205.243.168` 小请求可直连。
- `uploads.github.com`（90 MB 级上传）：走 `20.205.243.161`，且必须 `--http1.1 -H "Expect:"`；
  带 100-continue 会在传输中途被 RST，连到美国边缘（140.82.112.6）会在传完后返回 404。

## 与线上无关的部分

线上分发链不依赖本机能否访问 GitHub：

- 用户下载走 `<SITE>/dl/<文件名>` → Cloudflare 边缘回源 GitHub Releases；
- 桌面端更新读 `<SITE>/update/stable/latest.yml`，其中 `url` 已改写为绝对 `<SITE>/dl/...`；
- 网页/APP 的数据访问走 `<SITE>/sb/*` 同源反代，不碰 `*.supabase.co`。

所以本机 hosts 出问题只影响**发布动作**（push、上传安装包、跑发布脚本），不影响线上服务。
