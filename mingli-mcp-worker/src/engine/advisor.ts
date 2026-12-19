import { WIKI_DATA } from "../generated/wiki-data";
import type { WikiRetrievalResult } from "./wiki-navigator";
import {
  type AnnualMonthTransit,
  type BirthInput,
  type BaziChart,
  type ZiweiChart,
  type DailyTransit,
  type SchoolMode,
  type TimeCalibration,
  STEM_ELEMENT,
  BRANCH_ELEMENT,
  SIX_CLASH,
  SIX_HARMONY,
  ZHONGZHOU_SIHUA,
  buildFullCharts,
  computeAnnualMonths,
  computeDailyTransit,
  getTenGod,
} from "./astrology";
import {
  recallZhongzhouPalaceNotes,
  type ZhongzhouPalaceNote,
} from "./zhongzhou-star-palace";

export type TopicKey = "year" | "career" | "wealth" | "love" | "timing" | "custom";

export interface EvidenceCite {
  source: string;
  title: string;
  excerpt: string;
}

export interface TopicReading {
  topic: TopicKey;
  topicLabel: string;
  verdictBadge: "积极进取" | "稳中求进" | "谨慎蓄力" | "择吉而动";
  consensusTag: string; // e.g. "双轨高置信共识" / "子平八字精算" / "中州派紫微推演"
  conclusion: string;
  keyPoints: string[];
  actionAdvice: string[];
  evidences: EvidenceCite[];
}

export interface FullReadingResult {
  effectiveSchool: SchoolMode;
  downgradeNotice?: string;
  calibration: TimeCalibration;
  bazi: BaziChart;
  ziwei: ZiweiChart | null;
  sourceMeta: {
    chartEngine: string;
    classicalDirect: string;
    heuristicScoring: string;
    modernCopy: string;
  };
  persona: {
    archetype: string;
    verifyTraits: string[];
    favorableGuide: {
      elements: string[];
      tiaohouText: string;
      industries: string[];
      directions: string[];
      dailyTips: string;
    };
    currentCycleSummary: string;
  };
  today: DailyTransit & { masterTip: string; consensusTag: string };
  weekly: {
    averageScore: number;
    summary: string;
    bestDays: { dateYmd: string; weekday: string; reason: string; score: number }[];
    cautionDays: { dateYmd: string; weekday: string; reason: string; score: number }[];
    days: DailyTransit[];
  };
  annualMonths: AnnualMonthTransit[];
  ziweiPalaceNotes: ZhongzhouPalaceNote[];
  topics: Record<Exclude<TopicKey, "custom">, TopicReading>;
  evidences: EvidenceCite[];
}

const ELEMENT_GUIDE: Record<
  string,
  { industries: string[]; direction: string; tip: string }
> = {
  木: {
    industries: ["教育文化", "内容出版", "医疗健康", "农林园艺", "成长型创新产品"],
    direction: "东方、东南方",
    tip: "多接触绿植山林、保持早起舒展与持续学习输入，最能滋养你的核心气机。",
  },
  火: {
    industries: ["AI与互联网科技", "传媒演艺", "新能源电力", "品牌营销", "餐饮美学"],
    direction: "南方",
    tip: "适合在阳光充足、公开表达与快节奏创新的环境中发力，忌长期封闭压抑。",
  },
  土: {
    industries: ["不动产与建筑", "企业管理咨询", "供应链基建", "资产配置", "现代农业"],
    direction: "本地中宫、西南与东北",
    tip: "重在深耕信用与长期复利，稳扎稳打建立护城河，切忌频繁跨界折腾。",
  },
  金: {
    industries: ["金融投研", "法律合规", "精密制造与硬件", "外科医学", "系统架构"],
    direction: "西方、西北方",
    tip: "发挥你逻辑严密、果断裁决与定规则的优势，在强秩序高标准领域最易出彩。",
  },
  水: {
    industries: ["跨境贸易物流", "商业策略与智库", "旅游出行", "新媒体流量", "心理学服务"],
    direction: "北方",
    tip: "以柔克刚、顺势借力，保持流动性与跨圈层连接能为你带来源源不断的机遇。",
  },
};

const STEM_PERSONA: Record<
  string,
  { title: string; trait: string; blindspot: string }
> = {
  甲: { title: "破土栋梁", trait: "正直有担当、目标感强，天生具备向上生长的骨干气场", blindspot: "有时宁折不弯、面子心重，逆境中易独自硬扛" },
  乙: { title: "韧竹兰蕙", trait: "外柔内韧、洞察细腻，极擅长借势协调与渐进渗透", blindspot: "顾虑较多时易犹豫摇摆，需确立清晰主心骨" },
  丙: { title: "朗日晴空", trait: "热情坦荡、感染力极强，乐于照亮他人并推动大局", blindspot: "性急外露、热度来得快去得也快，需注意精力续航" },
  丁: { title: "星烛智火", trait: "外静内明、洞察入微，擅长在关键处精准点亮破局", blindspot: "思虑过深时易精神内耗，对细节与情感敏感度高" },
  戊: { title: "厚岳城垣", trait: "沉稳讲信用、包容抗压，能扛住复杂局面的托底重任", blindspot: "启动偏慢、略显固执，面对突变时转身不够轻盈" },
  己: { title: "沃野良田", trait: "务实周全、可塑性强，善于整合各方资源培育成果", blindspot: "容易替他人操心过多，需学会拒绝无效消耗" },
  庚: { title: "百炼霜刃", trait: "果决刚毅、执行力强，越遇硬仗越能激发破局锋芒", blindspot: "言辞行事偏直接锋利，需以柔和沟通减少无谓摩擦" },
  辛: { title: "温润珠玉", trait: "审美敏锐、追求极致品质，自尊心与专业质感兼备", blindspot: "内心挑剔敏感，面对粗糙环境易产生强烈抵触感" },
  壬: { title: "奔流江海", trait: "格局开阔、应变神速，拥有极强的全局视野与资源串联力", blindspot: "摊子铺太大时易分散焦点，需建立稳固边界与闭环" },
  癸: { title: "春霖润物", trait: "聪慧灵动、共情力强，善于潜移默化中化解矛盾促成合作", blindspot: "易受环境情绪波及，低谷期需防多愁善感与自我怀疑" },
};

const ZIWEI_STAR_TRAIT: Record<string, string> = {
  紫微: "自带统筹气场与高标准自尊，适合掌握主导权而非单纯听令行事",
  天机: "头脑高速运转、擅长策划分析与多线应变，是天生的军师智囊型人才",
  太阳: "光明慷慨、重名誉与社会价值，往往先立口碑名望而后财富随之而来",
  武曲: "行动明快、结果导向极强，在实业金融与专业执行上极具决断力",
  天同: "重视内心舒泰与生活审美，亲和力佳，适度压力反而能激发出大成就",
  廉贞: "兼具原则秩序感与细腻人际手腕，在需要公关博弈或创意审美的场景如鱼得水",
  天府: "稳健厚重、擅长资源统筹与守成经营，手中有粮心不慌的掌库能手",
  太阴: "心思澄澈细腻、长于长期规划与资产积聚，夜间或静思时灵感尤佳",
  贪狼: "求知欲与跨界魅力极强，善交际懂人性，往往能在新兴多元领域破圈而出",
  巨门: "逻辑犀利、善于追根究底，极适合靠专业壁垒、深度研究或口才表达立身",
  天相: "公正得体、协调力一流，是最值得信赖的核心枢杻与高阶辅佐拍档",
  天梁: "清贵有原则、自带逢凶化吉的荫庇气场，适合专业顾问、监察教育与救困解难",
  七杀: "独立果敢、抗压极强，不喜温室安逸，越在开疆拓土的变局中越能掌大权",
  破军: "天生破旧立新的先锋，不满足于循规蹈矩，擅长打破僵局开创全新局面",
};

// Check if a free-form user question is pure random divination outside natal destiny scope
export function checkRandomDivinationBoundary(question: string): string | null {
  const q = question.trim();
  const randomPatterns = [
    /丢了|掉了|忘在哪|找回|失物|钥匙在哪|手机在哪|猫在哪|狗在哪/,
    /彩票|双色球|大乐透|买几号|开什么号|赌球|比分是多少/,
    /明天涨停|今天涨还是跌|代码\d{6}/,
  ];
  for (const pat of randomPatterns) {
    if (pat.test(q)) {
      return "温馨提示：你所用的底层知识库为【子平八字四大经典 × 中州派紫微斗数】，属于基于个人生辰时空的“禄命决策体系”，极其擅长推演你的个人运势节奏、事业财运取舍、感情正缘与择日行动，但不适用于“找失物、猜彩票比分”这类免生辰随机卜筮（那属于六爻/梅花起卦范畴）。建议换一个与你个人阶段选择或近期行动时机相关的问题，我们为你深度推演！";
    }
  }
  return null;
}

// Retrieve targeted classical evidences behind the scenes from our 71-note Wiki!
export function recallClassicalEvidences(
  bazi: BaziChart,
  ziwei: ZiweiChart | null,
  school: SchoolMode
): EvidenceCite[] {
  const cites: EvidenceCite[] = [];

  if (school !== "ziwei") {
    const th = WIKI_DATA.tiaohou[bazi.dayMaster]?.[bazi.monthBranch];
    if (th) {
      cites.push({
        source: "《穷通宝鉴》徐乐吾评注·喜用提要",
        title: `${bazi.dayMaster}${bazi.dayElement}生于${bazi.monthBranch}月调候法则`,
        excerpt: th,
      });
    }
    const dts = WIKI_DATA.ditiansuiStems[bazi.dayMaster];
    if (dts) {
      cites.push({
        source: "《滴天髓》通神论·十干体象",
        title: `${bazi.dayMaster}干本性与喜忌神髓`,
        excerpt: `${dts.poem} —— ${dts.note}`,
      });
    }
    const patNote = WIKI_DATA.notes.find(
      (n) =>
        n.category.startsWith("04-") &&
        (bazi.patternName.includes(n.title.slice(0, 2)) || n.title.includes(bazi.patternName.replace("杂气", "")))
    );
    if (patNote) {
      cites.push({
        source: `《三命通会》${patNote.volume}（${patNote.pages}）`,
        title: `月令格局：${bazi.patternName}`,
        excerpt: patNote.summary,
      });
    }
    if (bazi.shensha.length > 0) {
      cites.push({
        source: "《三命通会》卷三·总论神煞",
        title: `命带神煞：${bazi.shensha.join("、")}`,
        excerpt: "万民英强调“吉凶神煞，要在通变”——以格局喜忌为体，吉神得旺增辉，凶煞有制反化为威权。",
      });
    }
  }

  if (school !== "bazi" && ziwei) {
    const mingP = ziwei.palaces[ziwei.mingIndex];
    const effMajors = mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars;
    const starNames = effMajors.map((s) => `${s.name}(${s.brightness}${s.sihua ? "·" + s.sihua : ""})`).join("、");
    const borrowTag = mingP.majorStars.length === 0 ? "（命无正曜，依中州派秘法借对宫迁移全套星系安宫）" : "";
    cites.push({
      source: "王亭之《中州派紫微斗数初级讲义》第四章",
      title: `命宫坐${mingP.branch}（${ziwei.wuXingJuName}）：${starNames}${borrowTag}`,
      excerpt:
        ziwei.patterns.length > 0
          ? `命盘三方四正构成【${ziwei.patterns.join("、")}】；生年四化为：${ziwei.yearSihua.lu}化禄、${ziwei.yearSihua.quan}化权、${ziwei.yearSihua.ke}化科、${ziwei.yearSihua.ji}化忌。`
          : `生年中州四化：${ziwei.yearSihua.lu}化禄、${ziwei.yearSihua.quan}化权、${ziwei.yearSihua.ke}化科、${ziwei.yearSihua.ji}化忌；命宫须与福德宫、父母田宅同参。`,
    });
  }

  return cites;
}

function getZiweiPalaceByName(ziwei: ZiweiChart, name: string) {
  return ziwei.palaces.find((p) => p.palaceName === name)!;
}

type SignalPolarity = "positive" | "neutral" | "cautious";

function describePalacePlain(
  ziwei: ZiweiChart,
  name: string
): {
  starsLabel: string;
  starNames: string[];
  hasLu: boolean;
  hasJi: boolean;
  hasSha: boolean;
  hasGuke: boolean;
  polarity: SignalPolarity;
} {
  const p = getZiweiPalaceByName(ziwei, name);
  const isEmpty = p.majorStars.length === 0;
  const eff = isEmpty ? p.borrowedMajorStars : p.majorStars;
  const effAux = isEmpty ? [...p.auxStars, ...p.borrowedAuxStars] : p.auxStars;
  const effSha = isEmpty ? [...p.shaStars, ...p.borrowedShaStars] : p.shaStars;

  const label =
    eff.map((s) => `${s.name}${s.sihua ? "(" + s.sihua + ")" : ""}`).join("、") +
    (isEmpty ? "（借对宫星系）" : "");
  const starNames = eff.map((s) => s.name);
  const hasLu =
    eff.some((s) => s.sihua === "化禄" || s.sihua === "化权" || s.sihua === "化科") ||
    effAux.some((a) => a.startsWith("禄存") || a.includes("化禄") || a.includes("化科"));
  const hasJi =
    eff.some((s) => s.sihua === "化忌") || effAux.some((a) => a.includes("化忌"));
  const hasSha = effSha.length >= 2;
  // 依王亭之《中州派讲义》L1030/L1120/L1139/L1150：武曲、七杀、破军、天梁带孤克/变动之性
  const hasGuke = starNames.some((n) => ["武曲", "七杀", "破军", "天梁"].includes(n));

  let polarity: SignalPolarity = "neutral";
  if (hasLu && !hasJi && !hasSha) polarity = "positive";
  else if (hasJi || hasSha) polarity = "cautious";

  return { starsLabel: label || "清简宫垣", starNames, hasLu, hasJi, hasSha, hasGuke, polarity };
}

function buildConsensusTag(
  school: SchoolMode,
  ziwei: ZiweiChart | null,
  baziPol: SignalPolarity,
  ziweiPol: SignalPolarity | null
): string {
  if (school === "ziwei") return "中州派紫微斗数推演";
  if (school === "bazi" || !ziwei || !ziweiPol) return "子平八字推演";
  if (baziPol === "positive" && ziweiPol === "positive") {
    return "双轨高置信共振（八字与紫微同向看佳）";
  }
  if (baziPol === "cautious" && ziweiPol === "cautious") {
    return "双轨共振警示（八字与紫微均提示审慎）";
  }
  if (
    (baziPol === "positive" && ziweiPol === "cautious") ||
    (baziPol === "cautious" && ziweiPol === "positive")
  ) {
    return baziPol === "positive"
      ? "双轨视角分野（八字大势得助 × 紫微宫位提示细节磨合）"
      : "双轨视角分野（八字大势偏紧 × 紫微宫位自有吉星化解）";
  }
  return "八字 × 中州紫微双轨互参（整体平稳）";
}

const YEAR_TENGOD_THEME: Record<
  string,
  { theme: string; goodNote: string; cautionNote: string }
> = {
  正官: {
    theme: "秩序立名、职级晋升与契约规范",
    goodNote: "利于争取正式名分、考评晋升或建立权威口碑",
    cautionNote: "规则约束与KPI压力较重，忌踩红线或与上级硬碰",
  },
  七煞: {
    theme: "高压破局、开疆拓土与格局重塑",
    goodNote: "适合借硬仗建立不可替代的实战话语权",
    cautionNote: "外部变动与竞争烈度陡增，谨防透支精力或冲动决裂",
  },
  正印: {
    theme: "贵人护持、沉淀进修与资质背书",
    goodNote: "适合深造取证、寻求长辈/大平台托底与复盘蓄势",
    cautionNote: "警惕舒适区惯性与思虑偏多，避免光想不做错失窗口",
  },
  偏印: {
    theme: "深度钻研、冷门破壁与心智转向",
    goodNote: "极利打磨独特专业壁垒、技术攻关或跨界灵感冒出",
    cautionNote: "防精神内耗、多疑反复，重大合作须白纸黑字核实",
  },
  正财: {
    theme: "务实变现、资产沉淀与主业收成",
    goodNote: "踏实经营主业与稳健现金流最易见真金白银",
    cautionNote: "防因求财过度消耗元气（财多身弱之象），量力而行",
  },
  偏财: {
    theme: "跨界商机、人脉拓展与弹性收益",
    goodNote: "副业分成、合作拓客或外部资源联动机会明显增多",
    cautionNote: "财来财去波动大，切忌高杠杆投机与盲目听信风口",
  },
  食神: {
    theme: "口碑输出、才华变现与身心舒展",
    goodNote: "利内容创作、产品研发、技术交付与长期复利积累",
    cautionNote: "防步调过于松弛错失紧要节点，保持适度执行节奏",
  },
  伤官: {
    theme: "破旧立新、锋芒外显与赛道切换",
    goodNote: "极利创新突破、公开表达或打破沉闷瓶颈",
    cautionNote: "警惕言辞锋利招致口舌是非（伤官见官之防），换岗须先落袋",
  },
  比肩: {
    theme: "自我定力、同辈协作与独立扛事",
    goodNote: "得同辈助力或自立门户推进积压目标，气场增强",
    cautionNote: "同业竞争加剧、易遇资源分流，合伙须先明权责账目",
  },
  劫财: {
    theme: "人脉破圈、竞合博弈与大额周转",
    goodNote: "适合借势组队、广结人缘扩大业务盘面",
    cautionNote: "最防人情借贷、合伙分财与冲动大额开销，现金流要设红线",
  },
};

export function buildCompleteReading(
  input: BirthInput,
  requestedSchool: SchoolMode = "combined",
  now = new Date()
): FullReadingResult {
  const { calibration, bazi, ziwei } = buildFullCharts(input, now);

  let effectiveSchool: SchoolMode = requestedSchool;
  let downgradeNotice: string | undefined;
  if (!calibration.hasBirthTime && requestedSchool !== "bazi") {
    effectiveSchool = "bazi";
    downgradeNotice =
      "因未填写具体出生时辰，紫微斗数无法排定命身宫，系统已自动为你启用【子平八字三柱精算模式】（基于日主与《穷通宝鉴》月令调候依然可推演约 70% 核心大势与每日运势；若补全时辰即可解锁中州派紫微十二宫合参）。";
  }

  const evidences = recallClassicalEvidences(bazi, ziwei, effectiveSchool);
  const sp = STEM_PERSONA[bazi.dayMaster];

  // Build Persona
  const verifyTraits: string[] = [];
  if (effectiveSchool !== "ziwei") {
    verifyTraits.push(`【性格底色】${sp.trait}（日主${bazi.dayMaster}${bazi.dayElement}·${bazi.strengthLevel}）。`);
  }
  if (effectiveSchool !== "bazi" && ziwei) {
    const mingP = ziwei.palaces[ziwei.mingIndex];
    const eff = mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars;
    const firstStar = eff[0]?.name;
    if (firstStar && ZIWEI_STAR_TRAIT[firstStar]) {
      verifyTraits.push(`【行事特质】${ZIWEI_STAR_TRAIT[firstStar]}（命宫主星：${eff.map((x) => x.name).join("·")}）。`);
    }
    const fude = describePalacePlain(ziwei, "福德");
    verifyTraits.push(
      fude.hasJi
        ? `【内心状态】外在行动力在线，但内心自我要求极高、容易暗自思虑过载（福德宫见化忌星系），需刻意给自己留白松绑。`
        : `【精神内核】内心秩序感与精神复原力较强（福德宫坐${fude.starsLabel}），遇到风浪后能较快自我消化重整旗鼓。`
    );
  } else {
    verifyTraits.push(`【天赋格局】月令成【${bazi.patternName}】，${bazi.shensha.length ? `命带${bazi.shensha.slice(0, 3).join("、")}，` : ""}关键节点常有破局韧性。`);
    verifyTraits.push(`【潜在盲区】${sp.blindspot}。`);
  }

  const fav1 = bazi.favorableElements[0] ?? "木";
  const fav2 = bazi.favorableElements[1] ?? "火";
  const g1 = ELEMENT_GUIDE[fav1];
  const g2 = ELEMENT_GUIDE[fav2];

  let archetype = `${sp.title} · ${bazi.patternName.replace("格", "")}行者`;
  if (effectiveSchool === "ziwei" && ziwei) {
    const mingP = ziwei.palaces[ziwei.mingIndex];
    const eff = mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars;
    archetype = `${eff.map((s) => s.name).join("")}坐命 · ${ziwei.patterns[0] ?? ziwei.wuXingJuName}`;
  } else if (effectiveSchool === "combined" && ziwei) {
    const mingP = ziwei.palaces[ziwei.mingIndex];
    const eff = mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars;
    archetype = `${sp.title} × ${eff.map((s) => s.name).join("")}格`;
  }

  // 真实评估当前十年大运干支五行与原局喜忌、合冲关系（修复原失效逻辑）
  const curDy = bazi.currentDaYun;
  let currentCycleSummary = "早年根基蓄力阶段，宜厚植学识与专业技能。";
  if (curDy && curDy.ganZhi.length === 2) {
    const dyGan = curDy.ganZhi[0];
    const dyZhi = curDy.ganZhi[1];
    const dyGanEl = STEM_ELEMENT[dyGan];
    const dyZhiEl = BRANCH_ELEMENT[dyZhi];
    const dyTenGod = getTenGod(bazi.dayMaster, dyGan);
    const ganFav = bazi.favorableElements.includes(dyGanEl);
    const zhiFav = bazi.favorableElements.includes(dyZhiEl);
    const clashDay = SIX_CLASH[dyZhi] === bazi.pillars.day.zhi;
    const clashMonth = SIX_CLASH[dyZhi] === bazi.pillars.month.zhi;

    let dyTrend = "干支喜忌参半，属于结构调整与稳步蓄力期";
    if (ganFav && zhiFav) {
      dyTrend = `干支（${dyGanEl}${dyZhiEl}）双双契合扶抑喜用，属于顺风成势、适合放大核心成果的十年`;
    } else if (zhiFav) {
      dyTrend = `大运地支（${dyZhi}${dyZhiEl}）落入喜用根基，后劲扎实、越往后越见稳健回升`;
    } else if (ganFav) {
      dyTrend = `大运天干（${dyGan}${dyGanEl}·${dyTenGod}）外显机会较多，但地支根基承压，宜见好就收、重质不重量`;
    } else {
      dyTrend = `大运干支（${dyGanEl}${dyZhiEl}）偏离扶抑喜用，属于以守代攻、打磨内功与控风险的磨砺期`;
    }
    const clashNote =
      clashDay || clashMonth
        ? `；大运支【${dyZhi}】冲动命局${clashMonth ? "月令提纲" : ""}${clashMonth && clashDay ? "与" : ""}${clashDay ? "日支夫妻宫" : ""}，期间易有城市迁徙、赛道切换或重要人际格局重组`
        : "";
    currentCycleSummary = `当前正行【${curDy.ganZhi}】十年大运（${curDy.startYear}–${curDy.endYear}年，${curDy.startAge}–${curDy.endAge}岁，大运透${dyTenGod}）：${dyTrend}${clashNote}。`;
  }

  const tiaohouText =
    WIKI_DATA.tiaohou[bazi.dayMaster]?.[bazi.monthBranch] ?? "依四季寒暖燥湿中和取用";

  // Today & 7-Day Weekly Transits
  const days: DailyTransit[] = [];
  for (let offset = 0; offset < 7; offset++) {
    const d = new Date(now.getTime() + offset * 86400000);
    days.push(
      computeDailyTransit(
        d,
        bazi,
        effectiveSchool === "bazi" ? null : ziwei,
        input.year
      )
    );
  }

  const todayBase = days[0];
  const todayBaziPol: SignalPolarity =
    todayBase.baziIsFavorable && !todayBase.baziInteractions.some((x) => x.includes("冲"))
      ? "positive"
      : todayBase.baziInteractions.some((x) => x.includes("冲"))
      ? "cautious"
      : "neutral";
  const todayZwPol: SignalPolarity | null = todayBase.ziweiFlow
    ? todayBase.ziweiFlow.activatedSignals.some((s) => s.includes("化忌") || s.includes("擎羊"))
      ? "cautious"
      : todayBase.ziweiFlow.activatedSignals.some((s) => s.includes("化禄") || s.includes("化科") || s.includes("禄存"))
      ? "positive"
      : "neutral"
    : null;
  const todayConsensus = buildConsensusTag(effectiveSchool, ziwei, todayBaziPol, todayZwPol);

  const masterTip =
    effectiveSchool === "combined" && todayBase.ziweiFlow
      ? `今日八字逢【${todayBase.baziTenGod}】（${todayBase.baziIsFavorable ? "得扶抑喜用助益" : "偏考验定力"}），紫微流日行至本命【${todayBase.ziweiFlow.liuRiOriginalPalace}宫】${todayBase.ziweiFlow.activatedSignals[0] ? "，" + todayBase.ziweiFlow.activatedSignals[0] : ""}。核心心法：${todayBase.headline}。`
      : `今日流日【${todayBase.dayGanZhi}】引动你的【${todayBase.baziTenGod}】星，${todayBase.baziIsFavorable ? "五行气机与你相契，适合主动推进重点事项" : "气机偏重考验定力，凡事留三分余地更稳妥"}。`;

  const sortedByScore = [...days].sort((a, b) => b.score - a.score);
  const bestDays = sortedByScore.slice(0, 2).map((d) => ({
    dateYmd: d.dateYmd,
    weekday: d.weekday,
    score: d.score,
    reason: `${d.dayGanZhi}日（${d.baziTenGod}）· ${d.ziweiFlow?.activatedSignals[0] ?? d.headline}`,
  }));
  const cautionDays = [...days]
    .sort((a, b) => a.score - b.score)
    .slice(0, 2)
    .filter((d) => d.score < 72)
    .map((d) => ({
      dateYmd: d.dateYmd,
      weekday: d.weekday,
      score: d.score,
      reason: `${d.dayGanZhi}日 · ${d.baziInteractions[0] ?? d.ziweiFlow?.activatedSignals.find((s) => s.includes("忌") || s.includes("羊")) ?? "宜守成慢做决定、防情绪急躁"}`,
    }));

  const avgScore = Math.round(days.reduce((acc, x) => acc + x.score, 0) / days.length);
  const weeklySummary =
    avgScore >= 72
      ? `未来 7 天整体气机上扬（启发式均分 ${avgScore}），重点把核心谈判、签约或推进放在【${bestDays.map((b) => b.weekday).join("、")}】，乘势拿结果。`
      : `未来 7 天属于稳扎稳打的调理周（启发式均分 ${avgScore}），重要推进优先选【${bestDays[0].weekday}】，其余时间重在核对细节、蓄力避险。`;

  // 5 Core Topic Structured Answers (Genuine Dual-Track Cross-Check + Dynamic Verdicts!)
  const shiyeZw = ziwei && effectiveSchool !== "bazi" ? describePalacePlain(ziwei, "事业") : null;
  const caiboZw = ziwei && effectiveSchool !== "bazi" ? describePalacePlain(ziwei, "财帛") : null;
  const fuqiZw = ziwei && effectiveSchool !== "bazi" ? describePalacePlain(ziwei, "夫妻") : null;

  // --- Topic 1: Dynamic Annual Fortune (流年) ---
  const yearGan = todayBase.yearGanZhi[0];
  const yearZhi = todayBase.yearGanZhi[1];
  const yearTenGod = getTenGod(bazi.dayMaster, yearGan);
  const yearTheme = YEAR_TENGOD_THEME[yearTenGod] ?? YEAR_TENGOD_THEME["比肩"];
  const yearGanFav = bazi.favorableElements.includes(STEM_ELEMENT[yearGan]);
  const yearZhiFav = bazi.favorableElements.includes(BRANCH_ELEMENT[yearZhi]);
  const yearClashDay = SIX_CLASH[yearZhi] === bazi.pillars.day.zhi;
  const yearClashMonth = SIX_CLASH[yearZhi] === bazi.pillars.month.zhi;
  const yearHarmonyDay = SIX_HARMONY[yearZhi] === bazi.pillars.day.zhi;

  const yearBaziPol: SignalPolarity =
    (yearGanFav || yearZhiFav) && !yearClashDay && !yearClashMonth
      ? "positive"
      : yearClashDay || yearClashMonth || (!yearGanFav && !yearZhiFav)
      ? "cautious"
      : "neutral";

  let yearZwPol: SignalPolarity | null = null;
  let yearZwDetail = "";
  if (ziwei && effectiveSchool !== "bazi") {
    const lnPal = ziwei.palaces.find((p) => p.branch === yearZhi) ?? ziwei.palaces[ziwei.mingIndex];
    const lnEff = lnPal.majorStars.length > 0 ? lnPal.majorStars : lnPal.borrowedMajorStars;
    const lnStarsStr =
      lnEff.map((s) => `${s.name}(${s.brightness})`).join("、") +
      (lnPal.majorStars.length === 0 ? "（借对宫）" : "");
    const lnSihua = ZHONGZHOU_SIHUA[yearGan];
    const lnStarNames = lnEff.map((s) => s.name);
    const hitLu = lnStarNames.includes(lnSihua.lu) || lnStarNames.includes(lnSihua.ke);
    const hitJi = lnStarNames.includes(lnSihua.ji);
    yearZwPol = hitJi ? "cautious" : hitLu ? "positive" : "neutral";
    yearZwDetail = `流年太岁入【${yearZhi}宫】（原局${lnPal.palaceName}，坐${lnStarsStr || "空宫"}），本年中州流年四化为「${lnSihua.lu}化禄、${lnSihua.quan}化权、${lnSihua.ke}化科、${lnSihua.ji}化忌」${hitJi ? "——流年化忌直接落入太岁宫，今年务必控制情绪执念与高风险冒进" : hitLu ? "——流年吉化拱照太岁宫，关键领域易有明朗推进" : "——星气平稳，重在顺势经营与避开化忌所在宫位领域的折腾"}。`;
  }

  const yearVerdict: TopicReading["verdictBadge"] =
    yearBaziPol === "positive" && yearZwPol !== "cautious"
      ? "积极进取"
      : yearBaziPol === "cautious" && yearZwPol === "cautious"
      ? "谨慎蓄力"
      : yearBaziPol === "cautious" || yearZwPol === "cautious"
      ? "谨慎蓄力"
      : "稳中求进";

  const yearClashDesc =
    yearClashDay || yearClashMonth
      ? `流年地支【${yearZhi}】冲动命局${yearClashMonth ? "月令事业宫" : ""}${yearClashMonth && yearClashDay ? "及" : ""}${yearClashDay ? "日支夫妻宫" : ""}，属于动中求变之年`
      : yearHarmonyDay
      ? `流年地支【${yearZhi}】与日支【${bazi.pillars.day.zhi}】六合有情，人际与外部合作助力增强`
      : `流年地支【${yearZhi}】未冲克命局核心宫位，节奏相对可控`;

  // --- Topic 2: Career ---
  const careerBaziPol: SignalPolarity = bazi.strengthScore >= 48 ? "positive" : "neutral";
  const careerVerdict: TopicReading["verdictBadge"] =
    careerBaziPol === "positive" && shiyeZw?.polarity === "positive"
      ? "积极进取"
      : shiyeZw?.polarity === "cautious"
      ? "谨慎蓄力"
      : careerBaziPol === "positive" || shiyeZw?.hasLu
      ? "稳中求进"
      : "稳中求进";

  // --- Topic 3: Wealth ---
  const wealthBaziPol: SignalPolarity =
    bazi.strengthScore >= 48 && (bazi.patternName.includes("财") || bazi.patternName.includes("食") || bazi.patternName.includes("伤"))
      ? "positive"
      : bazi.strengthScore < 38
      ? "cautious"
      : "neutral";
  const wealthVerdict: TopicReading["verdictBadge"] =
    wealthBaziPol === "positive" && caiboZw?.polarity !== "cautious"
      ? "积极进取"
      : caiboZw?.polarity === "cautious" || wealthBaziPol === "cautious"
      ? "谨慎蓄力"
      : caiboZw?.hasLu
      ? "积极进取"
      : "稳中求进";

  // --- Topic 4: Love (Dynamic Verdict & Dual-Track Cross-Check!) ---
  const dayBranchEl = BRANCH_ELEMENT[bazi.pillars.day.zhi];
  const spousePalFav = bazi.favorableElements.includes(dayBranchEl);
  const hasTaohua = bazi.shensha.includes("咸池桃花");
  const loveBaziPol: SignalPolarity =
    spousePalFav && !yearClashDay
      ? "positive"
      : yearClashDay || (!spousePalFav && bazi.shensha.includes("羊刃"))
      ? "cautious"
      : "neutral";
  const loveZwPol: SignalPolarity | null = fuqiZw
    ? fuqiZw.hasJi || fuqiZw.hasSha
      ? "cautious"
      : fuqiZw.hasLu && !fuqiZw.hasGuke
      ? "positive"
      : fuqiZw.hasGuke
      ? "cautious"
      : "neutral"
    : null;
  const loveVerdict: TopicReading["verdictBadge"] =
    loveBaziPol === "positive" && loveZwPol !== "cautious"
      ? "积极进取"
      : loveBaziPol === "cautious" || loveZwPol === "cautious"
      ? "谨慎蓄力"
      : "稳中求进";

  const loveConclusion =
    loveVerdict === "积极进取"
      ? `日支夫妻宫【${bazi.pillars.day.zhi}】落入扶抑喜用${fuqiZw ? `，且紫微夫妻宫坐【${fuqiZw.starsLabel}】少煞忌冲破` : ""}，感情底盘顺遂，适合主动推进关系或扩大优质社交圈。`
      : loveVerdict === "谨慎蓄力"
      ? `命盘情感轴线带有磨合信号（${yearClashDay ? `今年流年${yearZhi}冲动日支夫妻宫` : `夫妻宫${spousePalFav ? "虽有根基" : "五行偏重考验沟通"}`}${fuqiZw && (fuqiZw.hasJi || fuqiZw.hasSha || fuqiZw.hasGuke) ? `，紫微夫妻宫见【${fuqiZw.starsLabel}】带孤克或化忌/煞气` : ""}），中州派建议以“晚定、慢热、留足个人空间”化解摩擦，切忌情绪化下决定。`
      : `你在感情中看重真实的精神契合与稳定安全感（日柱【${bazi.pillars.day.gan}${bazi.pillars.day.zhi}】），感情格局以稳健长情为主，重在日久见人心而非一时冲动。`;

  const topics: FullReadingResult["topics"] = {
    year: {
      topic: "year",
      topicLabel: `本年（${todayBase.yearGanZhi}年）流年大势与避坑`,
      verdictBadge: yearVerdict,
      consensusTag: buildConsensusTag(effectiveSchool, ziwei, yearBaziPol, yearZwPol),
      conclusion: `今年流年【${todayBase.yearGanZhi}】引动你的【${yearTenGod}】主题（核心关键词：${yearTheme.theme}）。${yearBaziPol === "positive" ? yearTheme.goodNote : yearTheme.cautionNote}；${yearClashDesc}。`,
      keyPoints: [
        `八字流年视角：流年天干【${yearGan}(${STEM_ELEMENT[yearGan]})】透${yearTenGod}，地支【${yearZhi}(${BRANCH_ELEMENT[yearZhi]})】，${yearGanFav && yearZhiFav ? "干支皆合扶抑喜用" : yearGanFav || yearZhiFav ? "干支喜忌参半" : "干支偏离扶抑喜用"}；${yearClashDesc}。`,
        ...(yearZwDetail ? [`紫微流年视角：${yearZwDetail}`] : []),
        `《穷通宝鉴》原典调候提醒（${bazi.dayMaster}日主生于${bazi.monthBranch}月）：${tiaohouText}。`,
      ],
      actionAdvice: [
        `年度主线：围绕【${yearTheme.theme}】设定 1–2 个可量化目标，把核心精力聚焦在【${fav1}、${fav2}】相关赛道。`,
        `风险防线：${yearTheme.cautionNote}；遇到重大变动优先做二次校验。`,
        `调候养运：${g1.tip}`,
      ],
      evidences,
    },
    career: {
      topic: "career",
      topicLabel: "事业跳槽、创业与赛道定位",
      verdictBadge: careerVerdict,
      consensusTag: buildConsensusTag(effectiveSchool, ziwei, careerBaziPol, shiyeZw?.polarity ?? null),
      conclusion:
        bazi.strengthScore >= 52
          ? `你具备独立扛事与开拓潜质（${bazi.strengthLevel}·${bazi.patternName}），适合有明确结果导向和自主空间的岗位或轻资产专业创业，但变动前务必先拿稳下家筹码。`
          : `你的命盘优势在于“借平台之势放大专业价值”（${bazi.strengthLevel}·${bazi.patternName}），现阶段依托成熟平台、核心团队或强合伙人深耕，远比单打独斗重资产创业更稳更赚。`,
      keyPoints: [
        `八字格局与赛道：月令【${bazi.patternName}】，扶抑参考喜用为【${fav1}、${fav2}】，现代行业参考可侧重 ${[...g1.industries.slice(0, 2), ...g2.industries.slice(0, 2)].join("、")} 等领域。`,
        ...(shiyeZw
          ? [`紫微事业宫（含借星安宫）：坐【${shiyeZw.starsLabel}】，${shiyeZw.hasJi || shiyeZw.hasSha ? "工作中易遇流程反复或高难度攻坚任务，适合借专业壁垒立身而非盲目跳槽" : shiyeZw.hasLu ? "三方吉化有力，具备清晰的职业进阶与口碑变现势能" : "星气稳健，重在深耕本业积累复利"}。`]
          : []),
      ],
      actionAdvice: [
        `跳槽准则：骑驴找马，优先选择方位偏【${g1.direction}】或业务属性带【${fav1}/${fav2}】的团队。`,
        `合作模式：${bazi.strengthScore >= 52 ? "适合带小团队攻坚拿结果分成，注意克制锋芒留足人情余地" : "寻找执行力强、能为你补足抗压短板的搭档并肩作战"}。`,
        `近期窗口：短期谈工作或投递沟通，可优先借力本周红榜日【${bestDays[0].dateYmd}（${bestDays[0].weekday}）】。`,
      ],
      evidences,
    },
    wealth: {
      topic: "wealth",
      topicLabel: "财运搞钱模式与破财防线",
      verdictBadge: wealthVerdict,
      consensusTag: buildConsensusTag(effectiveSchool, ziwei, wealthBaziPol, caiboZw?.polarity ?? null),
      conclusion:
        bazi.patternName.includes("偏财") || bazi.patternName.includes("伤官") || (ziwei?.patterns.some((p) => p.includes("贪") || p.includes("禄马")) ?? false)
          ? `你的财源带有明显的“以智生财 / 跨界弹性回报”特征，正业之外易凭专业溢价、项目分成或人脉资源获利，但赚到后须立刻转化为稳健资产锁住。`
          : `你的财富密码重在“正财深耕与复利滚雪球”，靠专业口碑、稳健主业与长期资产配置积累的钱最厚实，切忌跟风高杠杆短线投机。`,
      keyPoints: [
        `八字财星诊断：日主【${bazi.dayMaster}${bazi.dayElement}】配【${bazi.patternName}】，${bazi.strengthScore >= 48 ? "身强足以任财，只要赛道选对、行运逢财食即可放手变现" : "最忌“财多身弱”贪多嚼不烂，提升自身核心议价权比盲目追风口更赚钱"}。`,
        ...(caiboZw
          ? [`紫微财帛宫（含借星安宫）：坐【${caiboZw.starsLabel}】，${caiboZw.hasJi || caiboZw.hasSha ? "现金流进出波动较大，切记“见好就收、专款储蓄”" : caiboZw.hasLu ? "财星得吉化助益，求财路径清晰" : "以稳健规划、守成积聚为佳"}。`]
          : []),
      ],
      actionAdvice: [
        `搞钱抓手：用你的核心特质（${sp.title}）绑定高价值客户或作品，做时间的朋友。`,
        `守财铁律：减少情绪化消费与人情借贷担保；逢流月流日见“劫财/化忌”时，主动用进修、体检或置办刚需工具做“喜耗”应象。`,
        `短期避坑：本周${cautionDays[0] ? `【${cautionDays[0].weekday}】` : "气机偏弱日"}不宜做冲动大额支出或盲目建仓。`,
      ],
      evidences,
    },
    love: {
      topic: "love",
      topicLabel: "感情正缘特征与相处之道",
      verdictBadge: loveVerdict,
      consensusTag: buildConsensusTag(effectiveSchool, ziwei, loveBaziPol, loveZwPol),
      conclusion: loveConclusion,
      keyPoints: [
        `八字夫妻宫：日支【${bazi.pillars.day.zhi}(${dayBranchEl})】藏干（${bazi.pillars.day.hidden.join("、")}），${spousePalFav ? "夫妻宫五行契合扶抑喜用，伴侣多能提供实质情绪或现实托底" : "夫妻宫五行偏重磨合，需在相处中学会换位与松弛"}；${hasTaohua ? "命带咸池桃花，异性缘佳但须甄别三观一致的正缘" : "感情态度重长情与实质行动"}。`,
        ...(fuqiZw
          ? [`紫微夫妻宫（含借星安宫）：坐【${fuqiZw.starsLabel}】，${fuqiZw.hasJi || fuqiZw.hasSha ? "见化忌或双煞冲扰，中州派主张晚婚或各自专注事业、留足独立空间以化解正面摩擦" : fuqiZw.hasGuke ? "见武曲/七杀/破军/天梁类刚毅或孤克之星，伴侣多有主见魄力，相处宜刚柔相济、互敬边界" : "星气平和有情，彼此尊重边界则琴瑟和鸣"}。`]
          : []),
      ],
      actionAdvice: [
        `单身寻缘：多在与【${fav1}、${fav2}】相关的学习圈、行业社群或朋友引荐场景中接触同频之人。`,
        `相处心法：遇到分歧时警惕“${sp.blindspot.split("，")[0]}”，把冷战猜测换成坦诚表达需求。`,
        `沟通吉日：近期适合约会破冰或深度谈心的日子是【${bestDays[0].dateYmd}（${bestDays[0].weekday}）】。`,
      ],
      evidences,
    },
    timing: {
      topic: "timing",
      topicLabel: "近期 7 日关键事项择日指南",
      verdictBadge: "择吉而动",
      consensusTag:
        effectiveSchool === "combined" && ziwei
          ? "八字流日 × 紫微流日飞星合算"
          : effectiveSchool === "ziwei"
          ? "中州派紫微流日飞星推演"
          : "子平八字流日干支推演",
      conclusion: `综合未来 7 天八字流日干支喜忌与紫微流日飞星，相对顺畅的推进窗口在【${bestDays.map((d) => `${d.dateYmd}(${d.weekday})`).join("、")}】。`,
      keyPoints: [
        `首选发力日：${bestDays[0].dateYmd}（${bestDays[0].weekday}，启发式能量 ${bestDays[0].score} 分）—— ${bestDays[0].reason}。`,
        ...(bestDays[1]
          ? [`次选推进日：${bestDays[1].dateYmd}（${bestDays[1].weekday}，启发式能量 ${bestDays[1].score} 分）—— ${bestDays[1].reason}。`]
          : []),
        ...(cautionDays[0]
          ? [`重点避坑日：${cautionDays[0].dateYmd}（${cautionDays[0].weekday}，启发式能量 ${cautionDays[0].score} 分）—— ${cautionDays[0].reason}。`]
          : []),
      ],
      actionAdvice: [
        `重要谈判、签约、发布、表白或远行优先排入红榜高光日。`,
        `避坑日适合做内部整理、复盘核对与休息蓄能，不急于下最终决断。`,
        `如涉重大具体决策，可在下方输入框描述具体背景进行一事一断深聊。`,
      ],
      evidences,
    },
  };

  const annualMonths = computeAnnualMonths(
    now,
    bazi,
    effectiveSchool === "bazi" ? null : ziwei
  );
  const ziweiPalaceNotes =
    effectiveSchool !== "bazi" && ziwei ? recallZhongzhouPalaceNotes(ziwei) : [];

  return {
    effectiveSchool,
    downgradeNotice,
    calibration,
    bazi,
    ziwei: effectiveSchool === "bazi" ? null : ziwei,
    sourceMeta: {
      chartEngine: "标准历法与典籍原规（lunar-typescript +《三命通会》神煞合冲 + 王亭之中州派安星/三层四化/借星/斗君流月）",
      classicalDirect: "经典原典直引（《穷通宝鉴》120组调候、《滴天髓》十干原诀、《三命通会》格局、《中州派讲义》星系落宫精断）",
      heuristicScoring: "启发式量化模型（身强弱百分比、每日 38–95 能量分与 7 日红黑榜排序为现代辅助量化，非古籍固有分值）",
      modernCopy: "现代场景参考文案（行业建议、日常宜忌与行动处方系基于五行/十神象义转译的现代决策参考）",
    },
    persona: {
      archetype,
      verifyTraits,
      favorableGuide: {
        elements: bazi.favorableElements,
        tiaohouText,
        industries: [...g1.industries.slice(0, 3), ...g2.industries.slice(0, 2)],
        directions: [g1.direction, g2.direction],
        dailyTips: g1.tip,
      },
      currentCycleSummary,
    },
    today: { ...todayBase, masterTip, consensusTag: todayConsensus },
    weekly: {
      averageScore: avgScore,
      summary: weeklySummary,
      bestDays,
      cautionDays,
      days,
    },
    annualMonths,
    ziweiPalaceNotes,
    topics,
    evidences,
  };
}

// ---- Build Master Prompt for BYOK / Invite Code / MCP AI Deep Consultation ----
export function buildMasterLlmPrompts(
  reading: FullReadingResult,
  question: string,
  history: { role: "user" | "assistant"; content: string }[] = [],
  wikiRetrieval?: WikiRetrievalResult
) {
  const schoolDesc =
    reading.effectiveSchool === "combined"
      ? "【双轨合参模式】同时运用子平八字（《三命通会》《滴天髓》《穷通宝鉴》）与香港王亭之《中州派紫微斗数》分别独立推演，再交叉对账（一致处标为高置信共识，差异处拆解外在际遇与内在心理维度，绝不硬揉乱编）。"
      : reading.effectiveSchool === "ziwei"
      ? "【纯中州派紫微斗数模式】严格遵循王亭之《中州派紫微斗数》法则（三方四正、借星安宫双关键、星曜互涉、见星寻偶、中州独门四化及流曜冲会），不混杂八字术语。"
      : "【纯子平八字模式】严格遵循《穷通宝鉴》调候、《滴天髓》气势旺衰与《三命通会》月令格局法则（寒冬盛夏调候为急，平月格局扶抑为主）。";

  const p = reading.bazi.pillars;
  const baziSummary =
    `四柱：年【${p.year.gan}${p.year.zhi}(${p.year.tenGod})】 月【${p.month.gan}${p.month.zhi}(${p.month.tenGod})】 日【${p.day.gan}${p.day.zhi}(日元)】 ` +
    (p.time ? `时【${p.time.gan}${p.time.zhi}(${p.time.tenGod})】` : "【时辰未知·三柱模式】") +
    ` | 格局：${reading.bazi.patternName} | 强弱：${reading.bazi.strengthLevel}(${reading.bazi.strengthScore}) | 扶抑喜用：${reading.bazi.favorableElements.join("、")} | 忌神：${reading.bazi.avoidElements.join("、")} | 神煞：${reading.bazi.shensha.join("、") || "无特殊"} | 当前大运：${reading.bazi.currentDaYun?.ganZhi ?? "未上运"}` +
    (reading.bazi.natalInteractions.length ? `\n• 八字原局合冲刑害：${reading.bazi.natalInteractions.join("；")}` : "") +
    (reading.bazi.cycleInteractions.length ? `\n• 岁运引动原局：${reading.bazi.cycleInteractions.join("；")}` : "");

  const ziweiSummary = reading.ziwei
    ? `紫微（${reading.ziwei.wuXingJuName}·${reading.ziwei.boardType === "tian" ? "天盘" : reading.ziwei.boardType === "di" ? "地盘" : "人盘"}）：` +
      reading.ziwei.palaces
        .map((pal) => {
          const ms = pal.majorStars.length > 0 ? pal.majorStars : pal.borrowedMajorStars;
          const mStr = ms.map((s) => `${s.name}${s.brightness}${s.sihua ? "(" + s.sihua + ")" : ""}`).join(",") + (pal.majorStars.length === 0 ? "[借]" : "");
          return `${pal.palaceName}[${pal.stem}${pal.branch}]:${mStr || "空"}${pal.auxStars.length ? "+" + pal.auxStars.join(",") : ""}${pal.shaStars.length ? "/煞:" + pal.shaStars.join(",") : ""}`;
        })
        .join(" | ")
    : "（未启用紫微斗数盘）";

  const ziweiDynamicBlock = reading.ziwei
    ? (() => {
        const dl = reading.ziwei.dynamicLayers;
        const fmtSh = (s: typeof dl.daXian.sihua) =>
          `${s.lu.star}禄(${s.lu.palace})、${s.quan.star}权(${s.quan.palace})、${s.ke.star}科(${s.ke.palace})、${s.ji.star}忌(${s.ji.palace})`;
        return [
          `• 中州大限（${dl.daXian.range[0]}-${dl.daXian.range[1]}岁 · 原局${dl.daXian.palaceName}[${dl.daXian.stem}${dl.daXian.branch}]）：大限四化 ${fmtSh(dl.daXian.sihua)}｜运羊(${dl.daXian.liuYao.qingYang})/运陀(${dl.daXian.liuYao.tuoLuo})/运禄(${dl.daXian.liuYao.luCun})/运马(${dl.daXian.liuYao.tianMa})`,
          `• 中州流年（${dl.liuNian.yearGanZhi}年 · 入原局${dl.liuNian.palaceName}[${dl.liuNian.branch}]）：流年四化 ${fmtSh(dl.liuNian.sihua)}｜流羊(${dl.liuNian.liuYao.qingYang})/流陀(${dl.liuNian.liuYao.tuoLuo})/流禄(${dl.liuNian.liuYao.luCun})/流马(${dl.liuNian.liuYao.tianMa})`,
          ...(dl.overlapAlerts.length ? [`• 中州三层叠冲预警：${dl.overlapAlerts.join("；")}`] : []),
        ].join("\n");
      })()
    : "";

  const cycleSummary = [
    `• 当前大运：${reading.persona.currentCycleSummary}`,
    ...reading.topics.year.keyPoints.slice(0, 2).map((kp) => `• ${kp}`),
    ...(ziweiDynamicBlock ? [ziweiDynamicBlock] : []),
  ].join("\n");

  const annualMonthsSummary = reading.annualMonths
    .map(
      (m) =>
        `${m.isCurrent ? "★" : " "}第${m.monthIndex}月(${m.jieQiName} ${m.solarRange}) ${m.monthGanZhi}[${m.baziTenGod}] ${m.baziNote}${
          m.ziweiPalace ? ` | 紫微流月入${m.ziweiPalace}(${m.ziweiSihuaBrief})` : ""
        }`
    )
    .join("\n");

  const starPalaceBlock =
    reading.ziweiPalaceNotes.length > 0
      ? `\n\n【中州派命/财/官/夫星系落宫原典精断】\n` +
        reading.ziweiPalaceNotes
          .map(
            (n) =>
              `• ${n.palaceName}（${n.starsLabel}）：${n.coreRule}${
                n.dynamicModifier ? `［盘面提示：${n.dynamicModifier}］` : ""
              }`
          )
          .join("\n")
      : "";

  const weeklySummary = reading.weekly.days
    .map(
      (d) =>
        `${d.dateYmd}(${d.weekday}) ${d.dayGanZhi}[${d.baziTenGod}] ${d.score}分(${d.level})${d.ziweiFlow ? ` 流日入${d.ziweiFlow.liuRiOriginalPalace}[流忌:${d.ziweiFlow.liuRiSihua.ji}]` : ""}`
    )
    .join("\n");

  const evidenceBlock = reading.evidences
    .map((e, idx) => `${idx + 1}. 【${e.source}】${e.title}：${e.excerpt}`)
    .join("\n");

  const wikiSection = wikiRetrieval?.promptBlock
    ? `\n\n【本次 LLM Wiki 自主翻阅的典籍正文与[[双链]]关联（${
        wikiRetrieval.mode === "llm-wiki" ? "LLM 索引选读" : "图谱双链匹配"
      }：${wikiRetrieval.reason}）】\n${wikiRetrieval.promptBlock}`
    : "";

  const systemPrompt = `你是一位深谙中国传统命理经典的现代个人命运决策顾问。
当前分析流派模式：${schoolDesc}

你必须严格基于下方系统精算的【零幻觉命盘数据】、【岁运流年明细】与【本次 LLM Wiki 翻阅的典籍正文】为用户提供解答，严禁自行重新排盘、篡改干支星曜或编造未提供的古籍条文！

输出风格铁律：
1. **结论先行，直给答案**：针对用户具体问题，第一段直接给出清晰的倾向判断、核心时机窗口与关键卡点，拒绝模棱两可的正确的废话。
2. **全程说现代人话**：把深奥术语翻译成现代职场、财务、情感与心理语言（术语仅在括号内极少量点缀说明原因）。
3. **非宿命论，重行动处方**：秉承王亭之中州派“不认宿命、知机趋避”精神，给出 3 条具体可执行的现实行动建议。
4. **有理有据**：在结尾用简短 2～3 行点明本次推演实际援引的经典词条与核心法则，增强可信度。`;

  const contextMessage = `【用户精准排盘数据（${reading.calibration.trueSolarYmdHm} 真太阳时）】
• 八字盘：${baziSummary}
• 紫微盘：${ziweiSummary}

【大运与今年（${reading.today.yearGanZhi}年）流年三层精算】
${cycleSummary}

【今年 12 个节气流月精算表（★为当前流月）】
${annualMonthsSummary}

【今日（${reading.today.dateYmd}）与未来7日流日精算】
${weeklySummary}

【基石原典速查（调候/十干/命宫四化）】
${evidenceBlock}${starPalaceBlock}${wikiSection}

【用户当前提问】
${question}`;

  return {
    systemPrompt,
    messages: [
      ...history.slice(-6),
      { role: "user" as const, content: contextMessage },
    ],
  };
}
