import { WIKI_DATA, type WikiNote } from "../generated/wiki-data";
import type { FullReadingResult } from "./advisor";
import type { SchoolMode } from "./astrology";
import { callLlmCompletion, type LlmConfigInput, type WorkerEnv } from "./llm";

export interface RetrievedWikiDoc {
  id: string;
  title: string;
  book: string;
  volume: string;
  pages: string;
  role: "primary" | "linked";
  via: string;
}

export interface WikiRetrievalResult {
  mode: "llm-wiki" | "fallback-graph";
  reason: string;
  docs: RetrievedWikiDoc[];
  promptBlock: string;
}

// Pure table-of-contents pages & the 120-row tiaohou matrix (already deterministically queried)
const EXCLUDED_CATALOG_IDS = new Set<string>([
  "三命通会总览",
  "第一部：八字神煞总览",
  "第二部：吉凶推断总览",
  "第三部：论命精要总览",
  "穷通宝鉴十干十二月调候总表",
]);

const NOTE_BY_ID = new Map<string, WikiNote>(WIKI_DATA.notes.map((n) => [n.id, n]));

function isEligibleForSchool(note: WikiNote, school: SchoolMode): boolean {
  if (EXCLUDED_CATALOG_IDS.has(note.id)) return false;
  if (school === "bazi") return note.galaxy === "bazi";
  if (school === "ziwei") return note.galaxy === "ziwei";
  return true; // combined: bazi + ziwei + bridge
}

export function getEligibleNotes(school: SchoolMode): WikiNote[] {
  return WIKI_DATA.notes.filter((n) => isEligibleForSchool(n, school));
}

function buildCompactChartSnapshot(reading: FullReadingResult): string {
  const p = reading.bazi.pillars;
  const parts: string[] = [
    `流派：${
      reading.effectiveSchool === "combined"
        ? "八字×中州紫微双轨合参"
        : reading.effectiveSchool === "ziwei"
        ? "纯中州派紫微斗数"
        : "纯子平八字"
    }`,
    `八字：${p.year.gan}${p.year.zhi}年 ${p.month.gan}${p.month.zhi}月 ${p.day.gan}${p.day.zhi}日 ${
      p.time ? `${p.time.gan}${p.time.zhi}时` : "(三柱)"
    } | 日主${reading.bazi.dayMaster}${reading.bazi.dayElement} | ${reading.bazi.patternName}（${
      reading.bazi.strengthLevel
    }） | 喜用${reading.bazi.favorableElements.join("、")} | 神煞：${
      reading.bazi.shensha.join("、") || "无"
    } | 大运：${reading.bazi.currentDaYun?.ganZhi ?? "未上运"} | 流年：${reading.today.yearGanZhi}年`,
  ];

  if (reading.ziwei) {
    const pickPal = (name: string) => {
      const pal = reading.ziwei!.palaces.find((x) => x.palaceName === name);
      if (!pal) return "";
      const isEmpty = pal.majorStars.length === 0;
      const ms = isEmpty ? pal.borrowedMajorStars : pal.majorStars;
      const str =
        ms.map((s) => `${s.name}${s.sihua ? "(" + s.sihua + ")" : ""}`).join("、") +
        (isEmpty ? "[借]" : "");
      return `${name}:${str || "空"}`;
    };
    parts.push(
      `紫微（${reading.ziwei.wuXingJuName}）：${["命宫", "事业", "财帛", "夫妻", "福德"]
        .map(pickPal)
        .filter(Boolean)
        .join(" | ")} | 格局：${reading.ziwei.patterns.join("、") || "常规"}`
    );
  }
  return parts.join("\n");
}

function buildWikiCatalogText(notes: WikiNote[]): string {
  return notes
    .map((n) => {
      const shortSum = n.summary.slice(0, 68).replace(/\s+/g, " ");
      const tags = n.tags.slice(0, 3).join("/");
      return `- ${n.id} [${n.categoryLabel}] ${shortSum}${tags ? `（${tags}）` : ""}`;
    })
    .join("\n");
}

function resolveNoteIdFuzzy(rawId: string, eligible: WikiNote[]): WikiNote | undefined {
  const clean = rawId.trim().replace(/^[《「【\[]+|[》」】\]]+$/g, "");
  if (!clean) return undefined;
  const eligibleIds = new Set(eligible.map((n) => n.id));
  if (eligibleIds.has(clean)) return NOTE_BY_ID.get(clean);

  const lower = clean.toLowerCase();
  return eligible.find(
    (n) =>
      n.title.toLowerCase() === lower ||
      n.aliases.some((a) => a.toLowerCase() === lower) ||
      n.id.toLowerCase().includes(lower) ||
      lower.includes(n.id.toLowerCase())
  );
}

function parseNavigatorResponse(
  rawText: string,
  eligible: WikiNote[]
): { notes: WikiNote[]; reason: string } | null {
  const stripped = rawText
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();

  let parsed: { noteIds?: unknown; reason?: unknown } | null = null;
  const objMatch = stripped.match(/\{[\s\S]*\}/);
  if (objMatch) {
    try {
      parsed = JSON.parse(objMatch[0]) as { noteIds?: unknown; reason?: unknown };
    } catch {
      parsed = null;
    }
  }

  let candidateIds: string[] = [];
  let reason = "";
  if (parsed && Array.isArray(parsed.noteIds)) {
    candidateIds = parsed.noteIds.filter((x): x is string => typeof x === "string");
    if (typeof parsed.reason === "string") {
      reason = parsed.reason.trim().slice(0, 80);
    }
  } else {
    // Fallback text extraction if model returned an array or bullet list
    const arrMatch = stripped.match(/\[[\s\S]*?\]/);
    if (arrMatch) {
      try {
        const arr = JSON.parse(arrMatch[0]);
        if (Array.isArray(arr)) {
          candidateIds = arr.filter((x): x is string => typeof x === "string");
        }
      } catch {
        // ignore
      }
    }
    if (candidateIds.length === 0) {
      for (const n of eligible) {
        if (stripped.includes(n.id)) candidateIds.push(n.id);
      }
    }
  }

  const resolved: WikiNote[] = [];
  const seen = new Set<string>();
  for (const cid of candidateIds) {
    const hit = resolveNoteIdFuzzy(cid, eligible);
    if (hit && !seen.has(hit.id)) {
      seen.add(hit.id);
      resolved.push(hit);
      if (resolved.length >= 4) break;
    }
  }

  if (resolved.length === 0) return null;
  return {
    notes: resolved,
    reason: reason || "已由大模型按命盘特征与问题意图自主挑选原典词条",
  };
}

// ---- Deterministic Fallback Graph Selector (路线 2 自动兜底) ----
const INTENT_ANCHORS: { pattern: RegExp; noteIds: string[] }[] = [
  {
    pattern: /工作|跳槽|事业|升职|创业|离职|行业|职场|转行|老板|官/,
    noteIds: [
      "正官格",
      "偏官（七煞）格与官煞去留",
      "大运与小运",
      "太岁流年与进交退伏",
      "十干禄、驿马与金舆",
      "紫微大限、流年与流曜飞动推断法",
      "中州派星盘推断三大秘法",
    ],
  },
  {
    pattern: /钱|财|投资|理财|破财|收入|赚钱|搞钱|副业|合伙|买房|股票/,
    noteIds: [
      "正财格与偏财格",
      "食神格与伤官格",
      "杂气格与墓运",
      "建禄格与阳刃格",
      "天府星系八正曜（府阴贪巨相梁杀破）",
      "中州派十干四化与辅佐煞杂曜",
    ],
  },
  {
    pattern: /感情|伴侣|正缘|结婚|婚姻|恋爱|桃花|分手|对象|夫妻|相处/,
    noteIds: [
      "六亲推论（父母兄弟妻财子息）",
      "咸池桃花与孤辰寡宿",
      "女命与小儿论断",
      "紫微十二宫与形性鉴别法",
      "中州派十干四化与辅佐煞杂曜",
    ],
  },
  {
    pattern: /谈判|签约|择日|哪天|本周|一周|面试|出行|搬家|合作/,
    noteIds: [
      "地支六合与三合",
      "地支三刑六害与相冲",
      "太岁流年与进交退伏",
      "十干禄、驿马与金舆",
      "紫微大限、流年与流曜飞动推断法",
    ],
  },
  {
    pattern: /健康|生病|身体|睡眠|情绪|压力|内耗|焦虑|性格/,
    noteIds: [
      "疾病脏腑与寿夭推断",
      "性情相貌与五行五常",
      "滴天髓气象格局与体用精神",
      "紫微十二宫与形性鉴别法",
    ],
  },
];

export function selectWikiNotesFallback(
  reading: FullReadingResult,
  question: string,
  eligible: WikiNote[]
): { notes: WikiNote[]; reason: string } {
  const scores = new Map<string, number>();
  const addScore = (id: string, delta: number) => {
    scores.set(id, (scores.get(id) ?? 0) + delta);
  };

  const eligibleSet = new Set(eligible.map((n) => n.id));
  const q = question.trim();

  // 1. Chart-driven seeds
  for (const n of eligible) {
    if (
      n.category.startsWith("04-") &&
      (reading.bazi.patternName.includes(n.title.slice(0, 2)) ||
        n.title.includes(reading.bazi.patternName.replace("杂气", "")))
    ) {
      addScore(n.id, 38);
    }
    for (const ss of reading.bazi.shensha) {
      const key = ss.slice(0, 2);
      if (n.title.includes(key) || n.aliases.some((a) => a.includes(key))) {
        addScore(n.id, 18);
      }
    }
  }

  if (reading.ziwei && reading.effectiveSchool !== "bazi") {
    const mingP = reading.ziwei.palaces[reading.ziwei.mingIndex];
    const eff = mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars;
    const ziweiGroup = ["紫微", "天机", "太阳", "武曲", "天同", "廉贞"];
    const hasZiweiGroup = eff.some((s) => ziweiGroup.includes(s.name));
    addScore(
      hasZiweiGroup
        ? "紫微星系六正曜（紫机阳武同廉）"
        : "天府星系八正曜（府阴贪巨相梁杀破）",
      30
    );
    if (mingP.majorStars.length === 0 || reading.ziwei.patterns.length > 0) {
      addScore("中州派星盘推断三大秘法", 24);
    }
    addScore("中州派十干四化与辅佐煞杂曜", 20);
  }

  // 2. Question intent anchors (lead anchors get stronger boost so question focus wins)
  for (const rule of INTENT_ANCHORS) {
    if (rule.pattern.test(q)) {
      rule.noteIds.forEach((nid, idx) => {
        if (eligibleSet.has(nid)) addScore(nid, idx < 2 ? 40 : 24);
      });
    }
  }

  // 3. Direct lexical overlap with question
  const qLower = q.toLowerCase();
  for (const n of eligible) {
    if (qLower.includes(n.title.toLowerCase())) addScore(n.id, 45);
    for (const a of n.aliases) {
      if (a.length >= 2 && qLower.includes(a.toLowerCase())) addScore(n.id, 30);
    }
    for (const t of n.tags) {
      if (t.length >= 2 && qLower.includes(t.toLowerCase())) addScore(n.id, 18);
    }
  }

  // Ensure balanced picks in combined mode
  const ranked = [...eligible].sort(
    (a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0)
  );

  const picked: WikiNote[] = [];
  if (reading.effectiveSchool === "combined" && reading.ziwei) {
    const baziTop = ranked.filter((n) => n.galaxy === "bazi").slice(0, 2);
    const zwTop = ranked.filter((n) => n.galaxy === "ziwei" || n.galaxy === "bridge").slice(0, 2);
    picked.push(...baziTop, ...zwTop);
  } else {
    picked.push(...ranked.slice(0, 4));
  }

  return {
    notes: picked.slice(0, 4),
    reason: "按命盘格局特征与问题关键词自动匹配核心原典词条",
  };
}

// ---- 1-Hop [[WikiLink]] Graph Expansion across the 773 edges ----
function expandOneHopLinks(
  primaryNotes: WikiNote[],
  eligible: WikiNote[],
  question: string,
  maxLinked = 2
): { note: WikiNote; via: string }[] {
  const eligibleMap = new Map(eligible.map((n) => [n.id, n]));
  const primarySet = new Set(primaryNotes.map((n) => n.id));
  const candidateScores = new Map<string, { score: number; sources: string[] }>();

  for (const src of primaryNotes) {
    const srcDeg = Math.max(1, src.outLinks.length + src.inLinks.length);
    const neighbors = new Set([...src.outLinks, ...src.inLinks]);
    for (const nid of neighbors) {
      if (primarySet.has(nid)) continue;
      const target = eligibleMap.get(nid);
      if (!target) continue;
      // Penalize high-degree hub/overview pages
      const tgtDeg = Math.max(1, target.outLinks.length + target.inLinks.length);
      let weight = 10 / Math.sqrt(srcDeg * tgtDeg);
      if (target.category.startsWith("00-")) weight *= 0.25;
      // Slight lexical relevance boost if question mentions target tags/aliases
      if (
        target.tags.some((t) => t.length >= 2 && question.includes(t)) ||
        target.aliases.some((a) => a.length >= 2 && question.includes(a))
      ) {
        weight += 1.5;
      }

      const prev = candidateScores.get(nid) ?? { score: 0, sources: [] };
      prev.score += weight;
      if (!prev.sources.includes(src.title)) prev.sources.push(src.title);
      candidateScores.set(nid, prev);
    }
  }

  return [...candidateScores.entries()]
    .sort((a, b) => {
      // Favor notes corroborated by >=2 primary notes, then higher degree-normalized score
      const multiDiff = (b[1].sources.length > 1 ? 1 : 0) - (a[1].sources.length > 1 ? 1 : 0);
      if (multiDiff !== 0) return multiDiff;
      return b[1].score - a[1].score;
    })
    .slice(0, maxLinked)
    .map(([id, info]) => ({
      note: eligibleMap.get(id)!,
      via: `由《${info.sources.slice(0, 2).join("》《")}》[[双链]]关联`,
    }));
}

// ---- Section-Aware Context Packing (keep total Wiki context <= ~4,800 chars) ----
function extractRelevantBody(
  note: WikiNote,
  keywords: string[],
  maxChars: number
): string {
  const cleanBody = note.body
    .replace(/\[\[([^\]|]+?)(?:\\)?\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .trim();

  if (cleanBody.length <= maxChars) return cleanBody;

  const sections = cleanBody.split(/\n(?=## )/);
  const intro = sections[0] ?? "";
  const rest = sections.slice(1).filter((s) => !s.startsWith("## 关联条目"));

  const scored = rest.map((sec, idx) => {
    let score = 0;
    for (const kw of keywords) {
      if (kw.length >= 2 && sec.includes(kw)) score += 3;
    }
    // Slight preference for earlier core sections when tied
    score += Math.max(0, 3 - idx * 0.4);
    return { sec, idx, score };
  });

  scored.sort((a, b) => b.score - a.score);

  let out = intro.slice(0, Math.min(intro.length, 320));
  const chosen: { sec: string; idx: number }[] = [];
  for (const item of scored) {
    if (out.length + item.sec.length + 2 <= maxChars) {
      chosen.push({ sec: item.sec, idx: item.idx });
      out += "\n\n" + item.sec;
    } else if (chosen.length === 0) {
      const remain = Math.max(240, maxChars - out.length - 20);
      chosen.push({ sec: item.sec.slice(0, remain) + "…", idx: item.idx });
      break;
    }
  }

  chosen.sort((a, b) => a.idx - b.idx);
  return [intro.slice(0, Math.min(intro.length, 320)), ...chosen.map((c) => c.sec)]
    .join("\n\n")
    .slice(0, maxChars);
}

function buildSectionKeywords(reading: FullReadingResult, question: string): string[] {
  const kws: string[] = [
    reading.bazi.dayMaster,
    reading.bazi.patternName.replace("格", ""),
    ...reading.bazi.shensha,
    ...reading.bazi.favorableElements,
  ];
  if (reading.ziwei) {
    const mingP = reading.ziwei.palaces[reading.ziwei.mingIndex];
    const eff = mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars;
    kws.push(...eff.map((s) => s.name));
    if (mingP.majorStars.length === 0) kws.push("借星安宫", "空宫");
  }
  // Extract 2-char Chinese tokens from user's question
  const cnChunks = question.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  for (const chunk of cnChunks) {
    kws.push(chunk);
    if (chunk.length > 2) {
      for (let i = 0; i < Math.min(chunk.length - 1, 4); i++) {
        kws.push(chunk.slice(i, i + 2));
      }
    }
  }
  return [...new Set(kws.filter((x) => x.length >= 2))];
}

function packWikiRetrieval(
  mode: "llm-wiki" | "fallback-graph",
  reason: string,
  primaryNotes: WikiNote[],
  linkedNotes: { note: WikiNote; via: string }[],
  reading: FullReadingResult,
  question: string
): WikiRetrievalResult {
  const keywords = buildSectionKeywords(reading, question);
  const perPrimaryCap = primaryNotes.length <= 3 ? 1300 : 1050;

  const docs: RetrievedWikiDoc[] = [];
  const blocks: string[] = [];

  primaryNotes.forEach((n, idx) => {
    const citeMeta = [n.book, n.volume, n.pages].filter(Boolean).join(" · ");
    docs.push({
      id: n.id,
      title: n.title,
      book: n.book,
      volume: n.volume,
      pages: n.pages,
      role: "primary",
      via: mode === "llm-wiki" ? "LLM Wiki 自主选读" : "命盘与意图匹配",
    });
    const excerpt = extractRelevantBody(n, keywords, perPrimaryCap);
    blocks.push(
      `### [精读 ${idx + 1}] 《${n.title}》${citeMeta ? `（${citeMeta}）` : ""}\n${excerpt}`
    );
  });

  if (linkedNotes.length > 0) {
    const linkLines = linkedNotes.map(({ note: n, via }, idx) => {
      const citeMeta = [n.book, n.volume, n.pages].filter(Boolean).join(" · ");
      docs.push({
        id: n.id,
        title: n.title,
        book: n.book,
        volume: n.volume,
        pages: n.pages,
        role: "linked",
        via,
      });
      return `${idx + 1}. 《${n.title}》${citeMeta ? `（${citeMeta}）` : ""} [${via}]：${n.summary}`;
    });
    blocks.push(`### [知识图谱 1 跳 [[双链]] 关联参考]\n${linkLines.join("\n")}`);
  }

  return {
    mode,
    reason,
    docs,
    promptBlock: blocks.join("\n\n"),
  };
}

// ---- Main Public Entry: True 2-Step LLM Wiki Navigation with Automatic Fallback ----
export async function retrieveWikiForQuestion(
  reading: FullReadingResult,
  question: string,
  llmCfg: LlmConfigInput,
  env: WorkerEnv
): Promise<WikiRetrievalResult> {
  const eligible = getEligibleNotes(reading.effectiveSchool);
  const catalogText = buildWikiCatalogText(eligible);
  const chartSnap = buildCompactChartSnapshot(reading);

  const navSystemPrompt = `你是【知机 LLM Wiki 图书管理员】。
你的唯一任务是：阅读用户的精算命盘摘要与具体提问，从下方命理典籍 Wiki 总目录中，自主挑选出本次推演最值得精读的 **3～4 篇**词条 ID。

选书原则：
1. 必须紧扣用户的【具体提问主题】（如事业/跳槽看官煞/驿马/大运流年，财运看正偏财/墓库，感情看六亲/桃花/夫妻宫，择日看合冲/流年流曜）与【命盘突出特征】。
2. ${
    reading.effectiveSchool === "combined" && reading.ziwei
      ? "当前为双轨合参模式：请同时挑选 2 篇子平八字词条 + 1～2 篇中州派紫微词条。"
      : reading.effectiveSchool === "ziwei"
      ? "当前为纯中州派紫微模式：只挑选紫微斗数相关词条。"
      : "当前为纯子平八字模式：只挑选子平八字相关词条。"
  }
3. 只允许输出下方目录中真实存在的词条 ID，严禁编造名称。
4. 严格只输出合法 JSON，不要输出任何额外解释或代码块标记：
{"noteIds": ["词条ID1", "词条ID2", "词条ID3"], "reason": "一句话说明选书思路（30字以内）"}`;

  const navUserMessage = `【用户命盘摘要】
${chartSnap}

【用户提问】
${question}

【命理经典 Wiki 总目录（共 ${eligible.length} 篇）】
${catalogText}`;

  let primaryNotes: WikiNote[] | null = null;
  let reason = "";
  let mode: "llm-wiki" | "fallback-graph" = "llm-wiki";

  try {
    const navRes = await callLlmCompletion(
      navSystemPrompt,
      [{ role: "user", content: navUserMessage }],
      llmCfg,
      env,
      { temperature: 0.15, maxTokens: 320 }
    );
    const parsed = parseNavigatorResponse(navRes.answer, eligible);
    if (parsed && parsed.notes.length > 0) {
      primaryNotes = parsed.notes;
      reason = parsed.reason;
    }
  } catch (err) {
    // Re-throw credential/auth errors immediately so user gets clear feedback instead of silent failure
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes("体验码") ||
      msg.includes("API Key") ||
      msg.includes("INVITE_CODE") ||
      msg.includes("GEMINI_API_KEY") ||
      msg.includes("(401)") ||
      msg.includes("(403)")
    ) {
      throw err;
    }
    // Otherwise gracefully degrade to deterministic fallback graph retrieval
    primaryNotes = null;
  }

  if (!primaryNotes || primaryNotes.length === 0) {
    mode = "fallback-graph";
    const fb = selectWikiNotesFallback(reading, question, eligible);
    primaryNotes = fb.notes;
    reason = fb.reason;
  }

  const linkedNotes = expandOneHopLinks(primaryNotes, eligible, question, 2);
  return packWikiRetrieval(mode, reason, primaryNotes, linkedNotes, reading, question);
}
