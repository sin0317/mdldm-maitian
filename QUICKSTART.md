# 自媒体工作台 · 快速上手（Windows）

这份文档面向拿到压缩包、第一次在本机把自媒体工作台跑起来的同事。本项目基于开源项目「麦田」（mdldm-maitian）衍生，不是麦田官方仓库，仍使用上游的「麦田发布助手」插件和发布 skill。完整的平台规则和二次开发说明仍在 [README.md](README.md) 和 [AGENTS.md](AGENTS.md)。

## 0. 用 Agent 一键上手

也可以把下面这段整段复制给你自己的 AI 助手（Agent），让它按仓库文档完成安装：

> 请帮我安装并配置「自媒体工作台」：先阅读 https://github.com/sin0317/socialmedia-workbench 里的 README.md、QUICKSTART.md 和 agent-install.md，按其中的步骤执行。先检查本机 Node.js ≥ 22.5（需要内置 `node:sqlite`）和 Google Chrome；然后从 https://github.com/sin0317/socialmedia-workbench 克隆仓库（不要克隆上游 CzzzzzzJ 仓库，也不要用上游安装脚本）；不需要运行 `npm install`；运行 `node src/init.mjs` 生成配置（需要我本人操作的步骤请明确列出来交给我）；在专用 Chrome 里安装「麦田发布助手」Chrome 插件并启动 `node src/hub.mjs daemon`；最后告诉我本地访问地址、还需要我填写或确认的配置项。注意不要提交或外传 `config.json`、`data/`、登录态、Cookie 和任何密钥；不要推荐具体模型品牌。

## 1. 需要准备

- **Node.js ≥ 22.5**（用到内置 `node:sqlite`）。在 PowerShell 里运行 `node --version` 确认。
- **Google Chrome**（工作台会启动一个独立的「专用 Chrome」，登录态和日常浏览器互不影响）。
- 可配合自己常用的 **AI 助手**（Agent）：脚本、文案和发布工程由模型按发布 skill 产出，再同步到日历排期；模型越强写出来越好。
- 可选：**Git**（需要拉更新时）、**cloudflared**（远程访问时）。
- 不需要 `npm install`，仓库没有第三方依赖。

## 2. 三步跑起来

1. 把压缩包解压到一个目录（例如 `%USERPROFILE%\maitian\socialmedia-workbench`），在该目录打开 PowerShell。
2. 先看演示大屏（不接账号、不写配置）：

   ```powershell
   node src/demo.mjs
   ```

   浏览器打开 <http://localhost:8788/?key=demo>。按 `Ctrl+C` 结束。

3. 配好后启动正式版：

   ```powershell
   node src/init.mjs          # 交互式向导：生成 config.json、建 chrome-profile、可选开机自启
   node src/hub.mjs daemon    # 常驻：拉网页、巡检任务、到点取链接和采数据
   ```

   打开终端里提示的地址，默认是 <http://127.0.0.1:8787/?key=你的口令>（口令在 `config.json` 的 `web.key`）。

首次使用还需要在「专用 Chrome」里登录各平台、安装**麦田发布助手**（Chrome 应用商店插件，由安装向导最后一步打开商店页）：

```powershell
node src/hub.mjs login     # 打开专用 Chrome 和平台登录页
node src/hub.mjs doctor    # 只检查登录态，不上传不填写
```

> 国内平台（B站 / 抖音 / 小红书 / 视频号）只填写并停在「待你点发布」，最后一下由你自己点；X / YouTube / Instagram / Threads / 自有站点核对后自动提交。

## 3. config.json 怎么来、哪些要填

推荐直接用 `node src/init.mjs` 生成；也可以复制 `config.example.json` 为 `config.json` 后手工修改（JSON 里不能写注释，示例字符串要替换成自己的值）。

| 字段 | 是否必填 | 说明 |
|---|---|---|
| `rootPath` | **必填** | 发布工程根目录。每期一个子目录，里面放成片、封面和 `publish.json`，例如 `C:/你的目录/发布工程` |
| `web.key` | **必填** | 网页访问口令。用随机字符串生成，例如 `node -e "console.log(require('crypto').randomBytes(12).toString('base64url'))"`；没有口令的请求一律 401 |
| `web.port` | 建议填 | 网页端口，默认 `8787`；被占用就改一个 |
| `web.host` | 建议保留默认 | `127.0.0.1` 只允许本机访问；局域网访问才改 `0.0.0.0` |
| `chromePort` / `chromeProfile` | 建议保留默认 | 专用 Chrome 的调试端口（默认 `9333`）和登录目录（默认 `~/publish-hub/chrome-profile`）。向导会写成仓库下的 `chrome-profile` |
| `batches` / `auto` / `manual` | 有默认值 | 上传批次、自动提交平台、需人工点发布的平台；按需调整 |
| `feishuWebhook` | 可选 | 飞书群机器人 Webhook，用于通知卡片；不用可删掉 |
| `xHandle` | 可选 | X 用户名（不带 `@`） |
| `site` / `board` / `tunnel` | 可选 | 站点转化、飞书多维表格、远程隧道；不用就删掉对应整块或保持关闭 |

可选扩展（都有通用默认值）：

```jsonc
{
  "hotlist": { "xhsKeyword": "搜索词", "near": ["关键词1", "关键词2"] },  // 选题页热榜搜索词与「沾边」规则
  "validate": { "redWords": ["瑜伽", "功效", "蓝帽子", "中老年", "茶"] },  // 填写前红线词，可写数组或正则字符串；[] 关闭
  "brands": { "sub": { "label": "副账号", "chromePort": 9334, "chromeProfile": "~/publish-hub/chrome-profile-b", "platforms": ["bilibili", "douyin", "xhs", "channels"] } }
}
```

`brands` 用来配置第二套账号/浏览器；界面默认显示「主账号 / 副账号」，可用 `brands.<id>.label` 改名。`validate.redWords` 不配置时保持默认五个词；写正则字符串（如 `"甲|乙"`）或数组均可，空数组/空字符串关闭检查。

## 4. 常用命令

```powershell
node src/hub.mjs status                    # 看各期状态
node src/hub.mjs plan <工程目录>           # 登记一期
node src/hub.mjs run <工程目录>            # 分批填写上传
node src/hub.mjs metrics                   # 采流量
node src/hub.mjs followers                 # 采粉丝
node src/hub.mjs doctor                    # 检查登录态
node --test tests/*.test.mjs              # 跑测试（需要先有 config.json，或设 MAITIAN_CONFIG）
```

Windows 登录自启可以单独运行 `scripts\install-windows-autostart.ps1`（由 `init.mjs` 询问时也会调用）。

## 5. 常见问题

- **提示 `还没有 config.json`**：先在仓库目录运行 `node src/init.mjs`，或复制 `config.example.json` 为 `config.json`。
- **`node:sqlite` 报错或版本不够**：升级到 Node.js 22.5 以上。
- **`node src/init.mjs` 找不到 Chrome**：先装 Google Chrome；脚本会检查 Program Files、Program Files (x86) 和用户目录。
- **打开网页是 401**：地址里要带 `?key=<config.json 的 web.key>`，或开启 `web.login: "feishu"` 用飞书验证码登录。
- **端口被占用**：改 `config.json` 的 `web.port`，重启 `node src/hub.mjs daemon`。
- **抖音/小红书页面异常**：专用 Chrome 里不要装篡改猴、抓包类插件，只留「麦田发布助手」。
- **登录状态会过期**：在网页「系统 → 平台」点「去登录」，或运行 `node src/hub.mjs login --only channels` 等只开指定平台。
- **选题页「内容运营同步」区是空的**：该区只读 `data/content-sync.json`（可用环境变量 `MAITIAN_CONTENT_SYNC` 改路径），由内容运营用 DataTap 爬取抖音/微信视频号热词、竞品和选题候选后写入；文件缺失或格式错误时显示空态。
- **改了配置不生效**：`daemon` 需要重启；网页「系统」里保存的集成开关和平台启停会立即生效。

## 6. 脱敏清单（给同事的压缩包）

这个工作副本已做过公开脱敏，压缩包不包含 `.git`、`config.json`、`config.json.bak`、`data/`、`chrome-profile*/`、`logs/`、`state/`、`scratch/`、`node_modules`、`scripts-*.sh` 等本机数据和登录态：

- 删除了原品牌 Logo 图片（原品牌切换改为通用文字标识「主账号 / 副账号」，可用 `brands.<id>.label` 配置）。
- 删除了原公司名称出现在界面、CLI 提示和配置注释里的地方。
- 删除了未接线的选题模型生成遗留代码与相关配置；示例选题为通用示例。
- 热榜小红书搜索词与「沾边」关键词改为通用默认（`AI 工具` 及 `AI|人工智能|工具|效率|教程|科技`），可用 `config.hotlist` 配置。
- 填写前红线词可配置（`config.validate.redWords`，数组或正则字符串；不配置时保留原有五个词的默认行为）。
- 删除上游个人素材图与截图（作者头像、微信群二维码、宣传图和证据截图）；`README` 保留上游作者署名、许可证和仓库链接。
- 删除了内部提交脚本（含本机用户名路径和私有仓库流程）。
- 仓库内没有真实的密钥、Token、数据库、Chrome 登录目录或 `config.json`；`config.example.json` 全是占位符。
- 品牌内部 id 为 `sin`（主账号）和 `sub`（副账号），第二套账号配置键为 `brands.sub`，不保留旧别名。
