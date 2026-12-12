import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { WIKI_DATA, type WikiNote } from "./generated/wiki-data";
import { APP_HTML } from "./generated/app-html";

const APP_URI = "ui://mingli/app.html";

const NOTE_MAP = new Map<string, WikiNote>(
  WIKI_DATA.notes.map((n) => [n.id, n])
);

const BOOTSTRAP_LITE = {
  stats: WIKI_DATA.stats,
  categories: WIKI_DATA.categories,
  notes: WIKI_DATA.notes.map(({ body: _omit, ...meta }) => meta),
  edges: WIKI_DATA.edges,
  tiaohou: WIKI_DATA.tiaohou,
  ditiansuiStems: WIKI_DATA.ditiansuiStems,
  zhongzhouSihua: WIKI_DATA.zhongzhouSihua,
  ziweiStars: WIKI_DATA.ziweiStars,
};

function findNoteByQuery(idOrAlias: string): WikiNote | undefined {
  const clean = idOrAlias.trim();
  if (NOTE_MAP.has(clean)) return NOTE_MAP.get(clean);
  const lower = clean.toLowerCase();
  return WIKI_DATA.notes.find(
    (n) =>
      n.title.toLowerCase() === lower ||
      n.aliases.some((a) => a.toLowerCase() === lower) ||
      n.title.toLowerCase().includes(lower)
  );
}

function searchNotes(query: string, limit = 8) {
  const q = query.trim().toLowerCase();
  if (!q) return WIKI_DATA.notes.slice(0, limit);
  const scored = WIKI_DATA.notes
    .map((n) => {
      let score = 0;
      if (n.title.toLowerCase() === q) score += 100;
      else if (n.title.toLowerCase().includes(q)) score += 40;
      if (n.aliases.some((a) => a.toLowerCase().includes(q))) score += 30;
      if (n.tags.some((t) => t.toLowerCase().includes(q))) score += 20;
      if (n.body.toLowerCase().includes(q)) score += 10;
      return { note: n, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.note);
}

function createMingliMcpServer(): McpServer {
  const server = new McpServer({
    name: "mingli-wiki-mcp",
    version: "1.0.0",
  });

  // 1. Register the self-contained MCP App HTML UI resource
  registerAppResource(
    server,
    "传统命理双星系工作台",
    APP_URI,
    {
      description:
        "交互式双星系命理知识图谱（子平八字四大经典 × 中州派紫微斗数）、71 篇词条阅读器、120 组穷通调候与中州派四化速查台",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: APP_HTML,
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                connectDomains: [],
                resourceDomains: [],
              },
            },
          },
        },
      ],
    })
  );

  // 2. Main Workbench Tool (supports inline, Antigravity aux_pane side-panel, and global sidebar)
  registerAppTool(
    server,
    "open_mingli_workbench",
    {
      title: "命理双星系工作台",
      description:
        "打开传统命理双星系 LLM Wiki 交互工作台（含子平八字《三命通会》《渊海子平》《滴天髓》《穷通宝鉴》与王亭之《中州派紫微斗数》图谱、词条、调候与四化速查）。",
      inputSchema: {
        tab: z
          .enum(["graph", "wiki", "tiaohou", "ziwei"])
          .optional()
          .describe("默认打开的面板：graph(双星系图谱) / wiki(词条库) / tiaohou(穷通调候) / ziwei(中州紫微)"),
        noteId: z.string().optional().describe("可选：直接定位并打开指定词条名称"),
      },
      _meta: {
        ui: { resourceUri: APP_URI },
        "com.google.antigravity/ui": {
          entrypoints: [
            { type: "aux_pane", title: "命理双星系 Wiki" },
            { type: "global", title: "命理双星系 Wiki" },
          ],
        },
      },
    },
    async ({ tab, noteId }) => {
      const targetNote = noteId ? findNoteByQuery(noteId) : undefined;
      const view = targetNote ? (tab === "graph" ? "graph" : "note") : tab ?? "graph";
      return {
        content: [
          {
            type: "text",
            text: targetNote
              ? `已打开命理双星系工作台并定位到词条《${targetNote.title}》（${targetNote.book} ${targetNote.pages}）。`
              : `已打开传统命理双星系工作台（共 ${WIKI_DATA.stats.noteCount} 篇词条、${WIKI_DATA.stats.edgeCount} 条双链、120 组《穷通宝鉴》调候表与中州派十干四化）。`,
          },
        ],
        structuredContent: {
          view,
          noteId: targetNote?.id,
        },
      };
    }
  );

  // 3. Search Wiki Tool (model + app)
  registerAppTool(
    server,
    "search_mingli_wiki",
    {
      title: "检索命理知识图谱",
      description:
        "按关键词检索 71 篇传统命理 Wiki 词条（覆盖《三命通会》《渊海子平》《滴天髓》《穷通宝鉴》与《中州派紫微斗数》），返回匹配摘要与关联双链。",
      inputSchema: {
        query: z.string().describe("搜索关键词，如：天乙贵人、伤官见官、弃命从格、中州派四化、借星安宫"),
        limit: z.number().int().min(1).max(20).optional().describe("返回数量上限，默认 6"),
      },
      _meta: {
        ui: { resourceUri: APP_URI },
      },
    },
    async ({ query, limit }) => {
      const hits = searchNotes(query, limit ?? 6);
      const summaryLines = hits.map(
        (n, i) =>
          `${i + 1}. 《${n.title}》[${n.categoryLabel}]（${n.book} ${n.pages}）\n   摘要：${n.summary}\n   关联：${n.outLinks.slice(0, 6).join("、")}`
      );
      return {
        content: [
          {
            type: "text",
            text:
              hits.length > 0
                ? `共检索到 ${hits.length} 篇相关词条：\n\n${summaryLines.join("\n\n")}`
                : `未检索到与“${query}”直接匹配的词条，建议尝试更宽泛的命理术语。`,
          },
        ],
        structuredContent: {
          view: "search",
          query,
          topNoteId: hits[0]?.id,
          results: hits.map((n) => ({
            id: n.id,
            title: n.title,
            categoryLabel: n.categoryLabel,
            summary: n.summary,
          })),
        },
      };
    }
  );

  // 4. Read Full Wiki Note Tool
  registerAppTool(
    server,
    "get_mingli_note",
    {
      title: "读取命理词条原文",
      description:
        "按词条名称或别名读取完整 Markdown 内容、典籍页码溯源以及双向关联词条列表。",
      inputSchema: {
        name: z.string().describe("词条标题或别名，如：天乙贵人、正官格、中州派星盘推断三大秘法"),
      },
      _meta: {
        ui: { resourceUri: APP_URI },
      },
    },
    async ({ name }) => {
      const note = findNoteByQuery(name);
      if (!note) {
        return {
          content: [
            {
              type: "text",
              text: `未找到词条“${name}”。可用 search_mingli_wiki 搜索相关词条。`,
            },
          ],
          structuredContent: { view: "search", query: name },
        };
      }
      return {
        content: [
          {
            type: "text",
            text: `# ${note.title}\n来源：${note.book} ${note.volume} ${note.pages}\n出链：${note.outLinks.join("、")}\n入链：${note.inLinks.join("、")}\n\n${note.body}`,
          },
        ],
        structuredContent: {
          view: "note",
          noteId: note.id,
        },
      };
    }
  );

  // 5. Qiongtong Baojian 120 TiaoHou + Ditiansui Stem Lookup
  registerAppTool(
    server,
    "lookup_tiaohou",
    {
      title: "查询穷通宝鉴调候用神",
      description:
        "查询《穷通宝鉴》十天干×十二月令（120组）调候首选用神，并附《滴天髓》对应天干体象原诀。",
      inputSchema: {
        stem: z
          .enum(["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"])
          .describe("日主天干"),
        month: z
          .enum(["寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥", "子", "丑"])
          .describe("出生月令地支（寅=正月，卯=二月…丑=十二月）"),
      },
      _meta: {
        ui: { resourceUri: APP_URI },
      },
    },
    async ({ stem, month }) => {
      const advice = WIKI_DATA.tiaohou[stem]?.[month] ?? "未查到该月调候记录";
      const dts = WIKI_DATA.ditiansuiStems[stem];
      return {
        content: [
          {
            type: "text",
            text:
              `【${stem}日主 · 生于${month}月】\n` +
              `• 《穷通宝鉴》调候用神：${advice}\n` +
              (dts ? `• 《滴天髓》${stem}干原诀：${dts.poem}\n• 体象要点：${dts.note}` : ""),
          },
        ],
        structuredContent: {
          view: "tiaohou",
          stem,
          month,
          advice,
          ditiansui: dts,
        },
      };
    }
  );

  // 6. Zhongzhou Zi Wei Sihua & 14 Main Stars Lookup
  registerAppTool(
    server,
    "lookup_ziwei_sihua",
    {
      title: "查询中州派十干四化与十四正曜",
      description:
        "查询王亭之《中州派紫微斗数》十干四化（含戊/庚/壬干中州独门化科）及可选的十四正曜庙陷喜忌。",
      inputSchema: {
        stem: z
          .enum(["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"])
          .describe("生年干、大限宫干或流年天干"),
        star: z.string().optional().describe("可选：查询指定正曜（如 紫微、武曲、天相、破军）"),
      },
      _meta: {
        ui: { resourceUri: APP_URI },
      },
    },
    async ({ stem, star }) => {
      const entry = WIKI_DATA.zhongzhouSihua.find((x) => x.stem === stem)!;
      const starEntry = star
        ? WIKI_DATA.ziweiStars.find((s) => s.name === star.trim())
        : undefined;
      const lines = [
        `【${stem}干 · 中州派四化】口诀：${entry.verse}`,
        `• 化禄：${entry.lu} | 化权：${entry.quan} | 化科：${entry.ke} | 化忌：${entry.ji}`,
        `• 备注：${entry.note}`,
      ];
      if (starEntry) {
        lines.push(
          `\n【正曜：${starEntry.name}（${starEntry.group}·${starEntry.element}）】`,
          `• 化气：${starEntry.nature}`,
          `• 庙/陷：庙(${starEntry.miao}) / 陷(${starEntry.xian})`,
          `• 最喜：${starEntry.like}`,
          `• 最忌：${starEntry.avoid}`
        );
      }
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: {
          view: "ziwei",
          stem,
          sihua: entry,
          star: starEntry,
        },
      };
    }
  );

  // 7. App-only tools (hidden from model, called by the MCP App UI for fast on-demand data)
  registerAppTool(
    server,
    "app_get_bootstrap",
    {
      title: "Load graph and reference data",
      description: "Internal app-only tool returning compact graph nodes, edges, and lookup tables.",
      inputSchema: {},
      _meta: {
        ui: { visibility: ["app"] },
      },
    },
    async () => ({
      content: [{ type: "text", text: "ok" }],
      structuredContent: BOOTSTRAP_LITE,
    })
  );

  registerAppTool(
    server,
    "app_get_note",
    {
      title: "Load full wiki note for UI",
      description: "Internal app-only tool returning full note markdown body.",
      inputSchema: {
        id: z.string(),
      },
      _meta: {
        ui: { visibility: ["app"] },
      },
    },
    async ({ id }) => {
      const note = findNoteByQuery(id) ?? null;
      return {
        content: [{ type: "text", text: note ? note.title : "not found" }],
        structuredContent: { note },
      };
    }
  );

  return server;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // Standard Streamable HTTP MCP Endpoint (Stateless)
    if (url.pathname === "/mcp") {
      if (request.method === "GET") {
        return withCors(
          new Response(
            JSON.stringify({
              name: "mingli-wiki-mcp",
              version: "1.0.0",
              transport: "streamable-http",
              endpoint: "/mcp",
              webUi: "/",
              stats: WIKI_DATA.stats,
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json; charset=utf-8" },
            }
          )
        );
      }

      if (request.method === "POST") {
        try {
          const server = createMingliMcpServer();
          const transport = new WebStandardStreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
            enableJsonResponse: true,
          });
          await server.connect(transport);
          const response = await transport.handleRequest(request);
          return withCors(response);
        } catch (err) {
          console.error("MCP request error:", err);
          return withCors(
            new Response(
              JSON.stringify({
                jsonrpc: "2.0",
                error: { code: -32603, message: "Internal MCP Server Error" },
                id: null,
              }),
              {
                status: 500,
                headers: { "Content-Type": "application/json; charset=utf-8" },
              }
            )
          );
        }
      }

      return withCors(
        new Response("Method Not Allowed", {
          status: 405,
          headers: { Allow: "GET, POST, OPTIONS" },
        })
      );
    }

    // Standalone Browser Web App Home Page
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(APP_HTML, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    // Lightweight JSON APIs for Standalone Browser Mode
    if (url.pathname === "/api/bootstrap") {
      return withCors(
        new Response(JSON.stringify(BOOTSTRAP_LITE), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=300",
          },
        })
      );
    }

    if (url.pathname === "/api/note") {
      const id = url.searchParams.get("id") ?? "";
      const note = findNoteByQuery(id);
      if (!note) {
        return withCors(
          new Response(JSON.stringify({ error: "Note not found" }), {
            status: 404,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          })
        );
      }
      return withCors(
        new Response(JSON.stringify(note), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=300",
          },
        })
      );
    }

    if (url.pathname === "/health") {
      return withCors(
        new Response(
          JSON.stringify({ ok: true, stats: WIKI_DATA.stats }),
          {
            status: 200,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          }
        )
      );
    }

    return new Response("Not Found", { status: 404 });
  },
};
