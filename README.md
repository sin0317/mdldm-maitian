# 自媒体工作台（socialmedia-workbench）

**自媒体工作台**是基于开源项目「麦田（mdldm-maitian）」衍生的工作台，**不是麦田官方仓库**。上游仓库是 [CzzzzzzJ/mdldm-maitian](https://github.com/CzzzzzzJ/mdldm-maitian)，原作者麦当，许可证为 MIT；本仓库保留上游署名与许可，仍兼容并使用上游的「麦田发布助手」Chrome 插件、发布 skill 和 `config.json` 配置格式（这些上游名称保持不变）。

跑在常开电脑上的自媒体多平台发布中控：把一条剪好的成片交给 Agent 和浏览器插件，按平台写好文案、分批上传、定时发布、回填链接，再自动采回播放、互动和粉丝数据，最后在一个本地网页大屏里看发布计划和数据复盘。

纯 Node.js ESM，没有第三方依赖，不需要打包或安装 npm 包。数据存在本地 SQLite，账号登录态只留在本机的专用 Chrome 里。

## 用 Agent 一键上手

把下面这段整段复制给你自己的 AI 助手（Agent）：

> 请帮我安装并配置「自媒体工作台」：先阅读 https://github.com/sin0317/socialmedia-workbench 里的 README.md、QUICKSTART.md 和 agent-install.md，按其中的步骤执行。先检查本机 Node.js ≥ 22.5（需要内置 `node:sqlite`）和 Google Chrome；然后从 https://github.com/sin0317/socialmedia-workbench 克隆仓库（不要克隆上游 CzzzzzzJ 仓库，也不要用上游安装脚本）；不需要运行 `npm install`；运行 `node src/init.mjs` 生成配置（需要我本人操作的步骤请明确列出来交给我）；在专用 Chrome 里安装「麦田发布助手」Chrome 插件并启动 `node src/hub.mjs daemon`；最后告诉我本地访问地址、还需要我填写或确认的配置项。注意不要提交或外传 `config.json`、`data/`、登录态、Cookie 和任何密钥；不要推荐具体模型品牌。

## 对大模型（LLM / Agent）能力的依赖

这个工作台不是一个脱离 AI 的独立软件：**它负责日历排期、分发调度、浏览器填写、数据采集和看板，内容和判断大量交给大模型（Agent）完成**。模型能力越强，写出来的脚本和文案就越好用，这是使用效果差异的主要来源。

- **脚本、文案和发布工程由模型产出**：通过 `skills/maitian-publish` 让 AI 助手看片、按各平台规则写「发布素材.md」、生成并校验 `publish.json`。模型强，标题、钩子、口播/图文文案和各平台适配就写得好；弱模型更容易写出套话、违规词或格式错误。
- **产出后同步到日历排期**：模型产出的发布工程用 `hub plan <工程目录>` 登记，或直接用 `hub slot <日期>` 占日历档期；之后由工作台的定时计划、分发批次和守护进程按日历排期执行。国内平台只填写并停在「待你点发布」，最后一下仍由你自己点。模型管创作，工作台管排期、执行和数据。
- **选题来源是规则和数据，不靠模型**：选题页的候选来自热榜抓取（抖音热榜、B站排行榜、小红书搜索）、「内容运营同步」区和手动添加；页面按配置的搜索词和「沾边」规则展示，不调用大模型生成选题。把已有热榜或选题交给 Agent 帮忙挑选、拆解或想新角度时，才依赖模型能力。
- **数据与复盘**：播放、互动、粉丝、转化等数据由工作台自动采集并出复盘页/周报，把数据或选题交给 Agent 做总结、拆解竞品、想新角度时，同样依赖模型能力。

一句话：工作台提供流程、数据和排期，大模型提供内容创作和判断。模型能力越强产出效果越好，配合自己常用的 AI 助手使用即可。

## 本仓库（sin0317/socialmedia-workbench）相对上游的改动

以下改动基于上游「麦田」扩展而来，未改动上游插件和发布 skill 的协议：

- **选题页抓别人视频选题**：用主账号专用 Chrome 读取抖音热榜、B站排行榜、小红书搜索结果；热榜只展示、不自动写进待选，搜索词和「沾边」规则可通过 `config.hotlist` 配置。
- **选题页「内容运营同步」区**：只读展示内容运营用 DataTap 爬取抖音/微信视频号热词、竞品和选题候选后写入的 `data/content-sync.json`（`GET /api/content-sync`，实时读取、不缓存、不写库，文件损坏回退空态）。
- **两套账号/品牌切换（`sub`）**：主账号 `sin` 与副账号 `sub` 使用独立的 Chrome 端口和登录目录；配置键为 `brands.sub`，默认显示「主账号 / 副账号」，可用 `label` 改名；发布计划、粉丝和账号作品流量按品牌分开保存。
- **多账号流量采集**：B站、抖音支持配置副号（各自独立端口和登录目录），账号作品流量与发布工程分开统计，可按账号单独采集。
- **数据与复盘增强**：抖音小号每期自动采流量；大屏新增周报；流量页共用走势图从发布起算并默认展示三期；发布后复盘显示播放与涨粉。
- **填写前检查**：新增可配置的红线词检查（`config.validate.redWords`，默认保留 `瑜伽/功效/蓝帽子/中老年/茶`）以及视频号短标题中文逗号检查。
- **其他细节**：视频号定时发表/人工确认不会把未到发表时间的期误标成已发布；登录页/品牌切换增加通用文案与第二套浏览器隔离。

## 功能一览

### 1. 多平台发布

- **发布 skill**（`skills/maitian-publish/`）：让 AI 助手看片、按平台规则写「发布素材.md」，生成并校验 `publish.json`。
- **麦田发布助手**（独立的 Chrome 插件）：在专用 Chrome 里打开各平台上传页，传视频/封面、填文案、设定时。
- **麦田本体**（本仓库 `src/`）：
  - `hub plan` 登记发布工程，`hub run` 分批填写上传；
  - 国内平台（B站、抖音、小红书、视频号）**只填写、不点最终发布**，停在「待你点发布」；
  - X、YouTube、Instagram、Threads、自有站点回读核对后自动提交；
  - 同一条视频每个平台只上传一次，已到位状态锁定防重；
  - 守护进程到点取链接、提醒未点发布的平台、发布后前三天加密采样，每天采流量和粉丝、出复盘和周报；
  - 支持飞书通知卡片、系统页平台启停、登录体检和保活。

支持的平台：B站、抖音、小红书、视频号、YouTube、X、Instagram、Threads；可选快手、知乎、公众号（示例）和自有知识站 `zsz`。

### 2. 选题与热榜（抓取别人的热门视频选题）

选题页不只是自己记标题，也可以每天看别的账号/平台在火什么：

- **热榜抓取**：点击选题页「抓热榜」，用主账号的专用 Chrome 读取：
  - **抖音热榜**；
  - **B站排行榜**；
  - **小红书搜索**（网页没有公开热榜，按配置的关键词搜索笔记结果）。
- 视频号没有可打开的热榜外链，因此不抓视频号。
- 热榜只展示，**不会自动写进待选**；每条热榜可以标记是否与你的账号主题「沾边」，方便快速扫一眼。
- 搜索词和「沾边」关键词可配置（`config.hotlist`），默认是通用示例：

  ```json
  "hotlist": {
    "xhsKeyword": "AI 工具",
    "near": ["AI", "人工智能", "工具", "效率", "教程", "科技"]
  }
  ```

  也可以用 `nearPattern` 直接写正则。`GET /api/overview` 会把解析后的规则发给页面，所以不需要改前端源码。

### 3. 内容运营同步区（DataTap → 选题页）

选题页里有一块只读的「内容运营同步」区，用来承接内容运营同学的选题调研结果：

- 内容运营侧用 **DataTap** 爬取**抖音、微信视频号的热词、竞品账号和选题候选**，整理后整份覆盖写入 `data/content-sync.json`（路径可用环境变量 `MAITIAN_CONTENT_SYNC` 覆盖）。
- 麦田提供只读接口 `GET /api/content-sync`（和其他接口一样需要网页口令）；每次请求实时读取文件，不缓存、不写数据库；文件不存在或 JSON 损坏时返回空态 `{ "updatedAt": "", "items": [] }`，不影响选题页其他区域。
- 文件契约（字段会做长度限制和校验，坏条目跳过）：

  ```json
  {
    "updatedAt": "2026-12-29T14:30:00+08:00",
    "items": [
      {
        "date": "2026-12-29",
        "platform": "抖音",
        "keyword": "热词或搜索词",
        "title": "选题候选标题",
        "note": "一句说明（可选）",
        "evidence": "证据：链接或文字说明（可选；http/https 会显示为可点击链接）",
        "status": "待用"
      }
    ]
  }
  ```

  - `date` 必须是 `YYYY-MM-DD`；`platform`、`keyword`、`title` 必填；
  - `status` 只识别「已用」，其他值或缺失都按「待用」显示；
  - `updatedAt` 缺失时用文件修改时间兜底。

- 选题页会显示上次同步时间、平台、关键词、标题、说明和证据；缺少条目时显示「内容运营还没同步选题过来」，不会报错。该接口只读，`POST` 返回 405。

### 4. 数据采集与复盘

- **发布工程数据**：每期在各平台的播放、赞、评、藏、转，按发布后时间采样，出第 1/3/7 天复盘和周报。
- **粉丝**：每天采各平台粉丝总数和涨跌，看 7 天/30 天趋势。
- **账号作品数据**：不依赖发布工程，直接采账号已发作品的累计播放和互动；B站、抖音支持配置副号，每个账号可以有独立的 Chrome 端口和登录目录。
- **站点转化 / 小鹅通销售**（可选）：接入自己的站点或小鹅通销售看板，按期看注册、订单和收入。

### 5. 网页大屏

`node src/hub.mjs daemon` 会拉起本地网页（默认只监听 `127.0.0.1:8787`），包含：

- **大屏**：最新一期、粉丝、数据分析、各平台卡片；
- **选题**：热榜、内容运营同步区、待选选题、占日历；
- **流量**：每期 × 平台数据、趋势对比、账号作品流量；
- **日历**：两周分发安排和发布状态；
- **转化 / 销售**：站点或小鹅通数据；
- **档案 / 系统**：历史期归档、平台登录与启停、账号设置、自动调度、集成配置。

网页口令来自 `config.json` 的 `web.key`，没有口令的请求一律 401。可选 Cloudflare Access、飞书验证码登录、iPhone Scriptable 小组件和 ESP32-C3「麦田卡」桌面小屏。

### 6. 两套账号/品牌切换

可以同时管理两套发布账号（例如主账号和副账号）：

```json
"brands": {
  "sub": {
    "label": "副账号",
    "chromePort": 9334,
    "chromeProfile": "~/publish-hub/chrome-profile-b",
    "platforms": ["bilibili", "douyin", "xhs", "channels"],
    "disabled": []
  }
}
```

- 两套账号使用不同的 Chrome 端口和登录目录，互不覆盖登录态；
- 界面默认显示「主账号 / 副账号」（可用 `brands.<id>.label` 改名），顶部可切换；
- 每套账号的发布计划、粉丝和作品流量数据按品牌分开存；不配置第二套时只有主账号。

## 快速上手（Windows）

### 1. 环境要求

- **Node.js ≥ 22.5**（使用内置 `node:sqlite`），PowerShell 里运行 `node --version` 确认；
- **Google Chrome**；
- 可配合自己常用的 AI 助手（Agent）使用发布 skill 写文案和生成发布工程；
- 可选：Git（拉更新）、cloudflared（远程访问）；
- 不需要 `npm install`。

### 2. 启动

在解压后的仓库目录打开 PowerShell：

```powershell
# 先看演示大屏（不接账号、不写正式配置）
node src/demo.mjs
# 打开 http://localhost:8788/?key=demo

# 生成正式配置并跑起来
node src/init.mjs          # 交互式向导：检查环境、生成 config.json、建 chrome-profile、可选开机自启
node src/hub.mjs daemon    # 常驻：拉网页、巡检、取链接、采数据
```

打开 `http://127.0.0.1:8787/?key=<config.json 里的 web.key>`（端口和口令以你的 `config.json` 为准）。

第一次使用先登录平台并装 Chrome 插件：

```powershell
node src/hub.mjs login     # 在专用 Chrome 里打开平台登录页和插件商店页
node src/hub.mjs doctor    # 只检查登录态，不上传、不填写
```

也可以改用手工配置：复制 `config.example.json` 为 `config.json` 后按「配置说明」填写。

### 3. 常用命令

```powershell
node src/hub.mjs status
node src/hub.mjs plan <工程目录>
node src/hub.mjs run <工程目录> [--only bilibili,douyin]
node src/hub.mjs metrics
node src/hub.mjs followers
node src/hub.mjs doctor
node src/hub.mjs login --only channels
node src/hub.mjs daemon
node --test tests/*.test.mjs      # 跑测试（建议设临时 MAITIAN_CONFIG / MAITIAN_DB）
```

## 配置说明（config.json）

推荐用 `node src/init.mjs` 生成。手工配置时复制 `config.example.json`，JSON 里不要写注释，示例值全部替换成自己的。

| 字段 | 是否必填 | 说明 |
|---|---|---|
| `rootPath` | **必填** | 发布工程根目录，每期一个子目录（成片、封面、`publish.json`），例如 `C:/你的目录/发布工程` |
| `web.key` | **必填** | 网页访问口令；可用 `node -e "console.log(require('crypto').randomBytes(12).toString('base64url'))"` 生成 |
| `web.port` / `web.host` | 建议填 | 端口默认 `8787`，监听地址默认 `127.0.0.1`（仅本机）；局域网访问才改 `0.0.0.0` |
| `chromePort` / `chromeProfile` | 建议保留默认 | 专用 Chrome 的调试端口（默认 `9333`）和登录目录（默认 `~/publish-hub/chrome-profile`） |
| `batches` / `auto` / `manual` | 有默认值 | 上传批次、自动提交平台、需人工点发布的平台 |
| `feishuWebhook` | 可选 | 飞书群机器人 Webhook，用于通知卡片 |
| `xHandle` | 可选 | X 用户名（不带 `@`） |
| `site` / `board` / `tunnel` | 可选 | 站点转化、飞书多维表格、远程隧道；不用就删掉 |
| `hotlist` | 可选 | 选题页热榜的搜索词和「沾边」关键词 |
| `validate.redWords` | 可选 | 填写前红线词：字符串数组（按词匹配，自动转义）或正则字符串；不配置时默认 `["瑜伽","功效","蓝帽子","中老年","茶"]`，空数组/空字符串表示关闭检查 |
| `brands` | 可选 | 第二套账号及独立 Chrome（`sub`、`chromePort`、`chromeProfile`、`platforms`、`disabled`、`label`） |
| `bilibiliAccounts` / `douyinAccounts` | 可选 | 账号作品流量的多账号配置（`id`、`name`、`uid`、`enabled`，可单独指定端口和目录） |

完整的逐项说明、常见问题和脱敏清单另见 [QUICKSTART.md](QUICKSTART.md)。

## 平台规则摘要

- 国内平台只填写不点最终发布，最后一步留给人；小红书只读已渲染页面内容，不在页面里直接调接口。
- 同一条视频每个平台只上传一次；查重失败或状态未确认时会停在「待你点发布」，不当成没重复继续上传。
- 专用 Chrome 里不要装篡改猴、抓包类插件，容易触发平台风控；只保留麦田发布助手。
- 修改平台规则要同时看插件、`make-publish.mjs` 和 `skills/maitian-publish/SKILL.md` 三处。
- `config.json`、`config.json.bak`、`data/`、`chrome-profile*/`、`logs/`、`state/`、`scratch/` 等都在 `.gitignore` 里，不要提交或外发。

## 常见问题

- **提示 `还没有 config.json`**：先在仓库目录运行 `node src/init.mjs`，或复制 `config.example.json` 为 `config.json`。
- **Node 版本报错**：升级到 Node.js 22.5 以上。
- **网页 401**：访问地址要带 `?key=<web.key>`，或在 `config.json` 的 `web` 里配置 `"login": "feishu"`。
- **找不到 Chrome**：先安装 Google Chrome；脚本会检查 Program Files、Program Files (x86) 和用户目录。
- **端口被占用**：修改 `config.json` 的 `web.port`，重启 `daemon`。
- **选题页内容运营同步区是空的**：确认 `data/content-sync.json` 已由内容运营侧写入，或检查 `MAITIAN_CONTENT_SYNC` 指向的路径；文件损坏时会自动退回空态。
- **热榜没抓到**：确认主账号专用 Chrome 已登录抖音/小红书；小红书搜索词和沾边规则可在 `config.hotlist` 里改。
- **登录过期**：在网页「系统 → 平台」点「去登录」，或运行 `node src/hub.mjs login --only <平台>`。

## 给同事的压缩包（脱敏清单）

分发给同事的 zip 基于脱敏分支导出，不包含 `.git`、`config.json`、`config.json.bak`、`data/`、`chrome-profile*/`、`logs/`、`state/`、`scratch/`、`node_modules`、`scripts-*.sh` 等本地数据和登录态，包含 `config.example.json`、`QUICKSTART.md` 和脱敏后的代码/文档：

- 移除原品牌 Logo 图片，品牌切换改为通用文字标识「主账号 / 副账号」（可用 `brands.<id>.label` 配置）；
- 清除界面、CLI 提示和注释中的原公司名称；
- 删除了未接线的选题模型生成遗留代码与相关配置；示例选题为通用示例；
- 热榜搜索词和「沾边」规则改为通用默认（`AI 工具` / `AI|人工智能|工具|效率|教程|科技`），可通过 `config.hotlist` 配置；
- 删除内部提交脚本（含本机用户目录路径和私有仓库流程）；
- 删除上游个人素材图与截图（作者头像、微信群二维码、宣传图和抖音后台证据截图）；`README` 保留上游作者署名、许可证与仓库链接；
- 填写前红线词改为可配置（`config.validate.redWords`），不配置时保留原有五个词；
- 仓库和压缩包里没有真实密钥、Token、数据库、登录目录或 `config.json`，`config.example.json` 全是占位符；
- 品牌内部 id 为 `sin`（主账号）与 `sub`（副账号），第二套账号配置键为 `brands.sub`，不再保留旧别名。

## 开发与测试

```bash
# 测试前先把配置和数据库指向临时文件，避免碰到本机 config.json / data
MAITIAN_CONFIG=/tmp/mt-config.json MAITIAN_DB=/tmp/mt-hub.db node --test tests/*.test.mjs
```

- 入口：`src/hub.mjs`（CLI / 守护进程）、`src/web.mjs` 与 `src/web/`（网页大屏和页面）；
- 平台规则：`src/make-publish.mjs`、`src/validate.mjs`、`skills/maitian-publish/SKILL.md`；
- 采集器：`src/metrics.mjs`、`src/followers.mjs`、`src/account-*.mjs`；
- 可选扩展：`src/*.local.mjs`、`examples/wechat/`；
- 详细架构见 [AGENTS.md](AGENTS.md)。

## 上游与致谢

自媒体工作台（`socialmedia-workbench`）是开源项目「麦田」（[CzzzzzzJ/mdldm-maitian](https://github.com/CzzzzzzJ/mdldm-maitian)，作者麦当）的衍生/fork 版本，不是麦田官方仓库。上游作者署名、原仓库链接和 MIT 许可按原项目保留；本仓库继续兼容上游的「麦田发布助手」Chrome 插件、发布 skill 和配置格式。

## 许可

[MIT](LICENSE)
