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
import { INTAKE_HTML } from "./generated/intake-html";
import {
  CITIES,
  ZHONGZHOU_SIHUA,
  getTenGod,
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
import { lookupZhongzhouStarPalace } from "./engine/zhongzhou-star-palace";

const INTAKE_URI = "ui://mingli/intake-card.html";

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

function formatObjectiveChartForMcp(reading: FullReadingResult, question?: string): string {
  const cal = reading.calibration;
  const bz = reading.bazi;
  const p = bz.pillars;
  const boundaryNote =
    cal.boundaryHint === "head"
      ? " · 落入时头15分钟交界区（中州派可兼参地盘）"
      : cal.boundaryHint === "tail"
      ? " · 落入时尾15分钟交界区（中州派可兼参人盘）"
      : "";

  const lines: string[] = [
    `# 客观命盘精算数据（零幻觉确定性计算）`,
    `## 一、时空校准`,
    `• 出生地：${cal.city}（经度 ${cal.longitude >= 0 ? `${cal.longitude.toFixed(2)}°E` : `${Math.abs(cal.longitude).toFixed(2)}°W`}）`,
    `• 真太阳时：${cal.trueSolarYmdHm}（总校正 ${cal.offsetMinutes >= 0 ? "+" : ""}${cal.offsetMinutes} 分钟${cal.dstDeducted ? "，已自动扣除历史夏令时 1 小时" : ""}${boundaryNote}）`,
    `• 推演体系：${
      reading.effectiveSchool === "combined"
        ? "双轨合参（子平八字 × 中州派紫微）"
        : reading.effectiveSchool === "ziwei"
        ? "纯中州派紫微斗数"
        : "纯子平八字"
    }${reading.downgradeNotice ? `（注：时辰未知，自动启用三柱八字模式）` : ""}`,
  ];

  if (reading.effectiveSchool !== "ziwei") {
    const yearGan = reading.today.yearGanZhi[0];
    const yearTenGod = getTenGod(bz.dayMaster, yearGan);
    lines.push(
      "",
      `## 二、子平八字原局与岁运`,
      `• 年柱：${p.year.gan}${p.year.zhi}（十神：${p.year.tenGod}｜藏干：${p.year.hidden.join("、")}｜纳音：${p.year.nayin}）`,
      `• 月柱：${p.month.gan}${p.month.zhi}（十神：${p.month.tenGod}｜藏干：${p.month.hidden.join("、")}｜纳音：${p.month.nayin}）`,
      `• 日柱：${p.day.gan}${p.day.zhi}（日元：${bz.dayMaster}${bz.dayElement}·${bz.dayPolarity}｜藏干：${p.day.hidden.join("、")}｜纳音：${p.day.nayin}）`,
      p.time
        ? `• 时柱：${p.time.gan}${p.time.zhi}（十神：${p.time.tenGod}｜藏干：${p.time.hidden.join("、")}｜纳音：${p.time.nayin}）`
        : `• 时柱：时辰未知（三柱模式）`,
      `• 格局与旺衰：月令【${bz.patternName}】｜${bz.strengthLevel}（藏干加权五行分布：木${bz.elementScores["木"]} 火${bz.elementScores["火"]} 土${bz.elementScores["土"]} 金${bz.elementScores["金"]} 水${bz.elementScores["水"]}）｜空亡：${bz.kongWang.join("")}`,
      `• 扶抑喜用参考：喜【${bz.favorableElements.join("、")}】｜忌【${bz.avoidElements.join("、")}】（寒冬盛夏须兼参下方《穷通宝鉴》调候用神）`,
      `• 命带神煞：${bz.shensha.join("、") || "无特殊神煞"}`,
      `• 原局四柱合冲刑害：${bz.natalInteractions.join("；") || "原局干支平顺无明显刑冲"}`,
      `• 岁运引动原局：${bz.cycleInteractions.join("；") || "当前大运与流年未冲克原局核心宫位"}`,
      `• 大运序列（${bz.daYunStartAge}岁起运）：${bz.daYunList
        .map((d) => `${d.ganZhi}(${d.startAge}-${d.endAge}岁/${d.startYear}-${d.endYear})`)
        .join(" → ")}`,
      `• 当前大运：${
        bz.currentDaYun
          ? `${bz.currentDaYun.ganZhi}（${bz.currentDaYun.startAge}–${bz.currentDaYun.endAge}岁，${bz.currentDaYun.startYear}–${bz.currentDaYun.endYear}年，大运透${getTenGod(bz.dayMaster, bz.currentDaYun.ganZhi[0])}）`
          : "未上大运"
      }`,
      `• 今年流年：${reading.today.yearGanZhi}年（流年透${yearTenGod}）`
    );
  }

  if (reading.effectiveSchool !== "bazi" && reading.ziwei) {
    const zw = reading.ziwei;
    const boardLabel = zw.boardType === "di" ? "地盘" : zw.boardType === "ren" ? "人盘" : "天盘";
    const dl = zw.dynamicLayers;
    const fmtSh = (s: typeof dl.daXian.sihua) =>
      `${s.lu.star}禄(${s.lu.palace}[${s.lu.branch}])、${s.quan.star}权(${s.quan.palace}[${s.quan.branch}])、${s.ke.star}科(${s.ke.palace}[${s.ke.branch}])、${s.ji.star}忌(${s.ji.palace}[${s.ji.branch}])`;

    lines.push(
      "",
      `## 三、王亭之中州派紫微十二宫与三层飞星`,
      `• 基本盘面：${zw.wuXingJuName}｜${boardLabel}｜命宫坐${zw.mingBranch}｜身宫坐${zw.shenBranch}｜三方四正格局：${zw.patterns.join("、") || "平实稳健局"}`,
      `• 生年中州四化：${zw.yearSihua.lu}化禄、${zw.yearSihua.quan}化权、${zw.yearSihua.ke}化科、${zw.yearSihua.ji}化忌`,
      `• 当前十年大限（${dl.daXian.range[0]}-${dl.daXian.range[1]}岁 · 原局${dl.daXian.palaceName}[${dl.daXian.stem}${dl.daXian.branch}]）：`,
      `  - 大限四化：${fmtSh(dl.daXian.sihua)}`,
      `  - 大限流曜：运禄(${dl.daXian.liuYao.luCun})、运羊(${dl.daXian.liuYao.qingYang})、运陀(${dl.daXian.liuYao.tuoLuo})、运马(${dl.daXian.liuYao.tianMa})、运魁(${dl.daXian.liuYao.tianKui})、运钺(${dl.daXian.liuYao.tianYue})`,
      `• 今年流年（${dl.liuNian.yearGanZhi}年 · 虚岁${dl.nominalAge} · 太岁入原局${dl.liuNian.palaceName}[${dl.liuNian.branch}]）：`,
      `  - 流年四化：${fmtSh(dl.liuNian.sihua)}`,
      `  - 流年流曜：流禄(${dl.liuNian.liuYao.luCun})、流羊(${dl.liuNian.liuYao.qingYang})、流陀(${dl.liuNian.liuYao.tuoLuo})、流马(${dl.liuNian.liuYao.tianMa})、流魁(${dl.liuNian.liuYao.tianKui})、流钺(${dl.liuNian.liuYao.tianYue})`,
      ...(dl.overlapAlerts.length > 0
        ? [`• 中州派三层冲会叠象预警：`, ...dl.overlapAlerts.map((a) => `  - ${a}`)]
        : [`• 中州派三层冲会叠象：本年未触发双化忌同宫/对冲或羊陀夹忌等强警讯`]),
      `• 关键四宫三方四正展开（含空宫借星）：`,
      ...zw.keyPalaceSanFang.map(
        (sf) =>
          `  - 【${sf.palaceName}】本宫 ${sf.selfStars} ｜ 对宫 ${sf.oppositePalace} ｜ 三合 ${sf.trinePalaces.join(" + ")}`
      ),
      `• 完整十二宫盘面：`,
      ...zw.palaces.map((pal) => {
        const isEmpty = pal.majorStars.length === 0;
        const effMaj = isEmpty ? pal.borrowedMajorStars : pal.majorStars;
        const majStr =
          effMaj.map((s) => `${s.name}(${s.brightness}${s.sihua ? "·" + s.sihua : ""})`).join("、") +
          (isEmpty ? " [空宫借对宫]" : "");
        const auxAll = isEmpty
          ? [...pal.auxStars, ...pal.borrowedAuxStars.map((x) => `${x}(借)`)]
          : pal.auxStars;
        const shaAll = isEmpty
          ? [...pal.shaStars, ...pal.borrowedShaStars.map((x) => `${x}(借)`)]
          : pal.shaStars;
        return `  - ${pal.palaceName}${pal.isBodyPalace ? "·身" : ""}[${pal.stem}${pal.branch}｜${pal.daXianRange[0]}-${pal.daXianRange[1]}岁]：主星 ${majStr || "无"}${
          auxAll.length ? `｜辅佐：${auxAll.join("、")}` : ""
        }${shaAll.length ? `｜煞曜：${shaAll.join("、")}` : ""}`;
      })
    );
  }

  lines.push(
    "",
    `## 四、今年 12 个节气流月精算表（★为当前流月）`,
    ...reading.annualMonths.map(
      (m) =>
        `${m.isCurrent ? "★" : "•"} 第${m.monthIndex}月（${m.jieQiName} ${m.solarRange}）：${m.monthGanZhi}月（八字透${m.baziTenGod}｜${m.baziNote}）${
          m.ziweiPalace ? `｜紫微流月入${m.ziweiPalace}（${m.ziweiSihuaBrief}）` : ""
        }`
    ),
    "",
    `## 五、近 7 日客观历法流日（${reading.today.dateYmd} 起）`,
    ...reading.weekly.days.map(
      (d) =>
        `• ${d.dateYmd}（${d.weekday} · ${d.lunarStr}）：流日【${d.dayGanZhi}】（八字透${d.baziTenGod}${
          d.baziInteractions.length ? `，${d.baziInteractions.join("、")}` : ""
        }）${
          d.ziweiFlow
            ? `｜紫微流日入本命【${d.ziweiFlow.liuRiOriginalPalace.endsWith("宫") ? d.ziweiFlow.liuRiOriginalPalace : `${d.ziweiFlow.liuRiOriginalPalace}宫`}】，流日四化：${d.ziweiFlow.liuRiSihua.lu}禄/${d.ziweiFlow.liuRiSihua.ji}忌`
            : ""
        }`
    )
  );

  // Core classical anchor excerpts (Tiaohou + Ditiansui + Zhongzhou Star-Palace precision notes)
  const th = WIKI_DATA.tiaohou[bz.dayMaster]?.[bz.monthBranch];
  const dts = WIKI_DATA.ditiansuiStems[bz.dayMaster];
  lines.push("", `## 六、基石原典与中州星系落宫精断`);
  if (reading.effectiveSchool !== "ziwei") {
    if (th) lines.push(`• 《穷通宝鉴》（${bz.dayMaster}日主生于${bz.monthBranch}月）：${th}`);
    if (dts) lines.push(`• 《滴天髓》（${bz.dayMaster}干原诀）：${dts.poem} —— ${dts.note}`);
  }
  if (reading.ziweiPalaceNotes.length > 0) {
    for (const note of reading.ziweiPalaceNotes) {
      lines.push(
        `• 【中州派 · ${note.palaceName}（${note.starsLabel}）】${note.coreRule}${
          note.dynamicModifier ? `［盘面注：${note.dynamicModifier}］` : ""
        }`
      );
    }
  }

  lines.push("", `## 七、下一步 LLM Wiki 翻阅指引`);
  if (question) {
    const boundary = checkRandomDivinationBoundary(question);
    lines.push(`• 用户具体提问：${question}`);
    if (boundary) {
      lines.push(`• 边界提示：${boundary}`);
    } else {
      lines.push(
        `• 请勿仅凭常识泛泛而谈：请立即调用 list_mingli_wiki_index 查看 71 篇原典目录，再调用 read_mingli_wiki_note 精读 2～4 篇最契合上述命盘格局与用户问题的完整原典（必要时顺 [[双链]] 追查），然后围绕用户问题用现代白话直给结论、核心时机与 3 条现实建议，并在末尾注明援引书目卷页。`
      );
    }
  } else {
    lines.push(
      `• 用户尚未指定具体问题：请先调用 list_mingli_wiki_index / read_mingli_wiki_note 查阅 1～2 篇命盘核心格局原典，用简明现代语言与用户核对性格/当前岁运大势，并引导用户提出具体想咨询的问题（如事业跳槽、财运避坑、感情正缘、择日决策）。`
    );
  }
  lines.push(`• *(如需查看完整可视化回字命盘与七日节律网页版，可访问 https://lucas.9804086.xyz )*`);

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

const MCP_SERVER_INSTRUCTIONS = `你已接入【知机 · 零幻觉命理排盘引擎 × 71 篇 LLM Wiki 经典知识库】（涵盖《三命通会》《渊海子平》《滴天髓》《穷通宝鉴》与香港王亭之《中州派紫微斗数》，含 773 条词条双链）。

标准推演工作流：
1. 若用户提出算命/运势/命理决策咨询，但尚未提供生辰信息（出生时间、性别、出生城市），可调用 open_birth_input 展示极简宣纸生辰录入卡，并用简短文字引导用户告知：① 出生时间（公历或农历年月日时分，未知时辰亦可）② 性别 ③ 出生城市 ④ 最想咨询的具体问题。
2. 一旦拿到用户生辰，不要再调用 open_birth_input，严禁自行心算排盘——直接调用 cast_natal_chart 获取纯客观的零幻觉命盘与流日数据（纯文本输出，无多余 UI）。
3. 拿到命盘后，结合用户的特定问题调用 list_mingli_wiki_index 浏览 71 篇典籍目录，再调用 read_mingli_wiki_note 精读 2～4 篇核心原典正文（必要时顺 outLinks/inLinks [[双链]] 多跳查阅），最后用现代白话直给结论、核心时机、3 条可执行建议，并注明实际援引的典籍卷页。`;

function createMingliMcpServer(_env: WorkerEnv): McpServer {
  const server = new McpServer(
    {
      name: "mingli-destiny-advisor",
      version: "2.1.0",
    },
    {
      instructions: MCP_SERVER_INSTRUCTIONS,
    }
  );

  // 1. Lightweight Xuan-Paper Birth Intake Card UI Resource (~35 KB, zero 100vh)
  registerAppResource(
    server,
    "知机 · 生辰命帖录入卡",
    INTAKE_URI,
    {
      description:
        "宣纸乌丝栏风格的极简生辰录入与提问引导卡（出生时间、性别、391城出生地、想问何事），提交后将结构化生辰发回对话由 AI 排盘并查阅 LLM Wiki。",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: INTAKE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: INTAKE_HTML,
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

  // 2. Minimal Birth Intake Card Tool (ONLY tool with UI; called when birth info is missing)
  registerAppTool(
    server,
    "open_birth_input",
    {
      title: "打开极简生辰录入卡",
      description:
        "仅当用户想算命/看运势但尚未提供生辰信息（或希望通过表单填写/修改出生时间、性别、出生地与具体问题）时调用。展示轻量化宣纸生辰命帖卡片；若用户已在对话中给出了完整生辰，请直接调用 cast_natal_chart 而不要调用本工具。",
      inputSchema: {
        year: z.number().int().min(1900).max(2099).optional().describe("可选预填：出生年份"),
        month: z.number().int().min(1).max(12).optional().describe("可选预填：出生月份"),
        day: z.number().int().min(1).max(31).optional().describe("可选预填：出生日"),
        calendar: z.enum(["solar", "lunar"]).optional().describe("可选预填：solar(公历) 或 lunar(农历)"),
        hour: z.number().int().min(0).max(23).optional().describe("可选预填：出生小时"),
        minute: z.number().int().min(0).max(59).optional().describe("可选预填：出生分钟"),
        gender: z.enum(["male", "female"]).optional().describe("可选预填：性别"),
        city: z.string().optional().describe("可选预填：出生城市"),
        school: z.enum(["combined", "bazi", "ziwei"]).optional().describe("可选预填：分析体系"),
        question: z.string().optional().describe("可选预填：用户想咨询的具体问题"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: {
        ui: { resourceUri: INTAKE_URI },
        "com.google.antigravity/ui": {
          entrypoints: [{ type: "aux_pane", title: "知机 · 生辰录入" }],
        },
      },
    },
    async (args) => ({
      content: [
        {
          type: "text",
          text:
            "已展示【知机 · 生辰命帖】极简录入卡。也可以直接在对话框里告诉我你的：\n" +
            "1. 出生时间（公历或农历年月日、几点几分；不知具体时辰也可）\n" +
            "2. 性别（男 / 女）\n" +
            "3. 出生城市（用于真太阳时与历史夏令时校准）\n" +
            "4. 你当前最想咨询的具体问题（例如：事业换工作、财运避坑、感情正缘或近期择日）",
        },
      ],
      structuredContent: args,
    })
  );

  // 3. Pure-Data Deterministic Natal & Transit Chart Calculator (ZERO UI!)
  server.registerTool(
    "cast_natal_chart",
    {
      title: "零幻觉精算生辰命盘（纯数据）",
      description:
        "根据用户出生时间、性别与出生地，执行真太阳时与历史夏令时校准，输出纯粹客观的四柱八字（含藏干/十神/格局/强弱/喜忌/神煞/完整大运/流年）、王亭之中州派紫微十二宫（含独门四化/借星安宫/大限/流年太岁宫）与近 7 日干支飞星，以及《穷通宝鉴》调候与《滴天髓》十干原诀。纯数据返回（不弹 UI），供模型结合 list_mingli_wiki_index / read_mingli_wiki_note 深度推演用户特定问题。",
      inputSchema: {
        year: z.number().int().min(1900).max(2099).describe("出生年份，如 1995"),
        month: z.number().int().min(1).max(12).describe("出生月份 1-12"),
        day: z.number().int().min(1).max(31).describe("出生日 1-31"),
        calendar: z.enum(["solar", "lunar"]).optional().describe("solar(公历，默认) 或 lunar(农历)"),
        isLeapMonth: z.boolean().optional().describe("农历是否闰月"),
        hour: z.number().int().min(0).max(23).optional().describe("出生小时 0-23（如不知时辰可省略，自动切换三柱模式）"),
        minute: z.number().int().min(0).max(59).optional().describe("出生分钟 0-59"),
        gender: z.enum(["male", "female"]).describe("性别：male(男) 或 female(女)"),
        city: z.string().optional().describe("出生城市（支持全国360+地级市、港澳台及24海外城市，如 深圳、洛阳、香港、台北、纽约）"),
        longitude: z.number().min(-180).max(180).optional().describe("可选：自定义出生地经度（东经正/西经负）"),
        tzOffset: z.number().min(-12).max(14).optional().describe("可选：自定义出生地标准时区（默认 8）"),
        boardType: z.enum(["tian", "di", "ren"]).optional().describe("可选：中州派紫微天盘(默认)/地盘/人盘"),
        school: z
          .enum(["combined", "bazi", "ziwei"])
          .optional()
          .describe("分析流派：combined(八字×中州紫微双轨合参，默认) / bazi(纯八字) / ziwei(纯中州紫微)"),
        question: z.string().optional().describe("用户想咨询的具体问题（用于边界校验与后续翻阅提示）"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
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
        boardType: args.boardType,
      });
      const reading = safeComputeReading(birth, school);
      return {
        content: [
          {
            type: "text",
            text: formatObjectiveChartForMcp(reading, args.question),
          },
        ],
      };
    }
  );

  // 4. LLM Wiki Navigation Tools (Index + Full Read with [[WikiLinks]] + Keyword Search + Classic Tables)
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

  server.registerTool(
    "search_mingli_wiki",
    {
      title: "关键词检索命理 LLM Wiki 典籍",
      description:
        "按关键词快速检索 71 篇传统命理 Wiki 典籍词条（《三命通会》《渊海子平》《滴天髓》《穷通宝鉴》《中州派紫微斗数》），返回匹配词条 ID、摘要、节选与双链，便于再调用 read_mingli_wiki_note 精读全文。",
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
    "lookup_classic_tables",
    {
      title: "速查穷通调候、滴天髓十干与中州四化/正曜表",
      description:
        "单点精准速查：①《穷通宝鉴》十干×十二月令调候首选用神 +《滴天髓》十干体象原诀；② 王亭之《中州派紫微斗数》十干独门四化与十四正曜庙陷喜忌。",
      inputSchema: {
        stem: z
          .enum(["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"])
          .optional()
          .describe("可选：天干（用于查穷通调候、滴天髓原诀或中州十干四化）"),
        month: z
          .enum(["寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥", "子", "丑"])
          .optional()
          .describe("可选：月令地支（配 stem 查《穷通宝鉴》120 组调候）"),
        star: z
          .string()
          .optional()
          .describe("可选：紫微十四正曜名（如 紫微、天机、武曲、破军、贪狼）"),
        palace: z
          .enum(["命宫", "事业", "财帛", "夫妻"])
          .optional()
          .describe("可选：配 star 精准查询该正曜落入指定宫位的中州派细断"),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ stem, month, star, palace }) => {
      const blocks: string[] = [];
      if (stem && month) {
        const advice = WIKI_DATA.tiaohou[stem]?.[month] ?? "未查到该月调候记录";
        blocks.push(`【《穷通宝鉴》${stem}日主 · 生于${month}月调候】\n${advice}`);
      }
      if (stem) {
        const dts = WIKI_DATA.ditiansuiStems[stem];
        if (dts) {
          blocks.push(`【《滴天髓》${stem}干原诀】\n${dts.poem}\n• 体象要点：${dts.note}`);
        }
        const sh = WIKI_DATA.zhongzhouSihua.find((x) => x.stem === stem);
        if (sh) {
          blocks.push(
            `【王亭之中州派 · ${stem}干四化】口诀：${sh.verse}\n` +
              `• 化禄：${sh.lu}｜化权：${sh.quan}｜化科：${sh.ke}｜化忌：${sh.ji}\n` +
              `• 备注：${sh.note}`
          );
        }
      }
      if (star) {
        const st = WIKI_DATA.ziweiStars.find((s) => s.name === star.trim());
        if (st) {
          blocks.push(
            `【紫微正曜：${st.name}（${st.group} · ${st.element}）】\n` +
              `• 化气：${st.nature}｜庙(${st.miao}) / 陷(${st.xian})\n` +
              `• 最喜：${st.like}｜最忌：${st.avoid}`
          );
        }
        const palNote = lookupZhongzhouStarPalace(star, palace);
        if (palNote) blocks.push(palNote);
      }
      return {
        content: [
          {
            type: "text",
            text:
              blocks.length > 0
                ? blocks.join("\n\n")
                : "请至少传入 stem（天干）、month（月令）或 star（紫微正曜）之一进行查询。",
          },
        ],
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
