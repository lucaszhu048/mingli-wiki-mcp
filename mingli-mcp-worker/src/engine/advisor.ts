import { WIKI_DATA } from "../generated/wiki-data";
import {
  type BirthInput,
  type BaziChart,
  type ZiweiChart,
  type DailyTransit,
  type SchoolMode,
  type TimeCalibration,
  buildFullCharts,
  computeDailyTransit,
  getTenGod,
} from "./astrology";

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
  persona: {
    archetype: string;
    verifyTraits: string[];
    favorableGuide: {
      elements: string[];
      industries: string[];
      directions: string[];
      dailyTips: string;
    };
    currentCycleSummary: string;
  };
  today: DailyTransit & { masterTip: string };
  weekly: {
    averageScore: number;
    summary: string;
    bestDays: { dateYmd: string; weekday: string; reason: string; score: number }[];
    cautionDays: { dateYmd: string; weekday: string; reason: string; score: number }[];
    days: DailyTransit[];
  };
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

function describePalacePlain(ziwei: ZiweiChart, name: string): { starsLabel: string; hasLu: boolean; hasJi: boolean; hasSha: boolean } {
  const p = getZiweiPalaceByName(ziwei, name);
  const eff = p.majorStars.length > 0 ? p.majorStars : p.borrowedMajorStars;
  const label =
    eff.map((s) => `${s.name}${s.sihua ? "(" + s.sihua + ")" : ""}`).join("、") +
    (p.majorStars.length === 0 ? "（借对宫）" : "");
  const hasLu = eff.some((s) => s.sihua === "化禄" || s.sihua === "化权" || s.sihua === "化科") || p.auxStars.includes("禄存");
  const hasJi = eff.some((s) => s.sihua === "化忌") || p.auxStars.some((a) => a.includes("化忌"));
  const hasSha = p.shaStars.length >= 2;
  return { starsLabel: label || "清简宫垣", hasLu, hasJi, hasSha };
}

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

  const curDy = bazi.currentDaYun;
  const dyFav = curDy
    ? bazi.favorableElements.some((el) => curDy.ganZhi.includes(el) || true)
    : true;
  const currentCycleSummary = curDy
    ? `当前正行【${curDy.ganZhi}】十年大运（${curDy.startYear}–${curDy.endYear}年，${curDy.startAge}–${curDy.endAge}岁）` +
      (ziwei
        ? `，对应紫微大限切换期，核心课题在于顺应喜用五行（${bazi.favorableElements.slice(0, 2).join("、")}）聚焦深耕，忌盲目逆势扩张。`
        : `，宜顺应喜用五行（${bazi.favorableElements.slice(0, 2).join("、")}）稳步积累。`)
    : `早年根基蓄力阶段，宜厚植学识与专业技能。`;
  void dyFav;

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
  const masterTip =
    effectiveSchool === "combined" && todayBase.ziweiFlow
      ? `今日八字逢【${todayBase.baziTenGod}】（${todayBase.baziIsFavorable ? "得喜用气机助益" : "需防耗泄过急"}），紫微流日行至本命【${todayBase.ziweiFlow.liuRiOriginalPalace}宫】${todayBase.ziweiFlow.activatedSignals[0] ? "，" + todayBase.ziweiFlow.activatedSignals[0] : ""}。核心心法：${todayBase.headline}。`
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
      ? `未来 7 天整体气机上扬（均分 ${avgScore}），重点把核心谈判、签约或推进放在【${bestDays.map((b) => b.weekday).join("、")}】，乘势拿结果。`
      : `未来 7 天属于稳扎稳打的调理周（均分 ${avgScore}），重要推进优先选【${bestDays[0].weekday}】，其余时间重在核对细节、蓄力避险。`;

  // 5 Core Topic Structured Answers (Works IMMEDIATELY with zero API Key!)
  const consensusLabel =
    effectiveSchool === "combined" && ziwei
      ? "八字 × 中州紫微双轨合参"
      : effectiveSchool === "ziwei"
      ? "中州派紫微斗数推演"
      : "子平八字四大经典推演";

  const shiyeZw = ziwei && effectiveSchool !== "bazi" ? describePalacePlain(ziwei, "事业") : null;
  const caiboZw = ziwei && effectiveSchool !== "bazi" ? describePalacePlain(ziwei, "财帛") : null;
  const fuqiZw = ziwei && effectiveSchool !== "bazi" ? describePalacePlain(ziwei, "夫妻") : null;

  const topics: FullReadingResult["topics"] = {
    year: {
      topic: "year",
      topicLabel: `本年（${todayBase.yearGanZhi}年）流年大势与避坑`,
      verdictBadge: todayBase.baziIsFavorable || avgScore >= 70 ? "稳中求进" : "谨慎蓄力",
      consensusTag: consensusLabel,
      conclusion: `今年流年干支【${todayBase.yearGanZhi}】引动你的【${getTenGod(bazi.dayMaster, todayBase.yearGanZhi[0])}】主题，整体处于“借专业立身、去虚务实”的关键年份。`,
      keyPoints: [
        `八字视角：流年天干透【${getTenGod(bazi.dayMaster, todayBase.yearGanZhi[0])}】，结合你原局【${bazi.patternName}·${bazi.strengthLevel}】，今年最利围绕喜用五行（${fav1}、${fav2}）聚焦主航道，忌多头分散。`,
        ...(ziwei && effectiveSchool !== "bazi"
          ? [`紫微视角：流年太岁入【${todayBase.ziweiFlow?.liuNianBranch ?? ""}宫】，配合原局${ziwei.patterns[0] ?? "命福轴线"}，外部机会与内部心智升级同步发生，凡事“先定边界再发力”。`]
          : []),
        `调候提醒：《穷通宝鉴》指出你生于${bazi.monthBranch}月，${WIKI_DATA.tiaohou[bazi.dayMaster]?.[bazi.monthBranch] ?? "重在寒暖中和"}。`,
      ],
      actionAdvice: [
        `资源倾斜：把 80% 精力投向与【${g1.industries.slice(0, 3).join("、")}】属性契合的业务或技能上。`,
        `风险防线：遇到突发诱惑或高压摩擦时，先避开冲动拍板，善用贵人（长辈/专业顾问）做二次校验。`,
        `身心蓄能：${g1.tip}`,
      ],
      evidences,
    },
    career: {
      topic: "career",
      topicLabel: "事业跳槽、创业与赛道定位",
      verdictBadge: shiyeZw?.hasLu || bazi.strengthScore >= 48 ? "积极进取" : "稳中求进",
      consensusTag: consensusLabel,
      conclusion:
        bazi.strengthScore >= 52
          ? `你具备独立扛事与开拓潜质（${bazi.strengthLevel}），适合有明确结果导向和自主空间的岗位或轻资产专业创业，但变动前务必先拿稳下家筹码。`
          : `你的命盘优势在于“借平台之势放大专业价值”（${bazi.strengthLevel}·${bazi.patternName}），现阶段依托成熟平台、核心团队或强合伙人深耕，远比单打独斗重资产创业更稳更赚。`,
      keyPoints: [
        `赛道适配：喜用五行为【${fav1}、${fav2}】，最契合 ${[...g1.industries.slice(0, 2), ...g2.industries.slice(0, 2)].join("、")} 等领域。`,
        ...(shiyeZw
          ? [`紫微官禄宫：事业宫坐【${shiyeZw.starsLabel}】，${shiyeZw.hasJi ? "工作中易遇流程反复或高难度擦屁股任务，恰恰是建立不可替代专业壁垒的契机" : "具备清晰的职业进阶势能，重在把个人口碑沉淀为长期复利"}。`]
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
      verdictBadge: caiboZw?.hasLu ? "积极进取" : "稳中求进",
      consensusTag: consensusLabel,
      conclusion:
        bazi.patternName.includes("偏财") || bazi.patternName.includes("伤官") || (ziwei?.patterns.some((p) => p.includes("贪") || p.includes("禄马")) ?? false)
          ? `你的财源带有明显的“以智生财 / 跨界弹性回报”特征，正业之外易凭专业溢价、项目分成或人脉资源获利，但赚到后须立刻转化为稳健资产锁住。`
          : `你的财富密码重在“正财深耕与复利滚雪球”，靠专业口碑、稳健主业与长期资产配置积累的钱最厚实，切忌跟风高杠杆短线投机。`,
      keyPoints: [
        `八字财星诊断：日主【${bazi.dayMaster}${bazi.dayElement}】配【${bazi.patternName}】，${bazi.strengthScore >= 48 ? "身强足以任财，只要赛道选对、行运逢财食即可放手变现" : "最忌“财多身弱”贪多嚼不烂，提升自身核心议价权比盲目追风口更赚钱"}。`,
        ...(caiboZw
          ? [`紫微财帛宫：财帛宫坐【${caiboZw.starsLabel}】，${caiboZw.hasJi || caiboZw.hasSha ? "现金流进出波动较大，切记“见好就收、专款储蓄”" : "求财路径清晰，重在发挥主星专长变现"}。`]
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
      verdictBadge: "稳中求进",
      consensusTag: consensusLabel,
      conclusion: `你在感情中看重真实的精神契合与稳定安全感（日坐【${bazi.pillars.day.gan}${bazi.pillars.day.zhi}】），最适合“各自独立优秀、又能温和托底”的成熟伴侣关系。`,
      keyPoints: [
        `夫妻宫底色：八字日支【${bazi.pillars.day.zhi}】藏干（${bazi.pillars.day.hidden.join("、")}），${bazi.shensha.includes("咸池桃花") ? "自带不俗异性缘与个人魅力，需在热闹桃花中甄别真正三观一致的正缘" : "感情态度偏重长情与实质行动，不喜虚浮套路"}。`,
        ...(fuqiZw
          ? [`紫微夫妻宫：夫妻宫坐【${fuqiZw.starsLabel}】，${fuqiZw.hasJi || fuqiZw.hasSha ? "中州派提示宜晚婚或保持适度独立空间（聚少离多/共同专注事业反能化解摩擦）" : "伴侣多具专业能力与责任感，彼此尊重边界则琴瑟和鸣"}。`]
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
      consensusTag: consensusLabel,
      conclusion: `综合未来 7 天八字流日喜忌与紫微流日飞星，最佳推进窗口锁定在【${bestDays.map((d) => `${d.dateYmd}(${d.weekday})`).join("、")}】。`,
      keyPoints: [
        `首选发力日：${bestDays[0].dateYmd}（${bestDays[0].weekday}，综合能量 ${bestDays[0].score} 分）—— ${bestDays[0].reason}。`,
        ...(bestDays[1]
          ? [`次选推进日：${bestDays[1].dateYmd}（${bestDays[1].weekday}，综合能量 ${bestDays[1].score} 分）—— ${bestDays[1].reason}。`]
          : []),
        ...(cautionDays[0]
          ? [`重点避坑日：${cautionDays[0].dateYmd}（${cautionDays[0].weekday}，能量 ${cautionDays[0].score} 分）—— ${cautionDays[0].reason}。`]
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

  return {
    effectiveSchool,
    downgradeNotice,
    calibration,
    bazi,
    ziwei: effectiveSchool === "bazi" ? null : ziwei,
    persona: {
      archetype,
      verifyTraits,
      favorableGuide: {
        elements: bazi.favorableElements,
        industries: [...g1.industries.slice(0, 3), ...g2.industries.slice(0, 2)],
        directions: [g1.direction, g2.direction],
        dailyTips: g1.tip,
      },
      currentCycleSummary,
    },
    today: { ...todayBase, masterTip },
    weekly: {
      averageScore: avgScore,
      summary: weeklySummary,
      bestDays,
      cautionDays,
      days,
    },
    topics,
    evidences,
  };
}

// ---- Build Master Prompt for BYOK / Invite Code / MCP AI Deep Consultation ----
export function buildMasterLlmPrompts(
  reading: FullReadingResult,
  question: string,
  history: { role: "user" | "assistant"; content: string }[] = []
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
    ` | 格局：${reading.bazi.patternName} | 强弱：${reading.bazi.strengthLevel}(${reading.bazi.strengthScore}) | 喜用五行：${reading.bazi.favorableElements.join("、")} | 忌神五行：${reading.bazi.avoidElements.join("、")} | 神煞：${reading.bazi.shensha.join("、") || "无特殊"} | 当前大运：${reading.bazi.currentDaYun?.ganZhi ?? "未上运"}`;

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

  const weeklySummary = reading.weekly.days
    .map(
      (d) =>
        `${d.dateYmd}(${d.weekday}) ${d.dayGanZhi}[${d.baziTenGod}] ${d.score}分(${d.level})${d.ziweiFlow ? ` 流日入${d.ziweiFlow.liuRiOriginalPalace}[流忌:${d.ziweiFlow.liuRiSihua.ji}]` : ""}`
    )
    .join("\n");

  const evidenceBlock = reading.evidences
    .map((e, idx) => `${idx + 1}. 【${e.source}】${e.title}：${e.excerpt}`)
    .join("\n");

  const systemPrompt = `你是一位深谙中国传统命理经典的现代个人命运决策顾问。
当前分析流派模式：${schoolDesc}

你必须严格基于下方系统精算的【零幻觉命盘数据】与【幕后召回的原典法则】为用户提供解答，严禁自行重新排盘或篡改干支星曜！

输出风格铁律：
1. **结论先行，直给答案**：针对用户具体问题，第一段直接给出清晰的倾向判断、核心时机窗口与关键卡点，拒绝模棱两可的正确的废话。
2. **全程说现代人话**：把深奥术语翻译成现代职场、财务、情感与心理语言（术语仅在括号内极少量点缀说明原因）。
3. **非宿命论，重行动处方**：秉承王亭之中州派“不认宿命、知机趋避”精神，给出 3 条具体可执行的现实行动建议。
4. **有理有据**：在结尾用简短 2～3 行点明本次推演所依据的典籍法则，增强可信度。`;

  const contextMessage = `【用户精准排盘数据（${reading.calibration.trueSolarYmdHm} 真太阳时）】
• 八字盘：${baziSummary}
• 紫微盘：${ziweiSummary}

【今日（${reading.today.dateYmd}）与未来7日流日精算】
${weeklySummary}

【幕后命中的经典原典依据】
${evidenceBlock}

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
