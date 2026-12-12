# 知机 · 个人命运决策顾问 v2.0（Cloudflare Workers 网页版 & 远程 MCP App）

> **以子平八字四大经典（《三命通会》《渊海子平》《滴天髓》《穷通宝鉴》）× 香港王亭之《中州派紫微斗数》71 篇结构化知识库为幕后推演引擎**，面向普通用户直出白话运势与一事一断决策建议的个人命运顾问应用。运行于 **Cloudflare Workers 免费层（\$0/月，全球边缘节点秒开）**。

> **合规说明**：本仓库仅打包自研确定性历法排盘引擎与个人整理的结构化经典提要数据（`src/generated/wiki-data.ts`），不包含任何商业出版扫描 PDF。

---

## 核心产品能力（v2.0）

1. **零门槛免 Key 直出核心测算**：
   - **出生地真太阳时与历史夏令时自动校准**：内置 36 个主要城市经度与平太阳时差修正，自动识别并扣除中国大陆（1986–1991）、香港、台湾历史夏令时；对落入时头/时尾 15 分钟交界区的生辰，支持王亭之中州派 **天盘 / 地盘 / 人盘** 一键校盘；对不知道出生时间的用户，自动优雅降级为 **子平八字三柱精算模式**。
   - **流派视角自由切换**：支持 **双轨合参（推荐：八字定大势喜忌 × 中州紫微察十二宫细节）**、**纯子平八字**、**纯中州派紫微斗数** 三种模式即时重算对比。
   - **今日专属运势**：融合八字流日十神/合冲贵人与中州派紫微流日命宫/流日四化飞星，输出能量评分、现代白话核心心法及每日宜忌。
   - **本周 7 日节奏与红黑榜导航**：未来 7 天逐日能量柱状图、**红榜高光日**（宜谈判/签约/关键推进）与 **黑榜避坑日**（宜复盘/慢做决定），点击任意一天可查看当日详细宜忌。
   - **五大高频决策锦囊（即点即答）**：覆盖 **今年流年大势、事业跳槽创业、财运搞钱守财、感情正缘相处、近期 7 日择日**，直给倾向判断与 3 条现实可执行处方。
   - **本命画像与可折叠原典依据**：默认以现代语言呈现三维性格核验与喜用五行生活指南；底部可按需展开专业四柱表、中州十二宫盘及《穷通宝鉴》《滴天髓》《三命通会》《中州派讲义》原典出处。

2. **AI 一事一断深度问答（BYOK 自填密钥 + 亲友免 Key 体验码双轨支持）**：
   - **零排盘幻觉**：先由确定性代码排好四柱、十二宫、流日飞星并召回原典条文，再打包注入大模型解读，彻底杜绝通用大模型排错干支胡编乱造。
   - **用户自填 API Key（BYOK）**：支持 Google Gemini、DeepSeek / OpenAI 兼容接口（硅基流动、OpenRouter、通义千问、Kimi 等）及 Anthropic Claude；密钥仅保存在用户浏览器 `localStorage`，服务端零数据库、零留存。
   - **亲友免 Key 体验码**：站长在 Cloudflare 后台配置 `INVITE_CODE` 与 `GEMINI_API_KEY` 后，不懂技术的家人朋友只需输入体验口令即可免费使用深度问答。
   - **诚实能力边界守护**：自动识别并温和提示不属于生辰禄命范畴的随机卜筮问题（如寻失物、猜彩票比分）。

3. **双端一鱼两吃**：
   - `https://<你的域名>.workers.dev/` → 独立 C 端响应式网页应用（手机/电脑浏览器直接打开即用）
   - `https://<你的域名>.workers.dev/mcp` → 标准无状态 Streamable HTTP MCP App 服务端（可接入 Antigravity、Claude、VS Code 等 AI 客户端）

---

## 如何在 Cloudflare 开启「亲友免 Key 体验码」（可选）

1. 前往 [Google AI Studio](https://aistudio.google.com/apikey) 免费申请一个 **Gemini API Key**（免费额度充裕，适合亲友日常测算）；
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com) → 进入 **Workers & Pages** → 点击你的项目 `mingli-wiki-mcp` → 顶部切换到 **Settings（设置）** → 找到 **Variables and Secrets（变量和机密）**；
3. 点击 **+ Add** 添加以下两个变量后点击 **Deploy** 生效：
   - `INVITE_CODE`（Type 选 `Text` 或 `Secret`）：填入你自定的亲友口令，支持用英文逗号分隔多个口令，例如 `family888,lucas2026`
   - `GEMINI_API_KEY`（Type 选 `Secret` 加密保存）：粘贴你在 Google AI Studio 获取的 Gemini API Key

> *(进阶可选)* 如果站长想用 DeepSeek 等 OpenAI 兼容接口作为亲友码后台模型，可改为配置：`SERVER_LLM_PROVIDER=openai`、`SERVER_LLM_BASE_URL=https://api.deepseek.com/v1`、`SERVER_LLM_MODEL=deepseek-chat`、`SERVER_LLM_API_KEY=<你的Key>`。

---

## 部署与更新说明

在 Cloudflare Workers 的 GitHub 自动构建设置中：
- **Build command**：`npm run build`
- **Deploy command**：`npx wrangler deploy`
- **Root directory**：若你的 GitHub 仓库中包含外层 `mingli-mcp-worker` 文件夹，保持为 `/mingli-mcp-worker`；若仓库根目录直接是 `package.json`，保持为 `/` 即可。
