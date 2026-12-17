# 依赖清单

## 运行分发包 `lifa-v0.1.1-win-x64.zip`

| 依赖 | 是否必须 | 说明 |
|---|---|---|
| Windows x64 | 必须 | 分发包内置 Node.js 运行时 |
| Node.js | 不需要 | 包内 `runtime\node.exe` 已随包 |
| 第三方 npm 包 | 不需要 | 服务端与前端均为原生实现 |
| 浏览器 | 必须 | 页面在默认浏览器打开 `http://127.0.0.1:8790/` |
| 互联网 | 按需 | 官方状态、OpenRouter、FRED、Telegram 公共页需要联网；本地库可离线 |
| 本机数据源 | 可选 | 比价雷达数据库、中转哨塔目录、纸飞机机器人库；缺失时对应来源显示“待/断” |
| 代理 | 可选 | 默认 `http://127.0.0.1:7897`，自动探测，失败回退直连 |

## 从源码运行

| 依赖 | 版本 | 说明 |
|---|---|---|
| Node.js | ≥ 22.5 | 使用内置 `node:sqlite` |
| 目标系统 | Windows / Linux / macOS | 源码方式可跨平台；分发包为 Windows x64 |
| 第三方 npm 依赖 | 无 | `package.json` 没有 dependencies；前端为原生 ES Module，无构建步骤 |
| `curl` | 可选 | `server/net.mjs` 的 HTTP 回退路径；Windows 10+ 通常自带 |

`src/run.cmd` 会优先使用本机 DSH 运行时自带的 Node 24；找不到时退回 PATH 中的 `node`。

## 数据来源

| 来源 | 接入方式 | 说明 |
|---|---|---|
| 津梁 | `siteUrl` 公开端点探测 | 当前只探状态；业务读数待接入 |
| OpenAI / Anthropic / Google Cloud | 官方状态 API | 只读公开状态 |
| OpenRouter | `https://openrouter.ai/api/v1/models` | 只读公开价目 |
| 中转哨塔 | 本地 `data` 目录 | 三站分组倍率、站点状态、倍率变动 |
| OpenPrice / PriceAI | 本地 `price-radar` SQLite | 群星比价与价格历史 |
| Telegram | `t.me` 公开预览页 | `@claudecode_cn`、`@ai_news_cn` |
| 纸飞机机器人 | 本地 SQLite | 居舍机器人库，只读 |
| FRED | 公开 CSV / API | China CPI、M2、Brent、Wheat、Natural Gas |
| 中国政府网 | 内置节假日 JSON | 2026 / 2027 安排；2028 未公布不推算 |

## 端口与数据

| 项 | 说明 |
|---|---|
| `8790` | 历法台 HTTP 服务，默认仅绑定 `127.0.0.1` |
| `7897` | 可选本机代理 |
| `src/data/lifa.db` | 运行时生成的 SQLite 观测库（WAL），不随源码提交 |
| `src/data/holidays.json` | 随源码提交的节假日数据 |
| `src/config.json` | 端口、代理、路径、阈值与外部链接；路径支持 `%USERPROFILE%` |

## 外部资源

- 图标来源与许可：见 `THIRD_PARTY_NOTICES.md`。
- 页面截图：`src/docs/screenshot.png`；根目录 `preview.png`。
