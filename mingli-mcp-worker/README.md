# 传统命理双星系 MCP App（Cloudflare Workers 远程版）

基于 **子平八字四大经典（《三命通会》《渊海子平》《滴天髓》《穷通宝鉴》）× 香港王亭之《中州派紫微斗数》** 构建的远程 **MCP App** 与独立网页应用，运行于 **Cloudflare Workers 免费层（$0/月，永不休眠）**。

> **合规说明**：仅打包个人整理的结构化 Markdown 知识词条与速查表，不包含任何商业出版扫描 PDF。

## 功能亮点

1. **双星系交互知识图谱**：Canvas 2D 力导向双星系图谱（左：子平八字星团，中：金色跨体系桥梁，右：中州派紫微斗数星团），支持缩放、拖拽、星团筛选、高亮搜索与侧滑阅读。
2. **71 篇 Wiki 词条全文检索与 `[[双链]]` 跳转**：内置 Markdown 渲染与正反向链接追踪。
3. **《穷通宝鉴》120 组调候速查器 × 《滴天髓》十干体象**：选定日主天干与月令地支秒出调候喜用。
4. **中州派紫微斗数速查台**：内置中州派独门十干四化（重点标注戊干太阳化科、庚干天府化科、壬干天府化科）及十四正曜庙陷喜忌。
5. **双端入口一鱼两吃**：
   * `https://<你的域名>.workers.dev/mcp` → 标准 Streamable HTTP MCP App 端点（适配 Antigravity、Claude、VS Code 等客户端）
   * `https://<你的域名>.workers.dev/` → 独立浏览器网页版（免装任何 AI 客户端即可直接浏览图谱和查表）

## Cloudflare Workers GitHub 一键部署配置

将本文件夹推送到你的 GitHub 仓库后，在 [Cloudflare Dashboard](https://dash.cloudflare.com) 中：

1. 进入 **Workers & Pages** → **Create** → **Import a repository**，选择你的 GitHub 仓库；
2. 填写构建配置：
   * **Build command（构建命令）**：`npm run build`
   * **Deploy command（部署命令）**：`npx wrangler deploy`
3. 点击 **Save and Deploy**，约 1 分钟后即可获得永久免费的 HTTPS 网址！

## 同步更新 Wiki 内容

每次在 `../三命通会-Wiki/wiki/` 修改或新增词条后，运行：

```bash
python3 scripts/sync_wiki.py
git add src/generated/wiki-data.ts
git commit -m "Update wiki dataset"
git push
```

推送后 Cloudflare 会自动重新构建上线。
