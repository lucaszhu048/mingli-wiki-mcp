import { Solar, Lunar } from "lunar-typescript";
import {
  CITIES,
  LOCATION_GROUPS,
  findLocation,
  type CityInfo,
  type LocationRegion,
} from "./locations";

export { CITIES, LOCATION_GROUPS, findLocation, type CityInfo, type LocationRegion };

export type Gender = "male" | "female";
export type CalendarType = "solar" | "lunar";
export type SchoolMode = "combined" | "bazi" | "ziwei";
export type ZiweiBoardType = "tian" | "di" | "ren";

export interface BirthInput {
  calendar: CalendarType;
  year: number;
  month: number;
  day: number;
  isLeapMonth?: boolean;
  hour?: number | null; // null/undefined when birth time is unknown
  minute?: number | null;
  gender: Gender;
  city?: string;
  longitude?: number | null; // optional custom longitude (-180..180, East positive)
  tzOffset?: number | null; // optional standard UTC offset in hours (default 8)
  boardType?: ZiweiBoardType;
}

const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"] as const;
const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"] as const;

export const STEM_ELEMENT: Record<string, string> = {
  甲: "木", 乙: "木", 丙: "火", 丁: "火", 戊: "土",
  己: "土", 庚: "金", 辛: "金", 壬: "水", 癸: "水",
};
const STEM_YANG: Record<string, boolean> = {
  甲: true, 乙: false, 丙: true, 丁: false, 戊: true,
  己: false, 庚: true, 辛: false, 壬: true, 癸: false,
};
export const BRANCH_ELEMENT: Record<string, string> = {
  子: "水", 丑: "土", 寅: "木", 卯: "木", 辰: "土", 巳: "火",
  午: "火", 未: "土", 申: "金", 酉: "金", 戌: "土", 亥: "水",
};
const BRANCH_HIDDEN: Record<string, string[]> = {
  子: ["癸"],
  丑: ["己", "癸", "辛"],
  寅: ["甲", "丙", "戊"],
  卯: ["乙"],
  辰: ["戊", "乙", "癸"],
  巳: ["丙", "戊", "庚"],
  午: ["丁", "己"],
  未: ["己", "丁", "乙"],
  申: ["庚", "壬", "戊"],
  酉: ["辛"],
  戌: ["戊", "辛", "丁"],
  亥: ["壬", "甲"],
};

const PRODUCE: Record<string, string> = { 木: "火", 火: "土", 土: "金", 金: "水", 水: "木" };
const CONTROL: Record<string, string> = { 木: "土", 土: "水", 水: "火", 火: "金", 金: "木" };

export function getTenGod(dayStem: string, targetStem: string): string {
  const meEl = STEM_ELEMENT[dayStem];
  const tgEl = STEM_ELEMENT[targetStem];
  const samePol = STEM_YANG[dayStem] === STEM_YANG[targetStem];
  if (meEl === tgEl) return samePol ? "比肩" : "劫财";
  if (PRODUCE[meEl] === tgEl) return samePol ? "食神" : "伤官";
  if (PRODUCE[tgEl] === meEl) return samePol ? "偏印" : "正印";
  if (CONTROL[meEl] === tgEl) return samePol ? "偏财" : "正财";
  if (CONTROL[tgEl] === meEl) return samePol ? "七煞" : "正官";
  return "比肩";
}

// Check historical Daylight Saving Time (per Zhongzhou lecture notes & Greater China DST history)
function checkHistoricalDst(y: number, m: number, d: number, region: LocationRegion): boolean {
  const md = m * 100 + d;
  if (region === "mainland") {
    if (y === 1986 && md >= 504 && md <= 914) return true;
    if (y >= 1987 && y <= 1991 && md >= 412 && md <= 915) return true;
    return false;
  }
  if (region === "hk" || region === "mo") {
    if (y === 1941 && md >= 401 && md <= 930) return true;
    if (y >= 1946 && y <= 1976 && md >= 418 && md <= 1020) return true;
    if (y === 1979 && md >= 513 && md <= 1021) return true;
    return false;
  }
  if (region === "tw") {
    if (y >= 1945 && y <= 1961 && md >= 401 && md <= 930) return true;
    if (y >= 1974 && y <= 1975 && md >= 401 && md <= 930) return true;
    if (y === 1979 && md >= 701 && md <= 930) return true;
    return false;
  }
  // Overseas cities vary widely by country/year; user is prompted in UI if born during local DST
  return false;
}

// Equation of Time approximation (minutes)
function equationOfTimeMinutes(dayOfYear: number): number {
  const b = ((2 * Math.PI) / 365) * (dayOfYear - 81);
  return 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
}

export interface TimeCalibration {
  hasBirthTime: boolean;
  city: string;
  longitude: number;
  dstDeducted: boolean;
  offsetMinutes: number;
  trueSolarYmdHm: string;
  shichenBranch: string;
  shichenIndex: number;
  boundaryHint: "none" | "head" | "tail"; // 中州派时头(地盘)/时尾(人盘)提示
}

export interface BaziChart {
  hasTimePillar: boolean;
  pillars: {
    year: { gan: string; zhi: string; nayin: string; tenGod: string; hidden: string[] };
    month: { gan: string; zhi: string; nayin: string; tenGod: string; hidden: string[] };
    day: { gan: string; zhi: string; nayin: string; tenGod: string; hidden: string[] };
    time: { gan: string; zhi: string; nayin: string; tenGod: string; hidden: string[] } | null;
  };
  dayMaster: string;
  dayElement: string;
  dayPolarity: "阳" | "阴";
  monthBranch: string;
  elementScores: Record<string, number>;
  strengthScore: number; // 0..100
  strengthLevel: "身强" | "中和偏强" | "中和偏弱" | "身弱" | "专旺/从强倾向" | "从弱倾向";
  favorableElements: string[];
  avoidElements: string[];
  patternName: string;
  shensha: string[];
  kongWang: string[];
  natalInteractions: string[]; // 原局四柱内部：天干五合、地支六合/三合/六冲/三刑/六害
  cycleInteractions: string[]; // 当前大运与今年流年对原局四柱的合冲刑害引动
  daYunStartAge: number;
  daYunList: { ganZhi: string; startAge: number; endAge: number; startYear: number; endYear: number }[];
  currentDaYun: { ganZhi: string; startAge: number; endAge: number; startYear: number; endYear: number } | null;
}

// ---- Zhongzhou Zi Wei Dou Shu Types ----
export const PALACE_NAMES = [
  "命宫", "兄弟", "夫妻", "子女", "财帛", "疾厄",
  "迁移", "交友", "事业", "田宅", "福德", "父母",
] as const;

export const ZHONGZHOU_SIHUA: Record<string, { lu: string; quan: string; ke: string; ji: string }> = {
  甲: { lu: "廉贞", quan: "破军", ke: "武曲", ji: "太阳" },
  乙: { lu: "天机", quan: "天梁", ke: "紫微", ji: "太阴" },
  丙: { lu: "天同", quan: "天机", ke: "文昌", ji: "廉贞" },
  丁: { lu: "太阴", quan: "天同", ke: "天机", ji: "巨门" },
  戊: { lu: "贪狼", quan: "太阴", ke: "太阳", ji: "天机" }, // 中州派独门：太阳化科
  己: { lu: "武曲", quan: "贪狼", ke: "天梁", ji: "文曲" },
  庚: { lu: "太阳", quan: "武曲", ke: "天府", ji: "天同" }, // 中州派独门：天府化科
  辛: { lu: "巨门", quan: "太阳", ke: "文曲", ji: "文昌" },
  壬: { lu: "天梁", quan: "紫微", ke: "天府", ji: "武曲" }, // 中州派独门：天府化科
  癸: { lu: "破军", quan: "巨门", ke: "太阴", ji: "贪狼" },
};

const STAR_BRIGHTNESS: Record<string, Record<string, string>> = {
  紫微: { 丑: "庙", 午: "庙", 未: "庙", 寅: "旺", 申: "旺", 巳: "旺", 亥: "旺", 子: "平", 卯: "平", 酉: "平", 辰: "不喜", 戌: "不喜" },
  天机: { 子: "庙", 午: "庙", 辰: "旺", 戌: "旺", 卯: "旺", 酉: "旺", 寅: "平", 申: "平", 巳: "平", 亥: "平", 丑: "陷", 未: "陷" },
  太阳: { 卯: "庙", 午: "庙", 寅: "旺", 辰: "旺", 巳: "旺", 未: "平", 申: "平", 酉: "闲", 戌: "陷", 亥: "陷", 子: "陷", 丑: "陷" },
  武曲: { 辰: "庙", 戌: "庙", 丑: "庙", 未: "庙", 子: "旺", 午: "旺", 寅: "闲", 申: "平", 巳: "平", 亥: "平", 酉: "平", 卯: "陷" },
  天同: { 卯: "庙", 巳: "庙", 亥: "庙", 子: "旺", 申: "旺", 寅: "闲", 辰: "平", 戌: "平", 酉: "平", 丑: "陷", 午: "陷", 未: "陷" },
  廉贞: { 寅: "庙", 未: "庙", 申: "庙", 子: "平", 午: "平", 丑: "利", 卯: "闲", 辰: "利", 酉: "平", 戌: "利", 巳: "陷", 亥: "陷" },
  天府: { 子: "庙", 丑: "庙", 寅: "庙", 辰: "庙", 未: "庙", 戌: "庙", 午: "旺", 申: "得", 巳: "得", 亥: "得", 卯: "平", 酉: "陷" },
  太阴: { 亥: "庙", 子: "庙", 丑: "庙", 酉: "旺", 戌: "旺", 申: "平", 未: "闲", 辰: "陷", 寅: "闲", 卯: "陷", 巳: "陷", 午: "陷" },
  贪狼: { 辰: "庙", 戌: "庙", 丑: "庙", 未: "庙", 子: "旺", 午: "旺", 寅: "平", 申: "平", 卯: "利", 酉: "利", 巳: "陷", 亥: "陷" },
  巨门: { 寅: "庙", 卯: "庙", 申: "庙", 酉: "庙", 子: "旺", 午: "旺", 亥: "旺", 巳: "平", 丑: "闲", 未: "闲", 辰: "陷", 戌: "陷" },
  天相: { 子: "庙", 丑: "庙", 寅: "庙", 午: "旺", 申: "庙", 辰: "得", 戌: "得", 巳: "平", 亥: "平", 未: "闲", 卯: "陷", 酉: "陷" },
  天梁: { 子: "庙", 午: "庙", 寅: "庙", 卯: "庙", 辰: "旺", 戌: "旺", 丑: "旺", 未: "旺", 申: "闲", 巳: "陷", 酉: "陷", 亥: "陷" },
  七杀: { 丑: "庙", 寅: "庙", 申: "庙", 戌: "庙", 子: "旺", 午: "旺", 巳: "平", 亥: "平", 辰: "平", 未: "庙", 卯: "陷", 酉: "陷" },
  破军: { 子: "庙", 午: "庙", 未: "庙", 丑: "旺", 辰: "旺", 戌: "旺", 巳: "闲", 亥: "平", 卯: "闲", 寅: "陷", 申: "陷", 酉: "陷" },
};

export interface ZiweiPalace {
  index: number; // 0=子 .. 11=亥
  branch: string;
  stem: string;
  palaceName: string;
  isBodyPalace: boolean;
  majorStars: { name: string; brightness: string; sihua?: string }[];
  borrowedMajorStars: { name: string; brightness: string; sihua?: string }[]; // 借星安宫（含正曜）
  borrowedAuxStars: string[]; // 中州秘法一：借星安宫须全借对宫辅佐曜
  borrowedShaStars: string[]; // 中州秘法一：借星安宫须全借对宫煞曜
  borrowedMinorStars: string[]; // 中州秘法一：借星安宫须全借对宫杂曜
  auxStars: string[];
  shaStars: string[];
  minorStars: string[];
  daXianRange: [number, number];
}

export interface ZiweiSanFangSummary {
  palaceName: string;
  branch: string;
  stem: string;
  isEmptyBorrowed: boolean;
  selfStars: string;
  oppositePalace: string;
  trinePalaces: string[];
}

export interface ZiweiSihuaLanding {
  lu: { star: string; palace: string; branch: string };
  quan: { star: string; palace: string; branch: string };
  ke: { star: string; palace: string; branch: string };
  ji: { star: string; palace: string; branch: string };
}

export interface ZiweiLiuYaoSet {
  luCun: string; // e.g. "财帛[巳]"
  qingYang: string;
  tuoLuo: string;
  tianMa: string;
  tianKui: string;
  tianYue: string;
}

export interface ZiweiDynamicLayers {
  targetYear: number;
  nominalAge: number;
  daXian: {
    palaceName: string;
    branch: string;
    stem: string;
    range: [number, number];
    sihua: ZiweiSihuaLanding;
    liuYao: ZiweiLiuYaoSet;
  };
  liuNian: {
    yearGanZhi: string;
    branch: string;
    palaceName: string;
    sihua: ZiweiSihuaLanding;
    liuYao: ZiweiLiuYaoSet;
  };
  overlapAlerts: string[]; // 中州派原局×大限×流年三层冲会叠象预警
}

export interface AnnualMonthTransit {
  monthIndex: number; // 1(寅/立春) .. 12(丑/小寒)
  jieQiName: string;
  solarRange: string; // e.g. "2026-02-04~03-04"
  monthGanZhi: string;
  baziTenGod: string;
  baziFavorable: boolean;
  baziNote: string;
  ziweiPalace?: string; // e.g. "事业[午]"
  ziweiSihuaBrief?: string; // e.g. "廉贞禄 / 太阳忌"
  isCurrent: boolean;
}

export interface ZiweiChart {
  boardType: ZiweiBoardType;
  lunarYearGanZhi: string;
  lunarMonthUsed: number;
  lunarDay: number;
  isLeapAdjusted: boolean;
  wuXingJuName: string;
  wuXingJuNum: number; // 2,3,4,5,6
  mingIndex: number;
  shenIndex: number;
  mingBranch: string;
  shenBranch: string;
  yearSihua: { lu: string; quan: string; ke: string; ji: string };
  palaces: ZiweiPalace[]; // length 12, indexed 0=子 .. 11=亥
  patterns: string[];
  keyPalaceSanFang: ZiweiSanFangSummary[];
  dynamicLayers: ZiweiDynamicLayers;
}

export interface DailyTransit {
  dateYmd: string;
  weekday: string;
  lunarStr: string;
  yearGanZhi: string;
  monthGanZhi: string;
  dayGanZhi: string;
  dayStem: string;
  dayBranch: string;
  baziTenGod: string;
  baziDayElement: string;
  baziIsFavorable: boolean;
  baziInteractions: string[];
  ziweiFlow?: {
    daXianPalaceBranch: string;
    daXianStem: string;
    liuNianBranch: string;
    liuYueBranch: string;
    liuRiBranch: string;
    liuRiOriginalPalace: string;
    liuRiStars: string[];
    liuRiSihua: { lu: string; quan: string; ke: string; ji: string };
    activatedSignals: string[];
  };
  score: number; // 35..96
  level: "吉庆高光" | "顺风推进" | "平稳经营" | "谨慎避坑";
  headline: string;
  dos: string[];
  donts: string[];
}

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

// Five-Tiger Formula: given year stem, return 12 palace stems indexed 0=子..11=亥
function getPalaceStems(yearStem: string): string[] {
  const startMap: Record<string, number> = {
    甲: 2, 己: 2, // 丙寅
    乙: 4, 庚: 4, // 戊寅
    丙: 6, 辛: 6, // 庚寅
    丁: 8, 壬: 8, // 壬寅
    戊: 0, 癸: 0, // 甲寅
  };
  const yinStemIdx = startMap[yearStem] ?? 2;
  const res = new Array<string>(12);
  for (let offset = 0; offset < 12; offset++) {
    const branchIdx = mod12(2 + offset); // start from 寅(2)
    res[branchIdx] = STEMS[(yinStemIdx + offset) % 10];
  }
  return res;
}

// WuXingJu from Ming Palace GanZhi NaYin (严格核对王亭之《中州派讲义》L183-L196 六十甲子纳音诀)
function getWuXingJu(stem: string, branch: string): { name: string; num: number } {
  const sIdx = Math.floor(STEMS.indexOf(stem as typeof STEMS[number]) / 2); // 0..4
  const bPair = Math.floor(BRANCHES.indexOf(branch as typeof BRANCHES[number]) / 2); // 0..5
  // 纳音口诀（子丑 / 寅卯 / 辰巳 / 午未 / 申酉 / 戌亥）：
  // 甲乙锦江灯: 金(子丑) 水(寅卯) 火(辰巳) 金(午未) 水(申酉) 火(戌亥)
  // 丙丁没谷田: 水(子丑) 火(寅卯) 土(辰巳) 水(午未) 火(申酉) 土(戌亥)
  // 戊己营堤柳: 火(子丑) 土(寅卯) 木(辰巳) 火(午未) 土(申酉) 木(戌亥)
  // 庚辛挂杖钱: 土(子丑) 木(寅卯) 金(辰巳) 土(午未) 木(申酉) 金(戌亥)
  // 壬癸林钟满: 木(子丑) 金(寅卯) 水(辰巳) 木(午未) 金(申酉) 水(戌亥)
  const table: string[][] = [
    ["金", "水", "火", "金", "水", "火"],
    ["水", "火", "土", "水", "火", "土"],
    ["火", "土", "木", "火", "土", "木"],
    ["土", "木", "金", "土", "木", "金"],
    ["木", "金", "水", "木", "金", "水"],
  ];
  const el = table[sIdx]?.[bPair] ?? "水";
  const juMap: Record<string, { name: string; num: number }> = {
    水: { name: "水二局", num: 2 },
    木: { name: "木三局", num: 3 },
    金: { name: "金四局", num: 4 },
    土: { name: "土五局", num: 5 },
    火: { name: "火六局", num: 6 },
  };
  return juMap[el];
}

// Standard Zi Wei Star Placement (matches Wang Tingzhi's "六五四三二 酉午亥辰丑" & standard mathematical formula)
function getZiweiIndex(lunarDay: number, juNum: number): number {
  let x = 0;
  while ((lunarDay + x) % juNum !== 0) {
    x++;
  }
  const q = (lunarDay + x) / juNum;
  // Starting from 寅(2): advance q - 1 steps; if x is odd, step backward x, if x is even, step forward x
  const base = 2 + (q - 1);
  return x % 2 === 1 ? mod12(base - x) : mod12(base + x);
}

function getLuCunIndex(stem: string): number {
  const map: Record<string, number> = {
    甲: 2, 乙: 3, 丙: 5, 戊: 5, 丁: 6, 己: 6, 庚: 8, 辛: 9, 壬: 11, 癸: 0,
  };
  return map[stem] ?? 2;
}

// Zhongzhou的天魁天钺口诀：甲戊庚牛羊，乙己鼠猴乡，丙丁猪鸡位，壬癸兔蛇藏，六辛逢马虎
function getKuiYueIndices(stem: string): [number, number] {
  const map: Record<string, [number, number]> = {
    甲: [1, 7], 戊: [1, 7], 庚: [1, 7],
    乙: [0, 8], 己: [0, 8],
    丙: [11, 9], 丁: [11, 9],
    壬: [3, 5], 癸: [3, 5],
    辛: [6, 2],
  };
  return map[stem] ?? [1, 7];
}

function getTianMaIndex(branchIdx: number): number {
  // 申(8)子(0)辰(4)->寅(2); 寅(2)午(6)戌(10)->申(8); 巳(5)酉(9)丑(1)->亥(11); 亥(11)卯(3)未(7)->巳(5)
  const mod4 = branchIdx % 4;
  if (mod4 === 0) return 2; // 申子辰 -> 寅
  if (mod4 === 2) return 8; // 寅午戌 -> 申
  if (mod4 === 1) return 11; // 巳酉丑 -> 亥
  return 5; // 亥卯未 -> 巳
}

export function getChinaNow(now = new Date()): Date {
  return new Date(now.getTime() + 8 * 3600 * 1000);
}

export function buildFullCharts(input: BirthInput, targetDate = new Date()) {
  const hasBirthTime = input.hour !== null && input.hour !== undefined;
  const rawHour = hasBirthTime ? input.hour! : 12;
  const rawMinute = hasBirthTime ? (input.minute ?? 0) : 0;

  const cityObj = findLocation(input.city);
  const useCustomLng =
    typeof input.longitude === "number" &&
    Number.isFinite(input.longitude) &&
    input.longitude >= -180 &&
    input.longitude <= 180;
  const effectiveLng = useCustomLng ? input.longitude! : cityObj.lng;
  const effectiveTz =
    useCustomLng &&
    typeof input.tzOffset === "number" &&
    Number.isFinite(input.tzOffset) &&
    input.tzOffset >= -12 &&
    input.tzOffset <= 14
      ? input.tzOffset
      : cityObj.tzOffset;
  const effectiveCityName =
    useCustomLng && input.city?.trim()
      ? input.city.trim()
      : cityObj.name;

  // Convert input date to initial Solar
  let baseSolar: Solar;
  if (input.calendar === "lunar") {
    const mArg = input.isLeapMonth ? -Math.abs(input.month) : Math.abs(input.month);
    const lun = Lunar.fromYmdHms(input.year, mArg, input.day, rawHour, rawMinute, 0);
    baseSolar = lun.getSolar();
  } else {
    baseSolar = Solar.fromYmdHms(input.year, input.month, input.day, rawHour, rawMinute, 0);
  }

  // Apply DST & True Solar Time calibration if birth time is provided
  let dstDeducted = false;
  let offsetMinutes = 0;
  let trueSolar = baseSolar;

  if (hasBirthTime) {
    const dstRegion: LocationRegion = useCustomLng
      ? effectiveTz === 8
        ? "mainland"
        : "overseas"
      : cityObj.region;
    dstDeducted = checkHistoricalDst(
      baseSolar.getYear(),
      baseSolar.getMonth(),
      baseSolar.getDay(),
      dstRegion
    );
    const startOfYear = new Date(Date.UTC(baseSolar.getYear(), 0, 1));
    const curUtc = new Date(
      Date.UTC(
        baseSolar.getYear(),
        baseSolar.getMonth() - 1,
        baseSolar.getDay(),
        rawHour,
        rawMinute
      )
    );
    const dayOfYear = Math.floor((curUtc.getTime() - startOfYear.getTime()) / 86400000) + 1;
    const stdMeridian = effectiveTz * 15;
    const lngDeltaMin = (effectiveLng - stdMeridian) * 4;
    const isDefaultBeijing = !useCustomLng && cityObj.name.startsWith("默认");
    const eotMin = isDefaultBeijing ? 0 : equationOfTimeMinutes(dayOfYear);
    const dstMin = dstDeducted ? -60 : 0;
    offsetMinutes = Math.round(lngDeltaMin + eotMin + dstMin);

    const adjustedMs = curUtc.getTime() + offsetMinutes * 60000;
    const adj = new Date(adjustedMs);
    trueSolar = Solar.fromYmdHms(
      adj.getUTCFullYear(),
      adj.getUTCMonth() + 1,
      adj.getUTCDate(),
      adj.getUTCHours(),
      adj.getUTCMinutes(),
      0
    );
  }

  const th = trueSolar.getHour();
  const tm = trueSolar.getMinute();
  // Shichen index: Wang Tingzhi notes 00:00 starts new day Zi; standard Bazi late Zi 23:00-23:59 is Zi(0)
  const shichenIndex = th === 23 ? 0 : Math.floor((th + 1) / 2);
  let boundaryHint: "none" | "head" | "tail" = "none";
  if (hasBirthTime && th % 2 === 1) {
    if (tm <= 15) boundaryHint = "head"; // 时头 15 分钟 -> 地盘提示
    else if (tm >= 45) boundaryHint = "tail"; // 时尾 15 分钟 -> 人盘提示
  }

  const calibration: TimeCalibration = {
    hasBirthTime,
    city: effectiveCityName,
    longitude: effectiveLng,
    dstDeducted,
    offsetMinutes,
    trueSolarYmdHm: `${trueSolar.getYear()}-${String(trueSolar.getMonth()).padStart(2, "0")}-${String(
      trueSolar.getDay()
    ).padStart(2, "0")} ${String(th).padStart(2, "0")}:${String(tm).padStart(2, "0")}`,
    shichenBranch: BRANCHES[shichenIndex],
    shichenIndex,
    boundaryHint,
  };

  // ---- 1. Build Zi Ping Bazi Chart ----
  const baziLunar = trueSolar.getLunar();
  const ec = baziLunar.getEightChar();
  const yGZ = ec.getYear();
  const mGZ = ec.getMonth();
  const dGZ = ec.getDay();
  const tGZ = hasBirthTime ? ec.getTime() : null;

  const dayMaster = dGZ[0];
  const dayElement = STEM_ELEMENT[dayMaster];

  const makePillar = (gz: string, nayin: string, isDay = false) => ({
    gan: gz[0],
    zhi: gz[1],
    nayin,
    tenGod: isDay ? "日元" : getTenGod(dayMaster, gz[0]),
    hidden: BRANCH_HIDDEN[gz[1]] ?? [],
  });

  const pillars = {
    year: makePillar(yGZ, ec.getYearNaYin()),
    month: makePillar(mGZ, ec.getMonthNaYin()),
    day: makePillar(dGZ, ec.getDayNaYin(), true),
    time: tGZ ? makePillar(tGZ, ec.getTimeNaYin()) : null,
  };

  // Score five elements (with hidden-stem root distribution: 100% / 70-30 / 60-25-15)
  const elementScores: Record<string, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  const addScore = (el: string, val: number) => {
    elementScores[el] = (elementScores[el] ?? 0) + val;
  };
  const addBranchScore = (zhi: string, totalWeight: number) => {
    const hidden = BRANCH_HIDDEN[zhi] ?? [];
    if (hidden.length === 1) {
      addScore(STEM_ELEMENT[hidden[0]], totalWeight);
    } else if (hidden.length === 2) {
      addScore(STEM_ELEMENT[hidden[0]], totalWeight * 0.7);
      addScore(STEM_ELEMENT[hidden[1]], totalWeight * 0.3);
    } else if (hidden.length >= 3) {
      addScore(STEM_ELEMENT[hidden[0]], totalWeight * 0.6);
      addScore(STEM_ELEMENT[hidden[1]], totalWeight * 0.25);
      addScore(STEM_ELEMENT[hidden[2]], totalWeight * 0.15);
    } else {
      addScore(BRANCH_ELEMENT[zhi], totalWeight);
    }
  };
  addScore(STEM_ELEMENT[pillars.year.gan], 10);
  addBranchScore(pillars.year.zhi, 12);
  addScore(STEM_ELEMENT[pillars.month.gan], 12);
  addBranchScore(pillars.month.zhi, 30); // 月令提纲最重
  addScore(STEM_ELEMENT[pillars.day.gan], 10);
  addBranchScore(pillars.day.zhi, 16);
  if (pillars.time) {
    addScore(STEM_ELEMENT[pillars.time.gan], 10);
    addBranchScore(pillars.time.zhi, 14);
  }
  for (const k of Object.keys(elementScores)) {
    elementScores[k] = Math.round(elementScores[k] * 10) / 10;
  }
  const totalScore = Object.values(elementScores).reduce((a, b) => a + b, 0) || 1;
  const motherElement = Object.keys(PRODUCE).find((k) => PRODUCE[k] === dayElement)!;
  const selfSupport = elementScores[dayElement] + elementScores[motherElement] * 0.85;
  const strengthScore = Math.min(98, Math.max(5, Math.round((selfSupport / totalScore) * 100)));

  // 依《三命通会》《四言独步》核验真从格严格门槛：日主须失令无本气强根、且天干不见印比扶身
  const otherStems = [
    pillars.year.gan,
    pillars.month.gan,
    ...(pillars.time ? [pillars.time.gan] : []),
  ];
  const hasHelpStem = otherStems.some(
    (s) => STEM_ELEMENT[s] === dayElement || STEM_ELEMENT[s] === motherElement
  );
  const allBranchesForRoot = [
    pillars.year.zhi,
    pillars.month.zhi,
    pillars.day.zhi,
    ...(pillars.time ? [pillars.time.zhi] : []),
  ];
  const hasStrongRoot = allBranchesForRoot.some(
    (z) => BRANCH_ELEMENT[z] === dayElement || BRANCH_ELEMENT[z] === motherElement
  );

  let strengthLevel: BaziChart["strengthLevel"] = "中和偏强";
  if (strengthScore >= 78 && !otherStems.some((s) => STEM_ELEMENT[s] === Object.keys(CONTROL).find((k) => CONTROL[k] === dayElement))) {
    strengthLevel = "专旺/从强倾向";
  } else if (strengthScore >= 56) {
    strengthLevel = "身强";
  } else if (strengthScore >= 48) {
    strengthLevel = "中和偏强";
  } else if (strengthScore >= 40) {
    strengthLevel = "中和偏弱";
  } else if (strengthScore < 20 && !hasHelpStem && !hasStrongRoot) {
    strengthLevel = "从弱倾向";
  } else {
    strengthLevel = "身弱";
  }

  const childElement = PRODUCE[dayElement];
  const wealthElement = CONTROL[dayElement];
  const officerElement = Object.keys(CONTROL).find((k) => CONTROL[k] === dayElement)!;

  let favorableElements: string[];
  let avoidElements: string[];
  if (strengthLevel === "专旺/从强倾向") {
    favorableElements = [dayElement, motherElement, childElement];
    avoidElements = [officerElement, wealthElement];
  } else if (strengthLevel === "从弱倾向") {
    favorableElements = [wealthElement, officerElement, childElement];
    avoidElements = [motherElement, dayElement];
  } else if (strengthScore >= 48) {
    favorableElements = [officerElement, wealthElement, childElement];
    avoidElements = [motherElement, dayElement];
  } else {
    favorableElements = [motherElement, dayElement];
    avoidElements = [officerElement, wealthElement, childElement];
  }

  // Determine Month Pattern (月令正格)
  const mBranch = pillars.month.zhi;
  const mHidden = BRANCH_HIDDEN[mBranch] ?? [];
  const visibleStems = [
    pillars.year.gan,
    pillars.month.gan,
    ...(pillars.time ? [pillars.time.gan] : []),
  ];
  let patternGod = getTenGod(dayMaster, mHidden[0]);
  for (const h of mHidden) {
    if (h !== dayMaster && visibleStems.includes(h)) {
      patternGod = getTenGod(dayMaster, h);
      break;
    }
  }
  let patternName = `${patternGod}格`;
  if (patternGod === "比肩") patternName = "建禄格";
  if (patternGod === "劫财") patternName = STEM_YANG[dayMaster] ? "阳刃格" : "月劫格";
  if (["辰", "戌", "丑", "未"].includes(mBranch) && ["正财", "偏财", "正官", "七煞", "正印"].includes(patternGod)) {
    patternName = `杂气${patternGod}格`;
  }

  // Shensha detection (严格对照《图解三命通会》卷二/三/六原法：三合类神煞须以年支查月日时、以日支查年月时，避免自支误判)
  const allBranches = [
    pillars.year.zhi,
    pillars.month.zhi,
    pillars.day.zhi,
    ...(pillars.time ? [pillars.time.zhi] : []),
  ];
  const otherFromYear = [
    pillars.month.zhi,
    pillars.day.zhi,
    ...(pillars.time ? [pillars.time.zhi] : []),
  ];
  const otherFromDay = [
    pillars.year.zhi,
    pillars.month.zhi,
    ...(pillars.time ? [pillars.time.zhi] : []),
  ];

  const shensha: string[] = [];
  // 天乙贵人：以日干、年干查四柱地支（《三命通会》卷三古法：甲戊庚牛羊）
  const [dayKui, dayYue] = getKuiYueIndices(dayMaster);
  const [yrKui, yrYue] = getKuiYueIndices(pillars.year.gan);
  if (
    allBranches.includes(BRANCHES[dayKui]) ||
    allBranches.includes(BRANCHES[dayYue]) ||
    otherFromYear.includes(BRANCHES[yrKui]) ||
    otherFromYear.includes(BRANCHES[yrYue])
  ) {
    shensha.push("天乙贵人");
  }
  const luBranch = BRANCHES[getLuCunIndex(dayMaster)];
  if (allBranches.includes(luBranch)) shensha.push("禄神");
  if (STEM_YANG[dayMaster]) {
    const yangRen = BRANCHES[mod12(getLuCunIndex(dayMaster) + 1)];
    if (allBranches.includes(yangRen)) shensha.push("羊刃");
  }

  const yrBrIdx = BRANCHES.indexOf(pillars.year.zhi as typeof BRANCHES[number]);
  const dayBrIdx = BRANCHES.indexOf(pillars.day.zhi as typeof BRANCHES[number]);
  const checkTriadShensha = (lookupMap: Record<number, string>, name: string) => {
    const targetFromYear = lookupMap[yrBrIdx % 4];
    const targetFromDay = lookupMap[dayBrIdx % 4];
    if (otherFromYear.includes(targetFromYear) || otherFromDay.includes(targetFromDay)) {
      shensha.push(name);
    }
  };
  const yiMaMap: Record<number, string> = { 0: "寅", 2: "申", 1: "亥", 3: "巳" };
  const taoHuaMap: Record<number, string> = { 0: "酉", 2: "卯", 1: "午", 3: "子" };
  const huaGaiMap: Record<number, string> = { 0: "辰", 2: "戌", 1: "丑", 3: "未" };
  const jiangXingMap: Record<number, string> = { 0: "子", 2: "午", 1: "酉", 3: "卯" };
  checkTriadShensha(yiMaMap, "驿马");
  checkTriadShensha(taoHuaMap, "咸池桃花");
  checkTriadShensha(huaGaiMap, "华盖");
  checkTriadShensha(jiangXingMap, "将星");
  if (["壬辰", "庚戌", "庚辰", "戊戌"].includes(dGZ)) shensha.push("魁罡");
  if (["丁酉", "丁亥", "癸卯", "癸巳"].includes(dGZ)) shensha.push("日贵");
  if (["甲辰", "乙巳", "丙申", "丁亥", "戊戌", "己丑", "庚辰", "辛巳", "壬申", "癸亥"].includes(dGZ)) {
    shensha.push("十恶大败");
  }

  const kongWangStr = ec.getDayXunKong();
  const kongWang = [kongWangStr[0], kongWangStr[1]];

  const yun = ec.getYun(input.gender === "male" ? 1 : 0);
  const rawDaYun = yun.getDaYun();
  const curYear = getChinaNow(targetDate).getUTCFullYear();
  const daYunList = rawDaYun
    .filter((dy) => dy.getGanZhi() && dy.getGanZhi().length === 2)
    .slice(0, 8)
    .map((dy) => ({
      ganZhi: dy.getGanZhi(),
      startAge: dy.getStartAge(),
      endAge: dy.getEndAge(),
      startYear: dy.getStartYear(),
      endYear: dy.getEndYear(),
    }));
  const currentDaYun =
    daYunList.find((d) => curYear >= d.startYear && curYear <= d.endYear) ?? daYunList[0] ?? null;

  // Compute full natal & cycle Bazi interactions (天干五合、地支六合/三合/六冲/三刑/六害)
  const cnNow = getChinaNow(targetDate);
  const curSolar = Solar.fromYmdHms(
    cnNow.getUTCFullYear(),
    cnNow.getUTCMonth() + 1,
    cnNow.getUTCDate(),
    12,
    0,
    0
  );
  const curYearGZ = curSolar.getLunar().getEightChar().getYear();
  const { natalInteractions, cycleInteractions } = computeBaziInteractions(
    pillars,
    currentDaYun?.ganZhi ?? null,
    curYearGZ
  );

  const bazi: BaziChart = {
    hasTimePillar: hasBirthTime,
    pillars,
    dayMaster,
    dayElement,
    dayPolarity: STEM_YANG[dayMaster] ? "阳" : "阴",
    monthBranch: mBranch,
    elementScores,
    strengthScore,
    strengthLevel,
    favorableElements,
    avoidElements,
    patternName,
    shensha,
    kongWang,
    natalInteractions,
    cycleInteractions,
    daYunStartAge: daYunList[0]?.startAge ?? 1,
    daYunList,
    currentDaYun,
  };

  // ---- 2. Build Zhongzhou Zi Wei Dou Shu Chart (only when birth time is known) ----
  let ziwei: ZiweiChart | null = null;
  if (hasBirthTime) {
    // Wang Tingzhi notes: Zi Wei Dou Shu uses Lunar date (00:00 starts day, so use trueSolar direct date)
    const zwSolar = Solar.fromYmdHms(
      trueSolar.getYear(),
      trueSolar.getMonth(),
      trueSolar.getDay(),
      th,
      tm,
      0
    );
    const zwLunar = zwSolar.getLunar();
    const rawLunarMonth = zwLunar.getMonth(); // negative if leap month
    const lunarDay = zwLunar.getDay();
    let lunarMonthUsed = Math.abs(rawLunarMonth);
    let isLeapAdjusted = false;
    // Zhongzhou Leap Month Rule: first half (1..15) = previous month, second half (16+) = next month
    if (rawLunarMonth < 0 && lunarDay >= 16) {
      lunarMonthUsed = (lunarMonthUsed % 12) + 1;
      isLeapAdjusted = true;
    }

    const zwYearGan = zwLunar.getYearGan();
    const zwYearZhi = zwLunar.getYearZhi();
    const zwYearZhiIdx = BRANCHES.indexOf(zwYearZhi as typeof BRANCHES[number]);
    const zwTimeIdx = Math.floor(((th + 1) % 24) / 2); // 0=子 .. 11=亥

    // 天盘命宫与身宫：寅(2)起正月顺数至生月，逆数生时为命宫，顺数生时为身宫
    const tianMingIdx = mod12(2 + (lunarMonthUsed - 1) - zwTimeIdx);
    const tianShenIdx = mod12(2 + (lunarMonthUsed - 1) + zwTimeIdx);
    const tianFudeIdx = mod12(tianMingIdx - 10); // 福德宫在命宫逆数第11位(即顺2位)

    const boardType: ZiweiBoardType = input.boardType ?? "tian";
    const mingIndex =
      boardType === "di" ? tianShenIdx : boardType === "ren" ? tianFudeIdx : tianMingIdx;
    const shenIndex = tianShenIdx;

    const palaceStems = getPalaceStems(zwYearGan);
    const wuXingJu = getWuXingJu(palaceStems[mingIndex], BRANCHES[mingIndex]);

    // 14 Main Stars
    const ziweiIdx = getZiweiIndex(lunarDay, wuXingJu.num);
    // 天府与紫微关于寅申轴对称：ziweiIdx + tianfuIdx === 4 (mod 12) -> e.g. 寅(2)+寅(2)=4, 子(0)+辰(4)=4
    const tianfuIdx = mod12(4 - ziweiIdx);

    const majorMap: Record<number, string[]> = {};
    const placeMajor = (idx: number, star: string) => {
      const k = mod12(idx);
      (majorMap[k] ??= []).push(star);
    };

    // 紫微逆去宿天机，隔一太阳武曲移，天同隔二廉贞位
    placeMajor(ziweiIdx, "紫微");
    placeMajor(ziweiIdx - 1, "天机");
    placeMajor(ziweiIdx - 3, "太阳");
    placeMajor(ziweiIdx - 4, "武曲");
    placeMajor(ziweiIdx - 5, "天同");
    placeMajor(ziweiIdx - 8, "廉贞");

    // 天府顺行有太阴，贪狼而后巨门临，随来天相天梁继，七杀空三是破军
    placeMajor(tianfuIdx, "天府");
    placeMajor(tianfuIdx + 1, "太阴");
    placeMajor(tianfuIdx + 2, "贪狼");
    placeMajor(tianfuIdx + 3, "巨门");
    placeMajor(tianfuIdx + 4, "天相");
    placeMajor(tianfuIdx + 5, "天梁");
    placeMajor(tianfuIdx + 6, "七杀");
    placeMajor(tianfuIdx + 10, "破军");

    // Aux, Sha & Minor Stars (per Zhongzhou formulas L354-L485)
    const auxMap: Record<number, string[]> = {};
    const shaMap: Record<number, string[]> = {};
    const minorMap: Record<number, string[]> = {};
    const addStar = (m: Record<number, string[]>, idx: number, name: string) => {
      (m[mod12(idx)] ??= []).push(name);
    };

    // 左辅右弼（辰4顺生月、戌10逆生月）
    addStar(auxMap, 4 + (lunarMonthUsed - 1), "左辅");
    addStar(auxMap, 10 - (lunarMonthUsed - 1), "右弼");
    // 文曲文昌（辰4顺生时、戌10逆生时）
    addStar(auxMap, 4 + zwTimeIdx, "文曲");
    addStar(auxMap, 10 - zwTimeIdx, "文昌");
    // 地劫地空（亥11顺生时、亥11逆生时）
    addStar(shaMap, 11 + zwTimeIdx, "地劫");
    addStar(shaMap, 11 - zwTimeIdx, "地空");
    // 天魁天钺
    const [zwKui, zwYue] = getKuiYueIndices(zwYearGan);
    addStar(auxMap, zwKui, "天魁");
    addStar(auxMap, zwYue, "天钺");
    // 禄存、擎羊、陀罗
    const luIdx = getLuCunIndex(zwYearGan);
    addStar(auxMap, luIdx, "禄存");
    addStar(shaMap, luIdx + 1, "擎羊");
    addStar(shaMap, luIdx - 1, "陀罗");
    // 天马
    addStar(auxMap, getTianMaIndex(zwYearZhiIdx), "天马");
    // 火星铃星（申子辰人寅戌扬，寅午戌人丑卯方，巳酉丑人卯戌位，亥卯未人酉戌房）
    const huoLingStart: Record<number, [number, number]> = {
      0: [2, 10], // 申子辰: 寅(2), 戌(10)
      2: [1, 3],  // 寅午戌: 丑(1), 卯(3)
      1: [3, 10], // 巳酉丑: 卯(3), 戌(10)
      3: [9, 10], // 亥卯未: 酉(9), 戌(10)
    };
    const [huoBase, lingBase] = huoLingStart[zwYearZhiIdx % 4];
    addStar(shaMap, huoBase + zwTimeIdx, "火星");
    addStar(shaMap, lingBase + zwTimeIdx, "铃星");

    // 关键杂曜（红鸾天喜、天姚天刑、咸池华盖）
    const hongLuanIdx = mod12(3 - zwYearZhiIdx); // 卯3上子年逆数
    addStar(minorMap, hongLuanIdx, "红鸾");
    addStar(minorMap, hongLuanIdx + 6, "天喜");
    addStar(minorMap, 1 + (lunarMonthUsed - 1), "天姚"); // 丑1顺正月
    addStar(minorMap, 9 + (lunarMonthUsed - 1), "天刑"); // 酉9顺正月
    const xianChiIdx = { 0: 9, 2: 3, 1: 6, 3: 0 }[zwYearZhiIdx % 4]!;
    const huaGaiIdx = { 0: 4, 2: 10, 1: 1, 3: 7 }[zwYearZhiIdx % 4]!;
    addStar(minorMap, xianChiIdx, "咸池");
    addStar(minorMap, huaGaiIdx, "华盖");

    const yearSihua = ZHONGZHOU_SIHUA[zwYearGan];
    const getSihuaTag = (starName: string, sihuaObj = yearSihua): string | undefined => {
      if (sihuaObj.lu === starName) return "化禄";
      if (sihuaObj.quan === starName) return "化权";
      if (sihuaObj.ke === starName) return "化科";
      if (sihuaObj.ji === starName) return "化忌";
      return undefined;
    };

    // DaXian direction: 阳男阴女顺行，阴男阳女逆行
    const isYangYear = STEM_YANG[zwYearGan];
    const isClockwise =
      (isYangYear && input.gender === "male") || (!isYangYear && input.gender === "female");

    const palaces: ZiweiPalace[] = [];
    for (let i = 0; i < 12; i++) {
      const br = BRANCHES[i];
      // Palace names go counter-clockwise from mingIndex
      const nameIdx = mod12(mingIndex - i);
      const stepFromMing = isClockwise ? mod12(i - mingIndex) : mod12(mingIndex - i);
      const startAge = wuXingJu.num + stepFromMing * 10;

      const rawMajors = majorMap[i] ?? [];
      const oppIdx = mod12(i + 6);
      const oppMajors = majorMap[oppIdx] ?? [];
      const formatMajor = (s: string, palBranch = br) => ({
        name: s,
        brightness: STAR_BRIGHTNESS[s]?.[palBranch] ?? "平",
        sihua: getSihuaTag(s),
      });

      const formatAux = (idx: number) =>
        (auxMap[idx] ?? []).map((s) => {
          const tag = getSihuaTag(s);
          return tag ? `${s}(${tag})` : s;
        });

      const isEmpty = rawMajors.length === 0;
      palaces.push({
        index: i,
        branch: br,
        stem: palaceStems[i],
        palaceName: PALACE_NAMES[nameIdx],
        isBodyPalace: i === shenIndex,
        majorStars: rawMajors.map((s) => formatMajor(s, br)),
        // 王亭之中州派秘法一（借星安宫）：无正曜时须将对宫正曜及辅佐煞杂整组借入
        borrowedMajorStars: isEmpty ? oppMajors.map((s) => formatMajor(s, BRANCHES[oppIdx])) : [],
        borrowedAuxStars: isEmpty ? formatAux(oppIdx) : [],
        borrowedShaStars: isEmpty ? [...(shaMap[oppIdx] ?? [])] : [],
        borrowedMinorStars: isEmpty ? [...(minorMap[oppIdx] ?? [])] : [],
        auxStars: formatAux(i),
        shaStars: shaMap[i] ?? [],
        minorStars: minorMap[i] ?? [],
        daXianRange: [startAge, startAge + 9],
      });
    }

    // Detect classic Zhongzhou star system patterns on Ming SanFangSiZheng (含借星安宫关键二：三方空宫先借再会)
    const sanFangIndices = [mingIndex, mod12(mingIndex + 4), mod12(mingIndex - 4), mod12(mingIndex + 6)];
    const sanFangMajors = new Set<string>();
    const sanFangAll = new Set<string>();
    for (const idx of sanFangIndices) {
      const p = palaces[idx];
      const effMajors = p.majorStars.length > 0 ? p.majorStars : p.borrowedMajorStars;
      effMajors.forEach((m) => {
        sanFangMajors.add(m.name);
        sanFangAll.add(m.name);
        if (m.sihua) sanFangAll.add(m.sihua);
      });
      const effAux = p.majorStars.length > 0 ? p.auxStars : [...p.auxStars, ...p.borrowedAuxStars];
      const effSha = p.majorStars.length > 0 ? p.shaStars : [...p.shaStars, ...p.borrowedShaStars];
      effAux.forEach((a) => {
        sanFangAll.add(a.replace(/\(.*\)/, ""));
        if (a.includes("化禄")) sanFangAll.add("化禄");
        if (a.includes("化权")) sanFangAll.add("化权");
        if (a.includes("化科")) sanFangAll.add("化科");
        if (a.includes("化忌")) sanFangAll.add("化忌");
      });
      effSha.forEach((s) => sanFangAll.add(s));
    }

    const patterns: string[] = [];
    const mingP = palaces[mingIndex];
    const mingEffMajors = new Set(
      (mingP.majorStars.length > 0 ? mingP.majorStars : mingP.borrowedMajorStars).map((m) => m.name)
    );
    const mingEffSha = new Set(
      mingP.majorStars.length > 0 ? mingP.shaStars : [...mingP.shaStars, ...mingP.borrowedShaStars]
    );

    if (["七杀", "破军", "贪狼"].some((s) => sanFangMajors.has(s))) patterns.push("杀破狼开创动格");
    if (["天机", "太阴", "天同", "天梁"].filter((s) => sanFangMajors.has(s)).length >= 3) {
      patterns.push("机月同梁幕僚专业格");
    }
    // 依王亭之讲义 L1066：府相为对星可成「府相朝垣」，紫府非对星仅同宫（寅申）始称「紫府同宫」
    if (mingEffMajors.has("紫微") && mingEffMajors.has("天府")) patterns.push("紫府同宫守成格");
    if (sanFangMajors.has("天府") && sanFangMajors.has("天相")) patterns.push("府相朝垣稳健格");
    if (sanFangMajors.has("太阳") && sanFangMajors.has("天梁") && sanFangAll.has("文昌") && (sanFangAll.has("禄存") || sanFangAll.has("化禄"))) {
      patterns.push("阳梁昌禄科名格");
    }
    // 依王亭之讲义 L1092：火贪/铃贪须不见擎羊、陀罗方合格，同度为上格
    const hasYangTuo = sanFangAll.has("擎羊") || sanFangAll.has("陀罗");
    if (!hasYangTuo && mingEffMajors.has("贪狼") && (mingEffSha.has("火星") || mingEffSha.has("铃星"))) {
      patterns.push("火贪/铃贪同度突破格");
    }
    if (sanFangAll.has("化禄") && sanFangAll.has("化权") && sanFangAll.has("化科")) {
      patterns.push("三奇嘉会（禄权科会）");
    }
    if ((sanFangAll.has("禄存") || sanFangAll.has("化禄")) && sanFangAll.has("天马")) {
      patterns.push("禄马交驰发财格");
    }

    const keyPalaceSanFang = buildKeyPalaceSanFang(palaces);
    const dynamicLayers = buildZiweiDynamicLayers(
      palaces,
      mingIndex,
      yearSihua,
      input.year,
      targetDate
    );

    ziwei = {
      boardType,
      lunarYearGanZhi: `${zwYearGan}${zwYearZhi}`,
      lunarMonthUsed,
      lunarDay,
      isLeapAdjusted,
      wuXingJuName: wuXingJu.name,
      wuXingJuNum: wuXingJu.num,
      mingIndex,
      shenIndex,
      mingBranch: BRANCHES[mingIndex],
      shenBranch: BRANCHES[shenIndex],
      yearSihua,
      palaces,
      patterns,
      keyPalaceSanFang,
      dynamicLayers,
    };
  }

  return { calibration, bazi, ziwei };
}

// ---- Calculate Daily Transit (for Today & 7-Day Weekly Navigation) ----
const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
export const SIX_CLASH: Record<string, string> = {
  子: "午", 午: "子", 丑: "未", 未: "丑", 寅: "申", 申: "寅",
  卯: "酉", 酉: "卯", 辰: "戌", 戌: "辰", 巳: "亥", 亥: "巳",
};
export const SIX_HARMONY: Record<string, string> = {
  子: "丑", 丑: "子", 寅: "亥", 亥: "寅", 卯: "戌", 戌: "卯",
  辰: "酉", 酉: "辰", 巳: "申", 申: "巳", 午: "未", 未: "午",
};

export function computeDailyTransit(
  targetJsDate: Date,
  bazi: BaziChart,
  ziwei: ZiweiChart | null,
  birthYear: number
): DailyTransit {
  const cnDate = getChinaNow(targetJsDate);
  const y = cnDate.getUTCFullYear();
  const m = cnDate.getUTCMonth() + 1;
  const d = cnDate.getUTCDate();
  const solar = Solar.fromYmdHms(y, m, d, 12, 0, 0);
  const lunar = solar.getLunar();
  const ec = lunar.getEightChar();

  const yearGZ = ec.getYear();
  const monthGZ = ec.getMonth();
  const dayGZ = ec.getDay();
  const dayStem = dayGZ[0];
  const dayBranch = dayGZ[1];

  const baziTenGod = getTenGod(bazi.dayMaster, dayStem);
  const stemEl = STEM_ELEMENT[dayStem];
  const branchEl = BRANCH_ELEMENT[dayBranch];
  const stemFav = bazi.favorableElements.includes(stemEl);
  const branchFav = bazi.favorableElements.includes(branchEl);

  let score = 64;
  if (stemFav) score += 10;
  else if (bazi.avoidElements.includes(stemEl)) score -= 7;
  if (branchFav) score += 11;
  else if (bazi.avoidElements.includes(branchEl)) score -= 8;

  const interactions: string[] = [];
  const natalDayBr = bazi.pillars.day.zhi;
  const natalMonthBr = bazi.pillars.month.zhi;

  if (SIX_HARMONY[dayBranch] === natalDayBr) {
    score += 7;
    interactions.push(`流日${dayBranch}与日支夫妻宫【${natalDayBr}】六合有情，人际与合作顺畅`);
  }
  if (SIX_CLASH[dayBranch] === natalDayBr) {
    score -= 9;
    interactions.push(`流日${dayBranch}冲动日支【${natalDayBr}】，留意伴侣沟通、情绪波动或临时奔波`);
  }
  if (SIX_CLASH[dayBranch] === natalMonthBr) {
    score -= 6;
    interactions.push(`流日${dayBranch}冲月令提纲【${natalMonthBr}】，工作节奏易被突发事务打断`);
  }
  const [kuiIdx, yueIdx] = getKuiYueIndices(bazi.dayMaster);
  if (dayBranch === BRANCHES[kuiIdx] || dayBranch === BRANCHES[yueIdx]) {
    score += 6;
    interactions.push(`今日地支逢【天乙贵人】，遇事易得前辈或关键人点拨解围`);
  }

  let ziweiFlow: DailyTransit["ziweiFlow"] = undefined;
  if (ziwei) {
    const nominalAge = Math.max(1, y - birthYear + 1);
    const daXianPalace =
      ziwei.palaces.find((p) => nominalAge >= p.daXianRange[0] && nominalAge <= p.daXianRange[1]) ??
      ziwei.palaces[ziwei.mingIndex];

    const liuNianZhi = lunar.getYearZhi();
    const liuNianIdx = BRANCHES.indexOf(liuNianZhi as typeof BRANCHES[number]);

    // 安斗君（王亭之口诀：太岁宫中便起正，逆回数至生月停，此宫顺流子时位，流于生时安斗君）
    // 由命身关系反推生时索引: shen - ming = 2 * timeIdx (mod 12) => 更直接由命宫公式 ming = 2 + (birthM-1) - timeIdx => timeIdx = mod12(2 + (birthM-1) - tianMing)
    // 这里直接取流年太岁宫起正月逆数生月、顺数生时:
    const birthM = ziwei.lunarMonthUsed;
    // shenIndex = mod12(2 + (birthM - 1) + timeIdx) => timeIdx = mod12(shenIndex - 2 - (birthM - 1))
    const birthTimeIdx = mod12(ziwei.shenIndex - 2 - (birthM - 1));
    const douJunIdx = mod12(liuNianIdx - (birthM - 1) + birthTimeIdx);

    const rawCurLunarM = lunar.getMonth();
    const curLunarD = lunar.getDay();
    let curLunarM = Math.abs(rawCurLunarM);
    if (rawCurLunarM < 0 && curLunarD >= 16) {
      curLunarM = (curLunarM % 12) + 1;
    }
    const liuYueIdx = mod12(douJunIdx + (curLunarM - 1));
    // 流日命宫：由流月命宫起初一顺数至当日（闰月后半月起16日）
    const dayOffset = rawCurLunarM < 0 && curLunarD >= 16 ? curLunarD - 16 : curLunarD - 1;
    const liuRiIdx = mod12(liuYueIdx + dayOffset);

    const liuRiPalace = ziwei.palaces[liuRiIdx];
    const effStars =
      liuRiPalace.majorStars.length > 0 ? liuRiPalace.majorStars : liuRiPalace.borrowedMajorStars;
    const liuRiStarNames = effStars.map((s) => s.name);

    const riSihua = ZHONGZHOU_SIHUA[dayStem];
    const sanFang = [liuRiIdx, mod12(liuRiIdx + 4), mod12(liuRiIdx - 4), mod12(liuRiIdx + 6)];
    const sfStarSet = new Set<string>();
    for (const idx of sanFang) {
      const p = ziwei.palaces[idx];
      const ms = p.majorStars.length > 0 ? p.majorStars : p.borrowedMajorStars;
      ms.forEach((s) => sfStarSet.add(s.name));
      const effAux = p.majorStars.length > 0 ? p.auxStars : [...p.auxStars, ...p.borrowedAuxStars];
      effAux.forEach((a) => sfStarSet.add(a.replace(/\(.*\)/, "")));
    }

    const signals: string[] = [];
    if (sfStarSet.has(riSihua.lu)) {
      score += 7;
      signals.push(`流日${riSihua.lu}化禄会照流日命宫，财气与机缘顺遂`);
    }
    if (sfStarSet.has(riSihua.quan)) {
      score += 4;
      signals.push(`流日${riSihua.quan}化权引动，执行力与掌控感增强`);
    }
    if (sfStarSet.has(riSihua.ke)) {
      score += 5;
      signals.push(`流日${riSihua.ke}化科照拂，利沟通、文书、展示与解围`);
    }
    if (sfStarSet.has(riSihua.ji)) {
      score -= 8;
      signals.push(`流日${riSihua.ji}化忌冲会流日命宫，防细节反复或情绪执念`);
    }
    const riLuIdx = getLuCunIndex(dayStem);
    if (sanFang.includes(riLuIdx)) {
      score += 4;
      signals.push("流日禄存照会，利求财谈事");
    }
    if (liuRiIdx === mod12(riLuIdx + 1)) {
      score -= 5;
      signals.push("流日擎羊坐流日命宫，行事切忌急躁硬碰");
    }

    ziweiFlow = {
      daXianPalaceBranch: daXianPalace.branch,
      daXianStem: daXianPalace.stem,
      liuNianBranch: liuNianZhi,
      liuYueBranch: BRANCHES[liuYueIdx],
      liuRiBranch: BRANCHES[liuRiIdx],
      liuRiOriginalPalace: liuRiPalace.palaceName,
      liuRiStars: liuRiStarNames,
      liuRiSihua: riSihua,
      activatedSignals: signals,
    };
  }

  score = Math.max(38, Math.min(95, score));
  let level: DailyTransit["level"] = "平稳经营";
  if (score >= 82) level = "吉庆高光";
  else if (score >= 70) level = "顺风推进";
  else if (score < 56) level = "谨慎避坑";

  const godActionMap: Record<string, { headline: string; dos: string[]; donts: string[] }> = {
    正官: { headline: "规则与秩序主导之日，宜推进正式汇报与契约流程", dos: ["向上汇报沟通", "推进规范审批", "梳理计划日程"], donts: ["违规走捷径", "公开顶撞冲突"] },
    七煞: { headline: "节奏紧凑、压力与突破并存，适合攻坚积压难题", dos: ["果断拍板攻坚", "运动释放压力", "处理紧急事务"], donts: ["情绪化硬刚", "疲劳熬夜透支"] },
    正印: { headline: "贵人扶助与思考沉淀之日，利学习复盘与求助前辈", dos: ["请教前辈贵人", "学习阅读考证", "休整调养身心"], donts: ["过度拖延懒散", "盲目冲动投机"] },
    偏印: { headline: "直觉敏锐、灵感迸发，适合独立深度钻研与创意策划", dos: ["深度钻研方案", "复盘专业壁垒", "独处静心思考"], donts: ["钻牛角尖多疑", "忽视饮食作息"] },
    正财: { headline: "务实收获与资源落地之日，适合财务核对与商务推进", dos: ["商务洽谈签约", "梳理账目预算", "踏实推进正业"], donts: ["高风险博弈", "为小利伤和气"] },
    偏财: { headline: "人脉活跃、外部商机浮现，利拓展合作与社交破冰", dos: ["拜访客户人脉", "捕捉跨界机会", "慷慨分享破冰"], donts: ["冲动大额消费", "轻信口头承诺"] },
    食神: { headline: "气机舒展、口碑与品味在线，利创意输出与轻松聚会", dos: ["内容创意输出", "朋友聚餐交流", "享受生活美学"], donts: ["贪图安逸误事", "暴饮暴食"] },
    伤官: { headline: "才思敏捷、破旧立新，利脑暴创新但须管住锋芒口舌", dos: ["产品技术创新", "公开路演表达", "打破旧有僵局"], donts: ["言辞犀利伤人", "冲动辞职翻脸"] },
    比肩: { headline: "自主意识强、同辈互动频繁，适合并肩协作与自我定力", dos: ["团队平级协作", "健身锻炼体魄", "坚定核心目标"], donts: ["固执己见拒谏", "合伙账目不清"] },
    劫财: { headline: "社交热闹但暗藏分夺消耗，需捂紧钱包、明晰利益边界", dos: ["主动小额喜耗", "拓展社群视野", "速战速决执行"], donts: ["借钱担保合伙", "情绪化攀比消费"] },
  };

  const guide = godActionMap[baziTenGod] ?? godActionMap["比肩"];
  const dos = [...guide.dos];
  const donts = [...guide.donts];
  if (level === "谨慎避坑" && !donts.includes("重大签约或大额投资")) {
    donts.unshift("重大签约或大额投资");
  }
  if (level === "吉庆高光" && !dos.includes("推进本周最关键的一件事")) {
    dos.unshift("推进本周最关键的一件事");
  }

  return {
    dateYmd: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    weekday: WEEKDAYS[cnDate.getUTCDay()],
    lunarStr: `农历${lunar.getMonthInChinese().replace(/月$/, "")}月${lunar.getDayInChinese()}`,
    yearGanZhi: yearGZ,
    monthGanZhi: monthGZ,
    dayGanZhi: dayGZ,
    dayStem,
    dayBranch,
    baziTenGod,
    baziDayElement: `${stemEl}${branchEl}`,
    baziIsFavorable: stemFav || branchFav,
    baziInteractions: interactions,
    ziweiFlow,
    score,
    level,
    headline: guide.headline,
    dos: dos.slice(0, 3),
    donts: donts.slice(0, 3),
  };
}


// ============================================================================
// V2.2 Precision Engines: Bazi Interactions, Zhongzhou 3-Layer SiHua/LiuYao,
// Key Palace SanFangSiZheng & 12-Month Solar-Term Transits
// ============================================================================

const STEM_FIVE_HARMONY: Record<string, { partner: string; result: string }> = {
  甲: { partner: "己", result: "土" }, 己: { partner: "甲", result: "土" },
  乙: { partner: "庚", result: "金" }, 庚: { partner: "乙", result: "金" },
  丙: { partner: "辛", result: "水" }, 辛: { partner: "丙", result: "水" },
  丁: { partner: "壬", result: "木" }, 壬: { partner: "丁", result: "木" },
  戊: { partner: "癸", result: "火" }, 癸: { partner: "戊", result: "火" },
};

const SIX_HARM: Record<string, string> = {
  子: "未", 未: "子", 丑: "午", 午: "丑", 寅: "巳", 巳: "寅",
  卯: "辰", 辰: "卯", 申: "亥", 亥: "申", 酉: "戌", 戌: "酉",
};

const THREE_HARMONY_GROUPS: { branches: [string, string, string]; element: string; label: string }[] = [
  { branches: ["申", "子", "辰"], element: "水", label: "申子辰三合水局" },
  { branches: ["寅", "午", "戌"], element: "火", label: "寅午戌三合火局" },
  { branches: ["巳", "酉", "丑"], element: "金", label: "巳酉丑三合金局" },
  { branches: ["亥", "卯", "未"], element: "木", label: "亥卯未三合木局" },
];

const SELF_PUNISH = new Set(["辰", "午", "酉", "亥"]);

function isStemClash(s1: string, s2: string): boolean {
  const e1 = STEM_ELEMENT[s1];
  const e2 = STEM_ELEMENT[s2];
  return (CONTROL[e1] === e2 || CONTROL[e2] === e1) && STEM_YANG[s1] === STEM_YANG[s2];
}

function computeBaziInteractions(
  pillars: BaziChart["pillars"],
  daYunGZ: string | null,
  yearGZ: string
): { natalInteractions: string[]; cycleInteractions: string[] } {
  const cols: { label: string; gan: string; zhi: string }[] = [
    { label: "年", gan: pillars.year.gan, zhi: pillars.year.zhi },
    { label: "月", gan: pillars.month.gan, zhi: pillars.month.zhi },
    { label: "日", gan: pillars.day.gan, zhi: pillars.day.zhi },
  ];
  if (pillars.time) cols.push({ label: "时", gan: pillars.time.gan, zhi: pillars.time.zhi });

  const natal: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (arr: string[], msg: string) => {
    if (!seen.has(msg)) {
      seen.add(msg);
      arr.push(msg);
    }
  };

  // Pairwise natal checks
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      const a = cols[i];
      const b = cols[j];
      const pairTag = `${a.label}${b.label}`;
      if (STEM_FIVE_HARMONY[a.gan]?.partner === b.gan) {
        pushUnique(natal, `${pairTag}干【${a.gan}${b.gan}五合(${STEM_FIVE_HARMONY[a.gan].result})】`);
      }
      if (SIX_CLASH[a.zhi] === b.zhi) {
        pushUnique(natal, `${pairTag}支【${a.zhi}${b.zhi}六冲】`);
      }
      if (SIX_HARMONY[a.zhi] === b.zhi) {
        pushUnique(natal, `${pairTag}支【${a.zhi}${b.zhi}六合】`);
      }
      if (SIX_HARM[a.zhi] === b.zhi) {
        pushUnique(natal, `${pairTag}支【${a.zhi}${b.zhi}六害】`);
      }
      if ((a.zhi === "子" && b.zhi === "卯") || (a.zhi === "卯" && b.zhi === "子")) {
        pushUnique(natal, `${pairTag}支【子卯无礼之刑】`);
      }
      if (a.zhi === b.zhi && SELF_PUNISH.has(a.zhi)) {
        pushUnique(natal, `${pairTag}支【${a.zhi}${b.zhi}自刑】`);
      }
    }
  }

  const natalBranchSet = new Set(cols.map((c) => c.zhi));
  for (const grp of THREE_HARMONY_GROUPS) {
    const hits = grp.branches.filter((b) => natalBranchSet.has(b));
    if (hits.length === 3) {
      pushUnique(natal, `原局成【${grp.label}】`);
    } else if (hits.length === 2 && hits.includes(grp.branches[1])) {
      pushUnique(natal, `原局【${hits.join("")}半合${grp.element}局】`);
    }
  }
  const yinSiShen = ["寅", "巳", "申"].filter((b) => natalBranchSet.has(b));
  if (yinSiShen.length === 3) pushUnique(natal, "原局【寅巳申三刑全】");
  else if (yinSiShen.length === 2) pushUnique(natal, `原局【${yinSiShen.join("")}相刑】`);

  const chouXuWei = ["丑", "戌", "未"].filter((b) => natalBranchSet.has(b));
  if (chouXuWei.length === 3) pushUnique(natal, "原局【丑戌未三刑全】");

  // Cycle (DaYun & LiuNian) vs Natal Pillars
  const cycle: string[] = [];
  const checkCycleAgainstNatal = (tag: string, gz: string) => {
    if (gz.length !== 2) return;
    const g = gz[0];
    const z = gz[1];
    for (const c of cols) {
      const targetName =
        c.label === "月" ? "月令提纲" : c.label === "日" ? "日支夫妻宫" : `${c.label}柱`;
      if (SIX_CLASH[z] === c.zhi) {
        if (isStemClash(g, c.gan)) {
          cycle.push(`${tag}【${gz}】与${targetName}【${c.gan}${c.zhi}】天克地冲（强变动信号）`);
        } else {
          cycle.push(`${tag}支【${z}】冲动${targetName}【${c.zhi}】`);
        }
      } else if (SIX_HARMONY[z] === c.zhi) {
        cycle.push(`${tag}支【${z}】与${targetName}【${c.zhi}】六合`);
      } else if (g === c.gan && z === c.zhi) {
        cycle.push(`${tag}【${gz}】伏吟${targetName}【${c.gan}${c.zhi}】`);
      }
      if (STEM_FIVE_HARMONY[g]?.partner === c.gan && c.label === "日") {
        cycle.push(`${tag}干【${g}】合动日主【${c.gan}】（${g}${c.gan}五合）`);
      }
    }
    // Check if cycle branch completes a full 3-harmony with 2 natal branches
    for (const grp of THREE_HARMONY_GROUPS) {
      if (grp.branches.includes(z)) {
        const others = grp.branches.filter((b) => b !== z);
        if (others.every((b) => natalBranchSet.has(b))) {
          cycle.push(`${tag}支【${z}】引动原局凑全【${grp.label}】`);
        }
      }
    }
  };

  if (daYunGZ) checkCycleAgainstNatal("当前大运", daYunGZ);
  checkCycleAgainstNatal(`今年流年`, yearGZ);
  if (daYunGZ && daYunGZ === yearGZ) {
    cycle.unshift(`大运与流年同为【${yearGZ}】（岁运并临）`);
  }

  return { natalInteractions: natal, cycleInteractions: cycle };
}

function formatPalaceBriefForSanFang(pal: ZiweiPalace): string {
  const isEmpty = pal.majorStars.length === 0;
  const effMaj = isEmpty ? pal.borrowedMajorStars : pal.majorStars;
  const effAux = isEmpty
    ? [...pal.auxStars, ...pal.borrowedAuxStars.map((x) => `${x}借`)]
    : pal.auxStars;
  const effSha = isEmpty
    ? [...pal.shaStars, ...pal.borrowedShaStars.map((x) => `${x}借`)]
    : pal.shaStars;
  const maj =
    effMaj.map((s) => `${s.name}(${s.brightness}${s.sihua ? "·" + s.sihua : ""})`).join("、") +
    (isEmpty ? "[借]" : "");
  const extras = [
    effAux.length ? `辅:${effAux.join("、")}` : "",
    effSha.length ? `煞:${effSha.join("、")}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return `${pal.palaceName}[${pal.stem}${pal.branch}]：${maj || "空宫"}${extras ? `（${extras}）` : ""}`;
}

function buildKeyPalaceSanFang(palaces: ZiweiPalace[]): ZiweiSanFangSummary[] {
  const targets = ["命宫", "事业", "财帛", "夫妻"];
  return targets.map((name) => {
    const pal = palaces.find((p) => p.palaceName === name) ?? palaces[0];
    const opp = palaces[mod12(pal.index + 6)];
    const t1 = palaces[mod12(pal.index + 4)];
    const t2 = palaces[mod12(pal.index - 4)];
    return {
      palaceName: pal.palaceName,
      branch: pal.branch,
      stem: pal.stem,
      isEmptyBorrowed: pal.majorStars.length === 0,
      selfStars: formatPalaceBriefForSanFang(pal),
      oppositePalace: formatPalaceBriefForSanFang(opp),
      trinePalaces: [formatPalaceBriefForSanFang(t1), formatPalaceBriefForSanFang(t2)],
    };
  });
}

function findStarPalace(palaces: ZiweiPalace[], starName: string): ZiweiPalace {
  const direct = palaces.find(
    (p) =>
      p.majorStars.some((s) => s.name === starName) ||
      p.auxStars.some((a) => a.replace(/\(.*\)/, "") === starName)
  );
  return direct ?? palaces[0];
}

function mapSihuaLandings(palaces: ZiweiPalace[], stem: string): ZiweiSihuaLanding {
  const sh = ZHONGZHOU_SIHUA[stem] ?? ZHONGZHOU_SIHUA["甲"];
  const mk = (star: string) => {
    const p = findStarPalace(palaces, star);
    return { star, palace: p.palaceName, branch: p.branch };
  };
  return {
    lu: mk(sh.lu),
    quan: mk(sh.quan),
    ke: mk(sh.ke),
    ji: mk(sh.ji),
  };
}

function computeLiuYaoPositions(palaces: ZiweiPalace[], stem: string, branch: string): ZiweiLiuYaoSet {
  const fmt = (idx: number) => {
    const p = palaces[mod12(idx)];
    return `${p.palaceName}[${p.branch}]`;
  };
  const luIdx = getLuCunIndex(stem);
  const brIdx = Math.max(0, BRANCHES.indexOf(branch as typeof BRANCHES[number]));
  const [kuiIdx, yueIdx] = getKuiYueIndices(stem);
  return {
    luCun: fmt(luIdx),
    qingYang: fmt(luIdx + 1),
    tuoLuo: fmt(luIdx - 1),
    tianMa: fmt(getTianMaIndex(brIdx)),
    tianKui: fmt(kuiIdx),
    tianYue: fmt(yueIdx),
  };
}

function buildZiweiDynamicLayers(
  palaces: ZiweiPalace[],
  mingIndex: number,
  yearSihua: { lu: string; quan: string; ke: string; ji: string },
  birthYear: number,
  targetDate: Date
): ZiweiDynamicLayers {
  const cnNow = getChinaNow(targetDate);
  const y = cnNow.getUTCFullYear();
  const solar = Solar.fromYmdHms(y, cnNow.getUTCMonth() + 1, cnNow.getUTCDate(), 12, 0, 0);
  const lunar = solar.getLunar();
  const lnYearGan = lunar.getYearGan();
  const lnYearZhi = lunar.getYearZhi();
  const nominalAge = Math.max(1, y - birthYear + 1);

  const dxPal =
    palaces.find((p) => nominalAge >= p.daXianRange[0] && nominalAge <= p.daXianRange[1]) ??
    palaces[mingIndex];
  const lnPal = palaces.find((p) => p.branch === lnYearZhi) ?? palaces[mingIndex];

  const dxSihua = mapSihuaLandings(palaces, dxPal.stem);
  const lnSihua = mapSihuaLandings(palaces, lnYearGan);
  const dxLiuYao = computeLiuYaoPositions(palaces, dxPal.stem, dxPal.branch);
  const lnLiuYao = computeLiuYaoPositions(palaces, lnYearGan, lnYearZhi);

  // Detect Zhongzhou 3-layer SiHua & Sha overlap alerts (L4017-L4029)
  const alerts: string[] = [];
  const natalJiPal = findStarPalace(palaces, yearSihua.ji);
  const dxJiPal = findStarPalace(palaces, dxSihua.ji.star);
  const lnJiPal = findStarPalace(palaces, lnSihua.ji.star);
  const natalLuPal = findStarPalace(palaces, yearSihua.lu);
  const dxLuPal = findStarPalace(palaces, dxSihua.lu.star);
  const lnLuPal = findStarPalace(palaces, lnSihua.lu.star);

  const checkPair = (
    p1: ZiweiPalace,
    l1: string,
    p2: ZiweiPalace,
    l2: string,
    kind: "ji" | "lu"
  ) => {
    if (p1.index === p2.index) {
      alerts.push(
        kind === "ji"
          ? `【双忌同宫（最强警示）】${l1}与${l2}同落原局「${p1.palaceName}[${p1.branch}]」，该领域压力集中、防执念误判`
          : `【双禄叠宫（强机遇）】${l1}与${l2}同落原局「${p1.palaceName}[${p1.branch}]」，利主动放大成果`
      );
    } else if (mod12(p1.index + 6) === p2.index) {
      alerts.push(
        kind === "ji"
          ? `【双忌对冲（次强警示）】${l1}（${p1.palaceName}）与${l2}（${p2.palaceName}）在「${p1.branch}-${p2.branch}轴」对冲，防突发波折`
          : `【双禄对拱】${l1}（${p1.palaceName}）与${l2}（${p2.palaceName}）对宫相照，外援与变现顺畅`
      );
    }
  };

  checkPair(dxJiPal, `大限${dxSihua.ji.star}忌`, lnJiPal, `流年${lnSihua.ji.star}忌`, "ji");
  checkPair(natalJiPal, `生年${yearSihua.ji}忌`, lnJiPal, `流年${lnSihua.ji.star}忌`, "ji");
  checkPair(natalJiPal, `生年${yearSihua.ji}忌`, dxJiPal, `大限${dxSihua.ji.star}忌`, "ji");
  checkPair(dxLuPal, `大限${dxSihua.lu.star}禄`, lnLuPal, `流年${lnSihua.lu.star}禄`, "lu");
  checkPair(natalLuPal, `生年${yearSihua.lu}禄`, lnLuPal, `流年${lnSihua.lu.star}禄`, "lu");

  // 禄逢冲破：流年化忌同宫或对冲大限/生年化禄
  if (lnJiPal.index === dxLuPal.index || mod12(lnJiPal.index + 6) === dxLuPal.index) {
    alerts.push(
      `【禄逢忌冲】流年${lnSihua.ji.star}忌（${lnJiPal.palaceName}）冲会大限${dxSihua.lu.star}禄（${dxLuPal.palaceName}），防先甜后苦或见好不收`
    );
  }

  // 羊陀夹忌 / 双羊冲会
  const dxYangIdx = mod12(getLuCunIndex(dxPal.stem) + 1);
  const lnYangIdx = mod12(getLuCunIndex(lnYearGan) + 1);
  const lnLuIdx = getLuCunIndex(lnYearGan);
  if (dxYangIdx === lnYangIdx || mod12(dxYangIdx + 6) === lnYangIdx) {
    alerts.push(
      `【运羊冲流羊】大限擎羊（${palaces[dxYangIdx].palaceName}）与流年擎羊（${palaces[lnYangIdx].palaceName}）冲会，办事忌急躁硬碰与口舌冲突`
    );
  }
  if (lnLuIdx === lnJiPal.index || lnLuIdx === dxJiPal.index) {
    const p = palaces[lnLuIdx];
    alerts.push(
      `【羊陀夹忌】流年擎羊、陀罗夹住化忌所在的「${p.palaceName}[${p.branch}]」，该宫领域宜守成、忌冒进`
    );
  }

  return {
    targetYear: y,
    nominalAge,
    daXian: {
      palaceName: dxPal.palaceName,
      branch: dxPal.branch,
      stem: dxPal.stem,
      range: dxPal.daXianRange,
      sihua: dxSihua,
      liuYao: dxLiuYao,
    },
    liuNian: {
      yearGanZhi: `${lnYearGan}${lnYearZhi}`,
      branch: lnYearZhi,
      palaceName: lnPal.palaceName,
      sihua: lnSihua,
      liuYao: lnLiuYao,
    },
    overlapAlerts: alerts,
  };
}

const ANNUAL_JIEQI_ORDER = [
  "立春", "惊蛰", "清明", "立夏", "芒种", "小暑",
  "立秋", "白露", "寒露", "立冬", "大雪", "小寒",
] as const;

// Compute exact 12 solar-term months of the current Ganzhi year (寅月立春 -> 丑月小寒)
export function computeAnnualMonths(
  targetJsDate: Date,
  bazi: BaziChart,
  ziwei: ZiweiChart | null
): AnnualMonthTransit[] {
  const cnNow = getChinaNow(targetJsDate);
  const nowY = cnNow.getUTCFullYear();
  const nowM = cnNow.getUTCMonth() + 1;
  const nowD = cnNow.getUTCDate();
  const nowYmd = `${nowY}-${String(nowM).padStart(2, "0")}-${String(nowD).padStart(2, "0")}`;

  // Determine the Ganzhi year (before 立春 belongs to previous Gregorian year's Ganzhi year)
  const curLiChun = Solar.fromYmdHms(nowY, 6, 15, 12, 0, 0).getLunar().getJieQiTable()["立春"];
  const gzYear = curLiChun && nowYmd < curLiChun.toYmd() ? nowY - 1 : nowY;

  const tblCur = Solar.fromYmdHms(gzYear, 6, 15, 12, 0, 0).getLunar().getJieQiTable();
  const tblNext = Solar.fromYmdHms(gzYear + 1, 6, 15, 12, 0, 0).getLunar().getJieQiTable();
  const tblNextJan = Solar.fromYmdHms(gzYear + 1, 1, 15, 12, 0, 0).getLunar().getJieQiTable();

  const starts: Solar[] = ANNUAL_JIEQI_ORDER.map((jq, idx) =>
    idx < 11 ? tblCur[jq] : tblNextJan["小寒"]
  );
  const nextLiChun = tblNext["立春"];

  // Precompute Zhongzhou DouJun for this Ganzhi year
  let douJunIdx = -1;
  if (ziwei) {
    const midSolar = Solar.fromYmdHms(gzYear, 6, 15, 12, 0, 0);
    const lnZhi = midSolar.getLunar().getYearZhi();
    const lnIdx = BRANCHES.indexOf(lnZhi as typeof BRANCHES[number]);
    const birthM = ziwei.lunarMonthUsed;
    const birthTimeIdx = mod12(ziwei.shenIndex - 2 - (birthM - 1));
    douJunIdx = mod12(lnIdx - (birthM - 1) + birthTimeIdx);
  }

  const natalDayBr = bazi.pillars.day.zhi;
  const natalMonthBr = bazi.pillars.month.zhi;
  const out: AnnualMonthTransit[] = [];

  for (let i = 0; i < 12; i++) {
    const st = starts[i];
    const nextSt = i < 11 ? starts[i + 1] : nextLiChun;
    if (!st || !nextSt) continue;

    // Sample midpoint (+10 days after JieQi start) to guarantee exact month GanZhi
    const stUtc = Date.UTC(st.getYear(), st.getMonth() - 1, st.getDay());
    const endUtc = Date.UTC(nextSt.getYear(), nextSt.getMonth() - 1, nextSt.getDay()) - 86400000;
    const midDate = new Date(stUtc + 10 * 86400000);
    const endDate = new Date(endUtc);

    const midSolar = Solar.fromYmdHms(
      midDate.getUTCFullYear(),
      midDate.getUTCMonth() + 1,
      midDate.getUTCDate(),
      12,
      0,
      0
    );
    const monthGZ = midSolar.getLunar().getEightChar().getMonth();
    const mGan = monthGZ[0];
    const mZhi = monthGZ[1];
    const tenGod = getTenGod(bazi.dayMaster, mGan);
    const gFav = bazi.favorableElements.includes(STEM_ELEMENT[mGan]);
    const zFav = bazi.favorableElements.includes(BRANCH_ELEMENT[mZhi]);

    const notes: string[] = [];
    if (gFav && zFav) notes.push("干支双合喜用");
    else if (zFav) notes.push("地支得喜用");
    else if (gFav) notes.push("天干透喜用");
    else notes.push("偏重考验蓄力");
    if (SIX_CLASH[mZhi] === natalDayBr) notes.push(`冲日支(${natalDayBr})`);
    if (SIX_CLASH[mZhi] === natalMonthBr) notes.push(`冲月令(${natalMonthBr})`);
    if (SIX_HARMONY[mZhi] === natalDayBr) notes.push(`合日支(${natalDayBr})`);

    const startYmd = st.toYmd();
    const endYmd = `${endDate.getUTCFullYear()}-${String(endDate.getUTCMonth() + 1).padStart(2, "0")}-${String(
      endDate.getUTCDate()
    ).padStart(2, "0")}`;
    const shortEnd = `${String(endDate.getUTCMonth() + 1).padStart(2, "0")}-${String(
      endDate.getUTCDate()
    ).padStart(2, "0")}`;

    let ziweiPalace: string | undefined;
    let ziweiSihuaBrief: string | undefined;
    if (ziwei && douJunIdx >= 0) {
      const lyIdx = mod12(douJunIdx + i);
      const pal = ziwei.palaces[lyIdx];
      ziweiPalace = `${pal.palaceName}[${pal.branch}]`;
      const lySh = ZHONGZHOU_SIHUA[mGan];
      if (lySh) ziweiSihuaBrief = `${lySh.lu}禄 / ${lySh.ji}忌`;
    }

    out.push({
      monthIndex: i + 1,
      jieQiName: ANNUAL_JIEQI_ORDER[i],
      solarRange: `${startYmd}~${shortEnd}`,
      monthGanZhi: monthGZ,
      baziTenGod: tenGod,
      baziFavorable: gFav || zFav,
      baziNote: notes.join("·"),
      ziweiPalace,
      ziweiSihuaBrief,
      isCurrent: nowYmd >= startYmd && nowYmd <= endYmd,
    });
  }

  return out;
}
