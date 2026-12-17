# 历法台 Lifa

以符号为纲的本地观象台：以津梁为唯一地块，观测太阳、太阴、群星、居舍、水文、天地、四季，把读数、来源状态、派生节气与生产活动保存在本机。

> 观测太阴，以太阴为主，群星为辅，佐以天地水文四季之机变；知天时，晓阴阳，于是能知寒暑，得造化。

![历法台 Lifa](preview.png)

## 运行

**Windows 自包含包（推荐）**

从 [Releases](https://github.com/alistrode/lifa/releases) 下载 `lifa-v0.1.1-win-x64.zip`，解压后双击 `start.cmd`。包内已带 Node 运行时，不需要另装 Node；控制台窗口就是服务进程，关掉窗口即停止服务。分发包内附桌面快捷方式原文件 `app\shortcuts\历法台.lnk`（仓库内位于 `src/shortcuts/`）；它指向本机源码目录与图标，内含本机绝对路径，换目录时可能需重建。

**源码运行**

```powershell
.\Start.cmd
```

或：

```powershell
cd src
node .\server\index.mjs
```

打开 <http://127.0.0.1:8790/>。源码运行需要 Node.js ≥ 22.5（使用内置 `node:sqlite`）；`src\run.cmd` 优先使用本机 DSH 自带的 Node 24。

页面每 30 秒拉一次 `/api/state`；启动时、点“再观”时、每 30 分钟各观一次。

## 观象

- **地块 · 津梁：** 唯一地块。公开端点只到门前；注册、Key、首次成功调用、充值、成本等业务读数，待从津梁后台接入，暂以页面下方“手记”落笔。
- **太阳：** OpenAI / Anthropic / Google Cloud 官方状态页；DeepSeek 等提供官方价目与更新入口。
- **太阴：** OpenRouter `/api/v1/models`；中转哨塔三站（观澜 / 哈哈 / AiSpot）。
- **群星：** 比价网 OpenPrice、PriceAI，以及本地 `price-radar` 库。
- **居舍 / 水文：** 纸飞机 `@claudecode_cn`、`@ai_news_cn` 的公开页面统计，以及本地纸飞机机器人库。
- **天地：** FRED 的 China CPI、M2、Brent、Wheat、Natural Gas；另给 PBOC / 统计局 / 财政部 / 国资委 / FAO / EIA 入口。
- **四季：** 中国政府网 2026 / 2027 节假日通知。
- **节气：** 不单独有站点，是观测数据越阈后自动生成的记录。
- **玉皇 / 泥丸 / 灵：** 主体内部；玉皇是你，泥丸是本地库，灵是采集器与机器人。页面只用它们做页脚与来源提示。

微信群暂不纳入；纸飞机只取公开可见的统计与频道预览，不抓私聊。

## 节气怎么触发

节气是数据越阈自动生成的记录，不是黄历节气名。

- **群星有变：** 相邻报价变动 ≥ 15%，且旧价、新价都 ≥ ¥1.00，变动 ≤ 1000%。低价 penny 的百分比不稳定、超过 1000% 多半是换 SKU，被排除；原始价格历史仍完整保留在比价雷达库。
- **太阴有变：** 中转哨塔 `changes.json` 的分组倍率变动；或 OpenRouter 同一模型输入/输出价变动 ≥ 15%（首次运行只建基线，不补造）。
- **水文有新：** `@ai_news_cn` 公开预览页出现新的 post id（第二次运行才比较，不补造首日）。
- **太阴价目：** OpenRouter 每次抓取存两次快照；只保留最近两次用于比价，不无限增长。

`节气` 按时间倒序。它只是“变了”的时点；**行**由你在“生产活动”里记。

## 页面

- **星空与星盘：** 深墨夜色里缓慢明灭的星；星盘外圈七象，中心只有地块·津梁，星盘缓转。
- **观象：** 太阴（主）、太阳、群星（辅）、居舍/水文、天地、四季、地块。每个符号有读数（值、单位、性质）、来源状态（实/旧/待/断）、明细。
- **节气：** 数据越阈记录。
- **生产活动：** 写“抱·事”——日期、居舍/渠道、活动、使用价值、交换价值（元）、凭码、备注；落 `production` 表。
- **手记 · 补遗：** 给地块/天地等补读数。带符号、指标、值、单位、性质、说明。手记与采集分开显示。

## 开源社区做法与取舍

- 图标的日历外框来自社区 **Lucide** `calendar-days`（ISC），四格来自 **Microsoft Fluent UI System Icons** `grid`（MIT），之后组合改色，并加入本项目自绘的墨蓝星点、星盘环与光晕。许可与来源见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 前端与后端都是原生实现：`node:http`、`node:sqlite`、原生 ES Module，**零第三方 npm 依赖、无构建步骤**。
- 星盘是观象界面，不是天文排盘；本项目不做农历、干支、黄历推算。“历法”取农业与地块的“时”，节气只是数据越阈事件。

## 边界

- **地块：** `/api/status`、`/api/pricing` 需要登录，公开探针返回“请先登录”；业务读数未接出。页面以“待”显示，手记可先补。
- **本地数据源：** 比价雷达库、中转哨塔目录、纸飞机机器人库是可选外部路径；缺失时对应来源显示“待/断”，不编造读数。
- **天地：** 社融、居民债务、政策利率、社保/国企/工会资金尚未接入；入口列出，状态不编造。
- **四季：** 2028 年节假日安排未公布，不推算。
- **网络：** Telegram、PT 状态页、部分官方页通常需要代理；页面自动探测代理，失败回退直连。

## 目录

```text
lifa/
├─ Start.cmd / start.ps1 / launch.ps1   源码启动
├─ README.md / SKILL.md / DEPENDENCIES.md / MODELS.md / VERSION.txt
├─ preview.png / THIRD_PARTY_NOTICES.md
└─ src/
   ├─ shortcuts/          桌面快捷方式原文件（历法台.lnk）
   ├─ server/
   │  ├─ index.mjs        本地 HTTP + API + 静态页
   │  ├─ db.mjs           SQLite 结构与读写
   │  ├─ net.mjs          直连 / 代理回退与 curl 回退
   │  └─ collect.mjs      各主体采集与节气规则
   ├─ web/
   │  ├─ index.html
   │  ├─ app.js
   │  ├─ style.css
   │  └─ assets/
   ├─ assets/             图标源稿与 ico/png
   ├─ data/holidays.json  官方节假日
   ├─ docs/screenshot.png
   ├─ config.json
   ├─ package.json
   └─ run.cmd
```

`src/data/lifa.db` 是首次运行后生成的 SQLite（WAL）观测库，不随源码提交；表为 `runs`、`readings`、`details`、`models`、`jieqi`、`production`、`meta`。

## 配置文件

`src/config.json`：

- `proxy`：默认 `http://127.0.0.1:7897`；页面自动探测代理是否可用，不可用就退回直连。
- `paths.priceRadarDb`：比价雷达 SQLite（只读）。
- `paths.relayWatchDir`：中转哨塔 `data` 目录。
- `paths.paperplaneBotDb`：纸飞机机器人库（只读）。
- `paths` 支持 `%USERPROFILE%` 环境变量展开。
- `thresholds`：价格变动阈值、最低价格、最大异常变动、OpenRouter 价变阈值。
- `official`：官方状态页与链接；没有 `status` 的官方源不会跑状态采集。
- `macro.series`：FRED 序列号。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查（`product=lifa`、版本、时间） |
| GET | `/api/state` | 页面主状态：runs / readings / details / jieqi / production |
| GET | `/api/models` | 最近一次 OpenRouter 模型价目 |
| POST | `/api/refresh` | 触发一轮采集，后台跑，返回 202 |
| POST | `/api/production` | 记一条生产活动 |
| POST | `/api/manual` | 记一条手记读数 |
