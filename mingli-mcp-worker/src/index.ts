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
import {
  CITIES,
  type BirthInput,
  type CalendarType,
  type Gender,
  type SchoolMode,
  type ZiweiBoardType,
} from "./engine/astrology";
import {
  buildCompleteReading,
  buildMasterLlmPrompts,
  checkRandomDivinationBoundary,
  type FullReadingResult,
} from "./engine/advisor";
import {
  callLlmCompletion,
  type LlmConfigInput,
  type WorkerEnv,
} from "./engine/llm";
import {
  retrieveWikiForQuestion,
  type RetrievedWikiDoc,
} from "./engine/wiki-navigator";

const APP_URI = "ui://mingli/app.html";

const NOTE_MAP = new Map<string, WikiNote>(
  WIKI_DATA.notes.map((n) => [n.id, n])
);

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

function searchNotes(query: string, limit = 6) {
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

function buildMetaPayload(env: WorkerEnv) {
  return {
    version: "2.0.0",
    cities: CITIES.map((c) => c.name),
    hasServerInviteMode: Boolean(
      env.INVITE_CODE?.trim() &&
        (env.GEMINI_API_KEY?.trim() || env.SERVER_LLM_API_KEY?.trim())
    ),
    stats: WIKI_DATA.stats,
  };
}

function normalizeSchool(raw: unknown): SchoolMode {
  if (raw === "bazi" || raw === "ziwei" || raw === "combined") return raw;
  return "combined";
}

function parseBirthInput(raw: Record<string, unknown> | undefined): BirthInput {
  if (!raw || typeof raw !== "object") {
    throw new Error("请提供有效的出生日期信息。");
  }
  const calendar: CalendarType = raw.calendar === "lunar" ? "lunar" : "solar";
  const year = Number(raw.year);
  const month = Number(raw.month);
  const day = Number(raw.day);
  if (
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 2099 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31
  ) {
    throw new Error("出生年月日超出有效范围（支持 1900–2099 年），请检查后重试。");
  }

  let hour: number | null = null;
  let minute: number | null = null;
  if (raw.hour !== null && raw.hour !== undefined && raw.hour !== "") {
    const h = Number(raw.hour);
    if (!Number.isInteger(h) || h < 0 || h > 23) {
      throw new Error("出生小时须在 0–23 之间，或勾选“不知道具体出生时间”。");
    }
    hour = h;
    const m = raw.minute !== null && raw.minute !== undefined && raw.minute !== "" ? Number(raw.minute) : 0;
    minute = Number.isInteger(m) && m >= 0 && m <= 59 ? m : 0;
  }

  const gender: Gender = raw.gender === "female" ? "female" : "male";
  const city = typeof raw.city === "string" && raw.city.trim() ? raw.city.trim() : CITIES[0].name;
  const boardType: ZiweiBoardType =
    raw.boardType === "di" || raw.boardType === "ren" ? raw.boardType : "tian";

  let longitude: number | null = null;
  if (raw.longitude !== null && raw.longitude !== undefined && raw.longitude !== "") {
    const lng = Number(raw.longitude);
    if (Number.isFinite(lng) && lng >= -180 && lng <= 180) {
      longitude = lng;
    }
  }
  let tzOffset: number | null = null;
  if (raw.tzOffset !== null && raw.tzOffset !== undefined && raw.tzOffset !== "") {
    const tz = Number(raw.tzOffset);
    if (Number.isFinite(tz) && tz >= -12 && tz <= 14) {
      tzOffset = tz;
    }
  }

  return {
    calendar,
    year,
    month,
    day,
    isLeapMonth: Boolean(raw.isLeapMonth),
    hour,
    minute,
    gender,
    city,
    longitude,
    tzOffset,
    boardType,
  };
}

function safeComputeReading(birth: BirthInput, school: SchoolMode): FullReadingResult {
  try {
    return buildCompleteReading(birth, school);
  } catch (err) {
    // If user accidentally checked leap month on a non-leap lunar month, give a clear message
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `排盘日期校验未通过（请确认所选公历/农历日期是否存在，如闰月或大小月是否正确）：${msg}`
    );
  }
}

function formatReadingTextForMcp(reading: FullReadingResult, question?: string): string {
  const p = reading.bazi.pillars;
  const lines: string[] = [
    `# 个人命运决策报告（${reading.persona.archetype}）`,
    `• 校准时间：${reading.calibration.trueSolarYmdHm}（${reading.calibration.city}${reading.calibration.dstDeducted ? " · 已自动扣除夏令时1小时" : ""}）`,
    `• 子平八字：${p.year.gan}${p.year.zhi}年 ${p.month.gan}${p.month.zhi}月 ${p.day.gan}${p.day.zhi}日 ${p.time ? `${p.time.gan}${p.time.zhi}时` : "（时辰未知·三柱模式）"} | 格局：${reading.bazi.patternName}（${reading.bazi.strengthLevel}）| 喜用五行：${reading.bazi.favorableElements.join("、")}`,
  ];
  if (reading.ziwei) {
    const mingP = reading.ziwei.palaces[reading.ziwei.mingIndex];
    const eff = mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars;
    lines.push(
      `• 中州紫微：${reading.ziwei.wuXingJuName} | 命宫坐${mingP.branch}（${eff.map((s) => `${s.name}${s.brightness}${s.sihua ? "·" + s.sihua : ""}`).join("、")}${mingP.majorStars.length === 0 ? "·借对宫" : ""}）| 格局：${reading.ziwei.patterns.join("、") || "平实稳健局"}`
    );
  }
  lines.push(
    "",
    `## 今日专属运势（${reading.today.dateYmd} ${reading.today.weekday} · ${reading.today.dayGanZhi}日）`,
    `• 综合能量：${reading.today.score} 分【${reading.today.level}】`,
    `• 核心提要：${reading.today.masterTip}`,
    `• 今日宜：${reading.today.dos.join("、")} | 今日忌：${reading.today.donts.join("、")}`,
    "",
    `## 本周 7 日运势导航`,
    `• ${reading.weekly.summary}`,
    `• 红榜高光日：${reading.weekly.bestDays.map((d) => `${d.dateYmd}(${d.weekday} ${d.score}分)`).join("、")}`,
    ...(reading.weekly.cautionDays.length
      ? [`• 黑榜避坑日：${reading.weekly.cautionDays.map((d) => `${d.dateYmd}(${d.weekday} ${d.score}分)`).join("、")}`]
      : []),
    "",
    `## 幕后命中的经典原典法则`,
    ...reading.evidences.map((e, i) => `${i + 1}. 【${e.source}】${e.title}：${e.excerpt}`)
  );
  if (question) {
    const boundary = checkRandomDivinationBoundary(question);
    lines.push("", `## 针对用户具体提问：${question}`);
    if (boundary) {
      lines.push(boundary);
    } else {
      lines.push("请结合以上零幻觉排盘结果、流日飞星数据与召回的原典法则，以现代白话直给结论并给出 3 条可执行建议。");
    }
  }
  return lines.join("\n");
}

async function handleAskQuestion(
  birth: BirthInput,
  school: SchoolMode,
  question: string,
  history: { role: "user" | "assistant"; content: string }[],
  llm: LlmConfigInput | undefined,
  env: WorkerEnv
): Promise<{
  answer: string;
  modelUsed: string;
  isBoundaryNotice?: boolean;
  wikiNav?: {
    mode: "llm-wiki" | "fallback-graph";
    reason: string;
    docs: RetrievedWikiDoc[];
  };
}> {
  const cleanQ = question.trim();
  if (!cleanQ) {
    throw new Error("请输入你想咨询的具体问题。");
  }
  if (cleanQ.length > 1200) {
    throw new Error("问题描述过长（请控制在 1200 字以内）。");
  }

  const boundaryNotice = checkRandomDivinationBoundary(cleanQ);
  if (boundaryNotice) {
    return {
      answer: boundaryNotice,
      modelUsed: "命理边界提示",
      isBoundaryNotice: true,
    };
  }

  const reading = safeComputeReading(birth, school);
  const cleanHistory = Array.isArray(history)
    ? history
        .filter(
          (m) =>
            m &&
            (m.role === "user" || m.role === "assistant") &&
            typeof m.content === "string"
        )
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }))
    : [];

  // Step 1: Pure LLM Wiki Navigation (reads 66-note index, picks 3-4 notes + 1-hop [[WikiLinks]], with automatic fallback)
  const wikiRetrieval = await retrieveWikiForQuestion(
    reading,
    cleanQ,
    llm ?? {},
    env
  );

  // Step 2: Deep Synthesis with Full Selected Wiki Bodies + Natal/Annual/7-Day Charts
  const { systemPrompt, messages } = buildMasterLlmPrompts(
    reading,
    cleanQ,
    cleanHistory,
    wikiRetrieval
  );
  const res = await callLlmCompletion(systemPrompt, messages, llm ?? {}, env, {
    temperature: 0.65,
    maxTokens: 2400,
  });
  return {
    ...res,
    wikiNav: {
      mode: wikiRetrieval.mode,
      reason: wikiRetrieval.reason,
      docs: wikiRetrieval.docs,
    },
  };
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function createMingliMcpServer(env: WorkerEnv): McpServer {
  const server = new McpServer({
    name: "mingli-destiny-advisor",
    version: "2.0.0",
  });

  // 1. Self-contained Personal Destiny Advisor UI Resource
  registerAppResource(
    server,
    "知机 · 个人命运决策顾问",
    APP_URI,
    {
      description:
        "基于子平八字四大经典与王亭之中州派紫微斗数的个人专属每日运势、本周红黑榜与一事一断决策顾问",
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

  // 2. Main Interactive Entrypoint Tool (all fields optional so `{}` launch from sidebar works)
  registerAppTool(
    server,
    "open_destiny_advisor",
    {
      title: "打开个人命运决策顾问",
      description:
        "打开个人命运决策顾问面板（支持输入出生信息免 Key 即看今日专属运势、本周 7 日节奏红黑榜、事业财运婚恋择日一事一断，可选子平八字 / 中州派紫微 / 双轨合参）。",
      inputSchema: {
        year: z.number().int().min(1900).max(2099).optional().describe("出生年份，如 1995"),
        month: z.number().int().min(1).max(12).optional().describe("出生月份 1-12"),
        day: z.number().int().min(1).max(31).optional().describe("出生日 1-31"),
        calendar: z.enum(["solar", "lunar"]).optional().describe("历法：solar(公历，默认) 或 lunar(农历)"),
        isLeapMonth: z.boolean().optional().describe("农历是否为闰月"),
        hour: z.number().int().min(0).max(23).optional().describe("出生小时 0-23（未知可省略）"),
        minute: z.number().int().min(0).max(59).optional().describe("出生分钟 0-59"),
        gender: z.enum(["male", "female"]).optional().describe("性别：male(男) 或 female(女)"),
        city: z.string().optional().describe("出生城市（支持全国360+地级市、港澳台及24海外城市，如 深圳、洛阳、香港、台北、纽约）"),
        longitude: z.number().min(-180).max(180).optional().describe("可选：自定义出生地经度（东经正/西经负）"),
        tzOffset: z.number().min(-12).max(14).optional().describe("可选：自定义出生地标准时区（如北京时间 8，纽约 -5）"),
        school: z
          .enum(["combined", "bazi", "ziwei"])
          .optional()
          .describe("流派：combined(双轨合参，默认) / bazi(纯子平八字) / ziwei(纯中州派紫微)"),
        tab: z
          .enum(["fortune", "topics", "profile"])
          .optional()
          .describe("默认展示标签页：fortune(今日与本周运势) / topics(一事一断) / profile(本命画像)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: {
        ui: { resourceUri: APP_URI },
        "com.google.antigravity/ui": {
          entrypoints: [
            { type: "aux_pane", title: "知机 · 命运顾问" },
            { type: "global", title: "知机 · 命运顾问" },
          ],
        },
      },
    },
    async (args) => {
      const school = normalizeSchool(args.school);
      if (args.year && args.month && args.day) {
        const birth = parseBirthInput({
          calendar: args.calendar ?? "solar",
          year: args.year,
          month: args.month,
          day: args.day,
          isLeapMonth: args.isLeapMonth ?? false,
          hour: args.hour ?? null,
          minute: args.minute ?? 0,
          gender: args.gender ?? "male",
          city: args.city,
          longitude: args.longitude,
          tzOffset: args.tzOffset,
        });
        const reading = safeComputeReading(birth, school);
        return {
          content: [{ type: "text", text: formatReadingTextForMcp(reading) }],
          structuredContent: {
            view: args.tab ?? "fortune",
            birth,
            school,
            reading,
          },
        };
      }

      return {
        content: [
          {
            type: "text",
            text: "已打开【知机 · 个人命运决策顾问】。在面板中填入出生日期与出生地即可立即查看今日运势、本周红黑榜与五大决策锦囊。",
          },
        ],
        structuredContent: {
          view: args.tab ?? "fortune",
        },
      };
    }
  );

  // 3. Full Personal Destiny & Question Analysis Tool for AI Host Conversations
  registerAppTool(
    server,
    "analyze_personal_destiny",
    {
      title: "精算个人命盘、今日本周运势与一事一断",
      description:
        "根据用户出生年月日时、性别与出生地，自动完成真太阳时/夏令时校准、子平八字排盘、王亭之中州派紫微斗数十二宫排盘、今日与未来7日流日运势计算，并召回《穷通宝鉴》《滴天髓》《三命通会》《中州派讲义》原典依据，用于精准回答用户的运势或具体决策问题。",
      inputSchema: {
        year: z.number().int().min(1900).max(2099).describe("出生年份，如 1995"),
        month: z.number().int().min(1).max(12).describe("出生月份 1-12"),
        day: z.number().int().min(1).max(31).describe("出生日 1-31"),
        calendar: z.enum(["solar", "lunar"]).optional().describe("solar(公历，默认) 或 lunar(农历)"),
        isLeapMonth: z.boolean().optional().describe("农历是否闰月"),
        hour: z.number().int().min(0).max(23).optional().describe("出生小时 0-23（如不知具体时辰可不传，自动切换三柱八字模式）"),
        minute: z.number().int().min(0).max(59).optional().describe("出生分钟 0-59"),
        gender: z.enum(["male", "female"]).describe("性别：male(男) 或 female(女)"),
        city: z.string().optional().describe("出生城市（支持全国360+地级市、港澳台及海外城市，如 北京、深圳、洛阳、香港、台北、纽约）"),
        longitude: z.number().min(-180).max(180).optional().describe("可选：自定义出生地经度（东经正/西经负）"),
        tzOffset: z.number().min(-12).max(14).optional().describe("可选：自定义出生地标准时区（默认 8）"),
        school: z
          .enum(["combined", "bazi", "ziwei"])
          .optional()
          .describe("分析流派：combined(八字×中州紫微双轨合参，默认) / bazi(纯八字) / ziwei(纯中州紫微)"),
        question: z.string().optional().describe("用户想咨询的具体问题（如：最近适合跳槽吗？今年财运注意什么？）"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: {
        ui: { resourceUri: APP_URI },
      },
    },
    async (args) => {
      const school = normalizeSchool(args.school);
      const birth = parseBirthInput({
        calendar: args.calendar ?? "solar",
        year: args.year,
        month: args.month,
        day: args.day,
        isLeapMonth: args.isLeapMonth ?? false,
        hour: args.hour ?? null,
        minute: args.minute ?? 0,
        gender: args.gender,
        city: args.city,
        longitude: args.longitude,
        tzOffset: args.tzOffset,
      });
      const reading = safeComputeReading(birth, school);
      return {
        content: [
          {
            type: "text",
            text: formatReadingTextForMcp(reading, args.question),
          },
        ],
        structuredContent: {
          view: args.question ? "topics" : "fortune",
          birth,
          school,
          reading,
          question: args.question,
        },
      };
    }
  );

  // 4. Classical Knowledge Lookup Tools (kept for deep classical verification by AI hosts)
  server.registerTool(
    "lookup_tiaohou",
    {
      title: "查询穷通宝鉴调候用神与滴天髓原诀",
      description:
        "查询《穷通宝鉴》十天干×十二月令（120组）调候首选用神，并附《滴天髓》对应天干体象原诀。",
      inputSchema: {
        stem: z.enum(["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"]).describe("日主天干"),
        month: z
          .enum(["寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥", "子", "丑"])
          .describe("出生月令地支"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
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
      };
    }
  );

  server.registerTool(
    "lookup_ziwei_sihua",
    {
      title: "查询中州派十干四化与十四正曜",
      description:
        "查询王亭之《中州派紫微斗数》十干四化（含戊/庚/壬干中州独门化科）及十四正曜庙陷喜忌。",
      inputSchema: {
        stem: z.enum(["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"]).describe("天干"),
        star: z.string().optional().describe("可选：查询指定正曜（如 紫微、天机、武曲、破军）"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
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
          `• 化气：${starEntry.nature} | 庙(${starEntry.miao}) / 陷(${starEntry.xian})`,
          `• 最喜：${starEntry.like} | 最忌：${starEntry.avoid}`
        );
      }
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.registerTool(
    "search_mingli_wiki",
    {
      title: "检索幕后命理典籍知识库",
      description:
        "按关键词检索 71 篇传统命理 Wiki 典籍词条（《三命通会》《渊海子平》《滴天髓》《穷通宝鉴》《中州派紫微斗数》）。",
      inputSchema: {
        query: z.string().describe("检索关键词，如：伤官见官、弃命从格、借星安宫、中州派四化"),
        limit: z.number().int().min(1).max(12).optional(),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ query, limit }) => {
      const hits = searchNotes(query, limit ?? 5);
      const text =
        hits.length > 0
          ? hits
              .map(
                (n, i) =>
                  `${i + 1}. 《${n.title}》（id: ${n.id} | ${n.book} ${n.pages}）：${n.summary}\n${n.body.slice(0, 600)}\n关联双链：${n.outLinks.slice(0, 6).join("、") || "无"}`
              )
              .join("\n\n---\n\n")
          : `未检索到与“${query}”直接匹配的典籍词条。`;
      return { content: [{ type: "text", text }] };
    }
  );

  server.registerTool(
    "list_mingli_wiki_index",
    {
      title: "列出 LLM Wiki 71 篇命理典籍总目录",
      description:
        "列出全部 71 篇结构化命理经典 Wiki 词条目录（含 ID、流派分类、一句话摘要与双链数），用于 LLM Wiki 两步导航：先浏览目录选定 2～4 篇相关词条，再调用 read_mingli_wiki_note 精读全文并顺 [[双链]] 深挖。",
      inputSchema: {
        galaxy: z
          .enum(["all", "bazi", "ziwei", "bridge"])
          .optional()
          .describe("可选：按体系过滤，all(全部，默认) / bazi(子平八字) / ziwei(中州紫微) / bridge(跨体系对照)"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ galaxy }) => {
      const g = galaxy ?? "all";
      const list =
        g === "all"
          ? WIKI_DATA.notes
          : WIKI_DATA.notes.filter((n) => n.galaxy === g || (g === "ziwei" && n.galaxy === "bridge"));
      const lines = [
        `# 知机命理 LLM Wiki 总目录（共 ${list.length} 篇 / 知识图谱总计 ${WIKI_DATA.stats.edgeCount} 条双链）`,
        "用法：从下方挑选最契合命盘格局与提问主题的词条 ID，调用 read_mingli_wiki_note 读取完整原文与关联双链。",
        "",
        ...list.map(
          (n) =>
            `- **${n.id}** [${n.categoryLabel}/${n.galaxy}]（出链${n.outLinks.length}/入链${n.inLinks.length}）：${n.summary.slice(0, 80)}`
        ),
      ];
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.registerTool(
    "read_mingli_wiki_note",
    {
      title: "精读单篇命理 LLM Wiki 完整词条与双链",
      description:
        "按词条 ID、标题或别名读取单篇命理经典 Wiki 的完整 Markdown 正文、书目卷页溯源，以及出链(outLinks)/入链(inLinks) 知识图谱双链列表，支持顺藤摸瓜多跳查阅原典。",
      inputSchema: {
        id: z.string().describe("词条 ID、标题或别名（如：正官格、大运与小运、中州派星盘推断三大秘法）"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ id }) => {
      const note = findNoteByQuery(id);
      if (!note) {
        const suggestions = searchNotes(id, 5).map((n) => n.id);
        return {
          content: [
            {
              type: "text",
              text:
                `未找到词条「${id}」。` +
                (suggestions.length > 0
                  ? `你可能想找：${suggestions.join("、")}（也可先调用 list_mingli_wiki_index 查看全库目录）。`
                  : "请先调用 list_mingli_wiki_index 查看全部 71 篇词条 ID。"),
            },
          ],
        };
      }
      const citeMeta = [note.book, note.volume, note.pages].filter(Boolean).join(" · ");
      const text = [
        `# 《${note.title}》`,
        `• 词条 ID：${note.id} | 分类：${note.categoryLabel}（${note.galaxy}）`,
        citeMeta ? `• 典籍出处：${citeMeta}` : "",
        note.tags.length ? `• 标签：${note.tags.join("、")}` : "",
        "",
        note.body,
        "",
        "---",
        `• 知识图谱出链（本篇引用的关联词条，共 ${note.outLinks.length} 篇）：${note.outLinks.join("、") || "无"}`,
        `• 知识图谱入链（引用本篇的关联词条，共 ${note.inLinks.length} 篇）：${note.inLinks.join("、") || "无"}`,
      ]
        .filter((x) => x !== undefined)
        .join("\n");
      return { content: [{ type: "text", text }] };
    }
  );

  // 5. App-only tools (called seamlessly by the MCP App UI via callServerTool)
  registerAppTool(
    server,
    "app_get_meta",
    {
      title: "Get advisor metadata",
      description: "Internal app-only metadata endpoint.",
      inputSchema: {},
      _meta: { ui: { visibility: ["app"] } },
    },
    async () => ({
      content: [{ type: "text", text: "ok" }],
      structuredContent: buildMetaPayload(env),
    })
  );

  registerAppTool(
    server,
    "app_compute_reading",
    {
      title: "Compute deterministic personal reading",
      description: "Internal app-only chart and daily/weekly fortune calculator.",
      inputSchema: {
        birth: z.record(z.string(), z.unknown()),
        school: z.string().optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ birth, school }) => {
      const validBirth = parseBirthInput(birth);
      const validSchool = normalizeSchool(school);
      const reading = safeComputeReading(validBirth, validSchool);
      return {
        content: [{ type: "text", text: reading.persona.archetype }],
        structuredContent: { ok: true, reading },
      };
    }
  );

  registerAppTool(
    server,
    "app_ask_llm",
    {
      title: "Ask BYOK or Invite-Code LLM",
      description: "Internal app-only deep consultation gateway.",
      inputSchema: {
        birth: z.record(z.string(), z.unknown()),
        school: z.string().optional(),
        question: z.string(),
        history: z
          .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() }))
          .optional(),
        llm: z.record(z.string(), z.unknown()).optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ birth, school, question, history, llm }) => {
      const validBirth = parseBirthInput(birth);
      const validSchool = normalizeSchool(school);
      const res = await handleAskQuestion(
        validBirth,
        validSchool,
        question,
        history ?? [],
        llm as LlmConfigInput | undefined,
        env
      );
      return {
        content: [{ type: "text", text: res.answer }],
        structuredContent: { ok: true, ...res },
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

function jsonResponse(payload: unknown, status = 200, cacheSeconds = 0): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    ...CORS_HEADERS,
  };
  if (cacheSeconds > 0) {
    headers["Cache-Control"] = `public, max-age=${cacheSeconds}`;
  } else {
    headers["Cache-Control"] = "no-store";
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnv = {}): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // 1. Standard Streamable HTTP MCP Endpoint (Stateless)
    if (url.pathname === "/mcp") {
      if (request.method === "GET") {
        return jsonResponse({
          name: "mingli-destiny-advisor",
          version: "2.0.0",
          transport: "streamable-http",
          endpoint: "/mcp",
          webUi: "/",
          stats: WIKI_DATA.stats,
        });
      }

      if (request.method === "POST") {
        try {
          const server = createMingliMcpServer(env);
          const transport = new WebStandardStreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
            enableJsonResponse: true,
          });
          await server.connect(transport);
          const response = await transport.handleRequest(request);
          return withCors(response);
        } catch (err) {
          console.error("MCP request error:", err);
          return jsonResponse(
            {
              jsonrpc: "2.0",
              error: { code: -32603, message: "Internal MCP Server Error" },
              id: null,
            },
            500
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

    // 2. Standalone Browser Web App Home Page
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(APP_HTML, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=60",
        },
      });
    }

    // 3. Web App Metadata API
    if (url.pathname === "/api/meta" && request.method === "GET") {
      return jsonResponse(buildMetaPayload(env), 200, 120);
    }

    // 4. Zero-Key Deterministic Destiny Reading API (Natal + Today + Weekly + 5 Topics)
    if (url.pathname === "/api/reading" && request.method === "POST") {
      try {
        const body = (await request.json()) as {
          birth?: Record<string, unknown>;
          school?: unknown;
        };
        const birth = parseBirthInput(body.birth);
        const school = normalizeSchool(body.school);
        const reading = safeComputeReading(birth, school);
        return jsonResponse({ ok: true, reading });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "排盘请求解析失败";
        return jsonResponse({ ok: false, error: msg }, 400);
      }
    }

    // 5. Optional BYOK / Invite-Code AI Deep Question API
    if (url.pathname === "/api/ask" && request.method === "POST") {
      try {
        const body = (await request.json()) as {
          birth?: Record<string, unknown>;
          school?: unknown;
          question?: unknown;
          history?: { role: "user" | "assistant"; content: string }[];
          llm?: LlmConfigInput;
        };
        const birth = parseBirthInput(body.birth);
        const school = normalizeSchool(body.school);
        const question = typeof body.question === "string" ? body.question : "";
        const result = await handleAskQuestion(
          birth,
          school,
          question,
          body.history ?? [],
          body.llm,
          env
        );
        return jsonResponse({ ok: true, ...result });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "AI 深度推演请求失败";
        return jsonResponse({ ok: false, error: msg }, 400);
      }
    }

    if (url.pathname === "/health") {
      return jsonResponse({
        ok: true,
        version: "2.0.0",
        stats: WIKI_DATA.stats,
      });
    }

    return new Response("Not Found", { status: 404 });
  },
};
