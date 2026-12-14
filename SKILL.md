---
name: lifa
description: 运行、调试与维护历法台 Lifa 本地观象台时使用；覆盖启动、8790 端口、数据源、节气规则、星空星盘前端、生产活动与手记、SQLite 数据定位。
---

# 历法台 Lifa

## 何时使用

- 需要在本机启动、重启或停止历法台（默认 `http://127.0.0.1:8790/`）。
- 页面打不开、数据源显示“待/断”、代理或 Telegram 采集异常。
- 需要查看节气为何触发、补录生产活动或手记、定位数据库与配置。
- 需要重新生成或检查 Windows 自包含分发包。

## 关键事实

| 项 | 值 |
|---|---|
| 监听地址 | `http://127.0.0.1:8790/`（默认仅回环） |
| 健康检查 | `GET /api/health`，返回 `product=lifa`、`version`、`ok` |
| 源码入口 | `src/server/index.mjs` |
| 运行时 | Node.js ≥ 22.5（内置 `node:sqlite`）；分发包自带 Node 24 |
| 数据库 | `src/data/lifa.db`（SQLite，WAL） |
| 配置 | `src/config.json`；路径支持 `%USERPROFILE%` |
| 采集间隔 | 启动时、点“再观”时、每 30 分钟 |
| 页面轮询 | 每 30 秒拉 `/api/state` |
| 数据源 | OpenRouter、官方状态页、Telegram 公开页、FRED、本地比价雷达/中转哨塔/纸飞机库 |
| 图标 | Lucide `calendar-days`（ISC）+ Fluent UI `grid`（MIT）组合改色，见 `THIRD_PARTY_NOTICES.md` |

## 常用命令与等效文件索引

| 用途 | 命令 | 等效文件 |
|---|---|---|
| 启动（源码） | `.\Start.cmd` | `start.ps1` → `launch.ps1` → `src\run.cmd` → `src\server\index.mjs` |
| 启动（分发包） | 解压后双击 `start.cmd` | `runtime\node.exe` + `app\server\index.mjs` |
| 健康检查 | `Invoke-RestMethod http://127.0.0.1:8790/api/health` | `server/index.mjs` |
| 触发采集 | `Invoke-RestMethod -Method Post http://127.0.0.1:8790/api/refresh` | `server/index.mjs` → `collectAll` |
| 查看页面状态 | `Invoke-RestMethod http://127.0.0.1:8790/api/state` | `server/db.mjs` 查询 |
| 查看模型价目 | `Invoke-RestMethod http://127.0.0.1:8790/api/models` | `latestOpenRouterModels` |
| 查看节气规则 | 阅读 README「节气怎么触发」 | `server/collect.mjs` |
| 停止源码服务 | 关闭运行 `node` 的控制台窗口，或停对应 node 进程 | — |

## 排障顺序

1. **端口被占：** `GET /api/health` 返回 `product=lifa` 说明已有实例，直接打开页面即可；不要重复起进程。
2. **数据源显示“待/断”：** 核对 `src/config.json` 的 `paths`（可用 `%USERPROFILE%`）；缺少本地库时这是预期状态，不补造读数。
3. **Telegram / 官方状态页失败：** 检查配置代理 `http://127.0.0.1:7897` 是否可用；`server/net.mjs` 会回退直连或 `curl`。
4. **页面空白或旧数据：** 看控制台日志；确认 `src/data/lifa.db` 可写，然后点“再观”或重启服务。
5. **地块没有业务读数：** 津梁公开端点返回“请先登录”；这是当前接入边界。可在页面“手记”里补录，或接津梁后台。

## 目录说明

- `src/server/index.mjs` — HTTP 服务、API、静态文件与采集调度。
- `src/server/collect.mjs` — 各主体采集、来源摘要与节气派生规则。
- `src/server/db.mjs` — SQLite 表结构、写入与状态查询。
- `src/server/net.mjs` — 直连 / 代理 / `curl` 回退与时间工具。
- `src/web/` — 星空星盘前端（原生 ES Module，无构建）。
- `src/data/holidays.json` — 官方节假日数据；`src/data/lifa.db` 运行时生成。
- `src/config.json` — 端口、代理、数据源路径、阈值、官方链接、FRED 序列。
- `src/assets/` — 图标源稿与 ico/png；`src/docs/screenshot.png` — 页面截图。
- `README.md` — 产品说明与边界；`DEPENDENCIES.md` — 依赖与数据源；`MODELS.md` — 模型事实说明；`VERSION.txt` — 版本记录。
