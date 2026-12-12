#!/usr/bin/env python3
"""
将 ../三命通会-Wiki/wiki/ 下的所有 Markdown 词条（严格排除 raw/ 版权 PDF）
编译为 Cloudflare Worker 可直接打包的静态数据文件：
  - src/generated/wiki-data.ts

运行方式（在 mingli-mcp-worker 目录下）：
  python3 scripts/sync_wiki.py
"""

import json
import os
import re
from collections import Counter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
WIKI_ROOT = os.path.join(os.path.dirname(PROJECT_DIR), "三命通会-Wiki", "wiki")
OUT_TS = os.path.join(PROJECT_DIR, "src", "generated", "wiki-data.ts")

LINK_RE = re.compile(r"\[\[([^\]|#]+?)(?:\\)?(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]")

CATEGORY_META = {
    "00-典籍总览": {"label": "典籍总览", "color": "#64748B", "galaxy": "bazi"},
    "01-五行干支与纳音": {"label": "五行干支纳音", "color": "#2563EB", "galaxy": "bazi"},
    "02-四柱排盘与岁运刑冲": {"label": "四柱岁运刑冲", "color": "#3B82F6", "galaxy": "bazi"},
    "03-八字神煞": {"label": "八字神煞", "color": "#10B981", "galaxy": "bazi"},
    "04-十神正格与日主喜忌": {"label": "十神正格", "color": "#EF4444", "galaxy": "bazi"},
    "05-命格变格与外格": {"label": "命格变格", "color": "#EC4899", "galaxy": "bazi"},
    "06-人事推断与日时断法": {"label": "人事与日时断", "color": "#F97316", "galaxy": "bazi"},
    "07-论命精要与经典赋诀": {"label": "经典赋诀", "color": "#EAB308", "galaxy": "bazi"},
    "08-子平诸家经典与调候": {"label": "渊海·滴天髓·穷通", "color": "#06B6D4", "galaxy": "bazi"},
    "09-中州派紫微斗数": {"label": "中州派紫微斗数", "color": "#8B5CF6", "galaxy": "ziwei"},
}


def parse_frontmatter(text: str):
    if not text.startswith("---\n"):
        return {}, text
    end = text.find("\n---\n", 4)
    if end == -1:
        return {}, text
    fm_block = text[4:end]
    body = text[end + 5 :].strip()
    meta = {}
    cur_list_key = None
    for line in fm_block.splitlines():
        if line.startswith("  - ") and cur_list_key:
            meta.setdefault(cur_list_key, []).append(line[4:].strip())
            continue
        cur_list_key = None
        if ":" in line:
            k, v = line.split(":", 1)
            k = k.strip()
            v = v.strip()
            if v == "":
                meta[k] = []
                cur_list_key = k
            else:
                meta[k] = v
    return meta, body


def extract_summary(body: str) -> str:
    for para in body.split("\n\n"):
        p = para.strip()
        if not p or p.startswith("#") or p.startswith("|") or p.startswith(">") or p.startswith("```"):
            continue
        cleaned = re.sub(r"\[\[([^\]|]+?)(?:\\)?\|([^\]]+)\]\]", r"\2", p)
        cleaned = re.sub(r"\[\[([^\]]+)\]\]", r"\1", cleaned)
        cleaned = re.sub(r"[*_`]", "", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        if len(cleaned) >= 18:
            return cleaned[:160] + ("…" if len(cleaned) > 160 else "")
    return ""


def parse_tiaohou_table(body: str):
    """Parse the 120 stem x month combinations from 穷通宝鉴十干十二月调候总表.md"""
    pairs = [
        ("一、甲木、乙木", "甲", "乙"),
        ("二、丙火、丁火", "丙", "丁"),
        ("三、戊土、己土", "戊", "己"),
        ("四、庚金、辛金", "庚", "辛"),
        ("五、壬水、癸水", "壬", "癸"),
    ]
    result = {}
    sections = re.split(r"\n## ", "\n" + body)
    for sec in sections:
        matched = None
        for prefix, s1, s2 in pairs:
            if sec.startswith(prefix):
                matched = (s1, s2)
                break
        if not matched:
            continue
        s1, s2 = matched
        result.setdefault(s1, {})
        result.setdefault(s2, {})
        for line in sec.splitlines():
            line = line.strip()
            if not line.startswith("| **"):
                continue
            cols = [c.strip() for c in line.strip("|").split("|")]
            if len(cols) < 3:
                continue
            m_match = re.search(r"\*\*([寅卯辰巳午未申酉戌亥子丑])月", cols[0])
            if not m_match:
                continue
            branch = m_match.group(1)
            result[s1][branch] = re.sub(r"\*\*", "", cols[1])
            result[s2][branch] = re.sub(r"\*\*", "", cols[2])
    return result


def parse_ditiansui_stems(body: str):
    """Parse the 10-stem poems from 滴天髓总览与天道地道人道.md"""
    stems = {}
    for line in body.splitlines():
        line = line.strip()
        if not line.startswith("| **"):
            continue
        cols = [c.strip() for c in line.strip("|").split("|")]
        if len(cols) >= 3:
            m = re.match(r"\*\*([甲乙丙丁戊己庚辛壬癸])", cols[0])
            if m:
                stems[m.group(1)] = {
                    "poem": re.sub(r"\*\*", "", cols[1]),
                    "note": re.sub(r"\*\*", "", cols[2]),
                }
    return stems


def main():
    assert os.path.isdir(WIKI_ROOT), f"Wiki directory not found: {WIKI_ROOT}"
    notes_by_id = {}

    for dirpath, _, filenames in sorted(os.walk(WIKI_ROOT)):
        for fn in sorted(filenames):
            if not fn.endswith(".md"):
                continue
            full_path = os.path.join(dirpath, fn)
            stem = os.path.splitext(fn)[0]
            rel_dir = os.path.relpath(dirpath, WIKI_ROOT)
            with open(full_path, "r", encoding="utf-8") as f:
                raw = f.read()
            meta, body = parse_frontmatter(raw)
            cat = meta.get("category", rel_dir)
            is_bridge = stem == "八字与紫微斗数跨体系对照"
            cat_info = CATEGORY_META.get(cat, {"label": cat, "color": "#64748B", "galaxy": "bazi"})

            notes_by_id[stem] = {
                "id": stem,
                "title": meta.get("title", stem),
                "aliases": meta.get("aliases", []) if isinstance(meta.get("aliases"), list) else [],
                "tags": meta.get("tags", []) if isinstance(meta.get("tags"), list) else [],
                "book": meta.get("book", ""),
                "volume": meta.get("volume", ""),
                "pages": meta.get("pages", ""),
                "category": cat,
                "categoryLabel": "跨体系桥梁" if is_bridge else cat_info["label"],
                "color": "#F59E0B" if is_bridge else cat_info["color"],
                "galaxy": "bridge" if is_bridge else cat_info["galaxy"],
                "summary": extract_summary(body),
                "body": body,
                "outLinks": [],
                "inLinks": [],
            }

    # Build deduplicated edges
    edges = []
    in_counts = Counter()
    for note_id, note in sorted(notes_by_id.items()):
        cleaned = re.sub(r"```.*?```", "", note["body"], flags=re.S)
        cleaned = re.sub(r"`[^`]+`", "", cleaned)
        seen = set()
        for m in LINK_RE.finditer(cleaned):
            target = m.group(1).strip()
            if target in notes_by_id and target != note_id and target not in seen:
                seen.add(target)
                note["outLinks"].append(target)
                notes_by_id[target]["inLinks"].append(note_id)
                in_counts[target] += 1
                edges.append({"source": note_id, "target": target})

    tiaohou = parse_tiaohou_table(notes_by_id["穷通宝鉴十干十二月调候总表"]["body"])
    ditiansui_stems = parse_ditiansui_stems(notes_by_id["滴天髓总览与天道地道人道"]["body"])

    # Verify all 120 tiaohou entries parsed cleanly
    tiaohou_count = sum(len(v) for v in tiaohou.values())
    assert tiaohou_count == 120, f"Expected 120 tiaohou entries, got {tiaohou_count}"
    assert len(ditiansui_stems) == 10, f"Expected 10 ditiansui stems, got {len(ditiansui_stems)}"

    zhongzhou_sihua = [
        {"stem": "甲", "lu": "廉贞", "quan": "破军", "ke": "武曲", "ji": "太阳", "verse": "甲廉破武阳", "unique": False, "note": "常规一致"},
        {"stem": "乙", "lu": "天机", "quan": "天梁", "ke": "紫微", "ji": "太阴", "verse": "乙机梁紫阴", "unique": False, "note": "常规一致"},
        {"stem": "丙", "lu": "天同", "quan": "天机", "ke": "文昌", "ji": "廉贞", "verse": "丙同机昌廉", "unique": False, "note": "常规一致"},
        {"stem": "丁", "lu": "太阴", "quan": "天同", "ke": "天机", "ji": "巨门", "verse": "丁阴同机巨", "unique": False, "note": "常规一致"},
        {"stem": "戊", "lu": "贪狼", "quan": "太阴", "ke": "太阳", "ji": "天机", "verse": "戊贪阴阳机", "unique": True, "note": "中州独门：戊干化科为太阳（坊间多作右弼）"},
        {"stem": "己", "lu": "武曲", "quan": "贪狼", "ke": "天梁", "ji": "文曲", "verse": "己武贪梁曲", "unique": False, "note": "常规一致"},
        {"stem": "庚", "lu": "太阳", "quan": "武曲", "ke": "天府", "ji": "天同", "verse": "庚阳武府同", "unique": True, "note": "中州独门：庚干化科为天府（坊间多作太阴/天同）"},
        {"stem": "辛", "lu": "巨门", "quan": "太阳", "ke": "文曲", "ji": "文昌", "verse": "辛巨阳曲昌", "unique": False, "note": "常规一致"},
        {"stem": "壬", "lu": "天梁", "quan": "紫微", "ke": "天府", "ji": "武曲", "verse": "壬梁紫府武", "unique": True, "note": "中州独门：壬干化科为天府（坊间多作左辅）"},
        {"stem": "癸", "lu": "破军", "quan": "巨门", "ke": "太阴", "ji": "贪狼", "verse": "癸破巨阴贪", "unique": False, "note": "常规一致"},
    ]

    ziwei_stars = [
        {"name": "紫微", "group": "紫微系", "element": "阴土", "nature": "帝曜（统御调解）", "miao": "丑午未", "xian": "不喜辰戌", "like": "百官朝拱、辅弼/昌曲夹", "avoid": "在野孤君、巨门进谗、火铃羊陀夹"},
        {"name": "天机", "group": "紫微系", "element": "阴木", "nature": "善星（智囊谋士）", "miao": "子午", "xian": "丑未", "like": "化禄权科、辅弼魁钺", "avoid": "化忌（钻牛角尖）、四煞空劫"},
        {"name": "太阳", "group": "紫微系", "element": "阳火", "nature": "贵星（官禄主·主贵不主富）", "miao": "卯午（巳午极旺）", "xian": "戌亥子丑", "like": "日生人、百官朝拱、禄马交驰", "avoid": "巨门掩光、化忌、四煞"},
        {"name": "武曲", "group": "紫微系", "element": "阴金", "nature": "财星（刚毅决断）", "miao": "辰戌丑未", "xian": "卯", "like": "化禄、禄存、天马", "avoid": "化忌、火铃同度、昌曲文曜"},
        {"name": "天同", "group": "紫微系", "element": "阳水", "nature": "福星（精神享乐）", "miao": "卯巳亥", "xian": "丑午未", "like": "适度煞忌激发、禄权科辅弼", "avoid": "过逸无激、过多桃花空劫"},
        {"name": "廉贞", "group": "紫微系", "element": "阴火", "nature": "次桃花·囚星（情法公关）", "miao": "寅未申", "xian": "巳亥", "like": "文昌文曲、化禄、府相调和", "avoid": "化忌（情伤脓血官非）、四煞天刑"},
        {"name": "天府", "group": "天府系", "element": "阳土", "nature": "财库（守成统筹）", "miao": "子丑寅辰未戌", "xian": "酉", "like": "禄存/化禄实库、天相庙旺、辅弼", "avoid": "空库露库（见空劫四煞无禄）"},
        {"name": "太阴", "group": "天府系", "element": "阴水", "nature": "富星（田宅主·主富温柔）", "miao": "亥子丑", "xian": "卯巳午", "like": "夜生人、禄权科、文昌文曲", "avoid": "落陷化忌加四煞（阴分亏损）"},
        {"name": "贪狼", "group": "天府系", "element": "阳木", "nature": "正桃花（欲望才艺玄学）", "miao": "辰戌丑未", "xian": "巳亥", "like": "火星/铃星（火贪铃贪）、空曜转清", "avoid": "化忌带桃花杂曜、昌曲颠倒"},
        {"name": "巨门", "group": "天府系", "element": "阴水", "nature": "暗曜（口才是非研究）", "miao": "寅卯申酉", "xian": "辰戌", "like": "太阳庙旺解暗、化禄化权禄存", "avoid": "化忌加煞、太阳落陷"},
        {"name": "天相", "group": "天府系", "element": "阳水", "nature": "印星（礼仪公正辅佐）", "miao": "子丑寅", "xian": "卯酉", "like": "财荫夹印、左右昌曲、天府实库", "avoid": "刑忌夹印（受制官非）"},
        {"name": "天梁", "group": "天府系", "element": "阳土", "nature": "荫星（清贵孤克解厄）", "miao": "子午寅卯", "xian": "巳酉亥", "like": "阳梁昌禄、化科、天巫", "avoid": "化禄反招是非、擎羊天刑（手术诉讼）"},
        {"name": "七杀", "group": "天府系", "element": "阴金", "nature": "将星（开拓肃杀·永不四化）", "miao": "丑寅申戌", "xian": "卯酉", "like": "紫微化杀为权、禄存化禄、辅弼", "avoid": "四煞并照、化忌冲破"},
        {"name": "破军", "group": "天府系", "element": "阴水", "nature": "耗星（先破后成开创）", "miao": "子午未", "xian": "寅申酉", "like": "紫微驾驭、化禄化权禄存", "avoid": "无禄逢四煞空劫化忌"},
    ]

    notes_list = list(notes_by_id.values())
    os.makedirs(os.path.dirname(OUT_TS), exist_ok=True)

    payload = {
        "stats": {
            "noteCount": len(notes_list),
            "edgeCount": len(edges),
            "tiaohouCount": tiaohou_count,
        },
        "categories": CATEGORY_META,
        "notes": notes_list,
        "edges": edges,
        "tiaohou": tiaohou,
        "ditiansuiStems": ditiansui_stems,
        "zhongzhouSihua": zhongzhou_sihua,
        "ziweiStars": ziwei_stars,
    }

    ts_code = (
        "// AUTO-GENERATED by scripts/sync_wiki.py — DO NOT EDIT MANUALLY.\n"
        "// Source: ../三命通会-Wiki/wiki/ (raw/ PDFs strictly excluded)\n\n"
        "export interface WikiNote {\n"
        "  id: string;\n"
        "  title: string;\n"
        "  aliases: string[];\n"
        "  tags: string[];\n"
        "  book: string;\n"
        "  volume: string;\n"
        "  pages: string;\n"
        "  category: string;\n"
        "  categoryLabel: string;\n"
        "  color: string;\n"
        "  galaxy: 'bazi' | 'ziwei' | 'bridge';\n"
        "  summary: string;\n"
        "  body: string;\n"
        "  outLinks: string[];\n"
        "  inLinks: string[];\n"
        "}\n\n"
        "export interface WikiEdge {\n"
        "  source: string;\n"
        "  target: string;\n"
        "}\n\n"
        "export interface SihuaEntry {\n"
        "  stem: string;\n"
        "  lu: string;\n"
        "  quan: string;\n"
        "  ke: string;\n"
        "  ji: string;\n"
        "  verse: string;\n"
        "  unique: boolean;\n"
        "  note: string;\n"
        "}\n\n"
        "export interface ZiweiStarEntry {\n"
        "  name: string;\n"
        "  group: string;\n"
        "  element: string;\n"
        "  nature: string;\n"
        "  miao: string;\n"
        "  xian: string;\n"
        "  like: string;\n"
        "  avoid: string;\n"
        "}\n\n"
        "export interface WikiDataset {\n"
        "  stats: { noteCount: number; edgeCount: number; tiaohouCount: number };\n"
        "  categories: Record<string, { label: string; color: string; galaxy: string }>;\n"
        "  notes: WikiNote[];\n"
        "  edges: WikiEdge[];\n"
        "  tiaohou: Record<string, Record<string, string>>;\n"
        "  ditiansuiStems: Record<string, { poem: string; note: string }>;\n"
        "  zhongzhouSihua: SihuaEntry[];\n"
        "  ziweiStars: ZiweiStarEntry[];\n"
        "}\n\n"
        f"export const WIKI_DATA: WikiDataset = {json.dumps(payload, ensure_ascii=False)};\n"
    )

    with open(OUT_TS, "w", encoding="utf-8") as f:
        f.write(ts_code)

    size_kb = os.path.getsize(OUT_TS) / 1024.0
    print(
        f"Generated {OUT_TS} ({size_kb:.1f} KB): "
        f"{len(notes_list)} notes, {len(edges)} edges, {tiaohou_count} tiaohou entries, "
        f"{len(zhongzhou_sihua)} sihua, {len(ziwei_stars)} ziwei stars."
    )


if __name__ == "__main__":
    main()
