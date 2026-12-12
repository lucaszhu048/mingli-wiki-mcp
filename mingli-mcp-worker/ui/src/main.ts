import "./styles.css";
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

interface NoteMeta {
  id: string;
  title: string;
  aliases: string[];
  tags: string[];
  book: string;
  volume: string;
  pages: string;
  category: string;
  categoryLabel: string;
  color: string;
  galaxy: "bazi" | "ziwei" | "bridge";
  summary: string;
  outLinks: string[];
  inLinks: string[];
}

interface NoteFull extends NoteMeta {
  body: string;
}

interface Edge {
  source: string;
  target: string;
}

interface SihuaEntry {
  stem: string;
  lu: string;
  quan: string;
  ke: string;
  ji: string;
  verse: string;
  unique: boolean;
  note: string;
}

interface ZiweiStarEntry {
  name: string;
  group: string;
  element: string;
  nature: string;
  miao: string;
  xian: string;
  like: string;
  avoid: string;
}

interface BootstrapPayload {
  stats: { noteCount: number; edgeCount: number; tiaohouCount: number };
  categories: Record<string, { label: string; color: string; galaxy: string }>;
  notes: NoteMeta[];
  edges: Edge[];
  tiaohou: Record<string, Record<string, string>>;
  ditiansuiStems: Record<string, { poem: string; note: string }>;
  zhongzhouSihua: SihuaEntry[];
  ziweiStars: ZiweiStarEntry[];
}

interface GraphNode extends NoteMeta {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  degree: number;
}

const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
const MONTHS = [
  { branch: "寅", label: "寅月·正月" },
  { branch: "卯", label: "卯月·二月" },
  { branch: "辰", label: "辰月·三月" },
  { branch: "巳", label: "巳月·四月" },
  { branch: "午", label: "午月·五月" },
  { branch: "未", label: "未月·六月" },
  { branch: "申", label: "申月·七月" },
  { branch: "酉", label: "酉月·八月" },
  { branch: "戌", label: "戌月·九月" },
  { branch: "亥", label: "亥月·十月" },
  { branch: "子", label: "子月·冬月" },
  { branch: "丑", label: "丑月·腊月" },
];

const state = {
  inMcpHost: false,
  canMessage: false,
  canUpdateContext: false,
  data: null as BootstrapPayload | null,
  noteCache: new Map<string, NoteFull>(),
  activeTab: "graph" as "graph" | "wiki" | "tiaohou" | "ziwei",
  selectedNoteId: null as string | null,
  galaxyFilter: "all" as "all" | "bazi" | "ziwei" | "bridge",
  graphSearch: "",
  wikiSearch: "",
  wikiCategory: "all",
  thStem: "甲",
  thMonth: "寅",
  zwStem: "戊",
  zwStarGroup: "all",
};

const mcpApp = new App({ name: "mingli-wiki-workbench", version: "1.0.0" }, {});

// ---- Helpers ----
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineMd(line: string): string {
  let out = escapeHtml(line);
  // [[target\|alias]] or [[target|alias]] or [[target]]
  out = out.replace(
    /\[\[([^\]|]+?)(?:\\)?\|([^\]]+)\]\]/g,
    (_, target, label) =>
      `<a class="wikilink" data-note-id="${target.trim()}">${label.trim()}</a>`
  );
  out = out.replace(
    /\[\[([^\]]+)\]\]/g,
    (_, target) =>
      `<a class="wikilink" data-note-id="${target.trim()}">${target.trim()}</a>`
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return out;
}

function renderMarkdown(md: string): string {
  const lines = md.split("\n");
  const html: string[] = [];
  let inList = false;
  let inTable = false;
  let tableHeaderDone = false;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      html.push("</tbody></table>");
      inTable = false;
      tableHeaderDone = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      closeTable();
      continue;
    }
    if (line === "---") {
      closeList();
      closeTable();
      html.push("<hr/>");
      continue;
    }
    if (line.startsWith("|") && line.endsWith("|")) {
      closeList();
      const cells = line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) {
        continue;
      }
      if (!inTable) {
        html.push("<table><thead><tr>");
        for (const c of cells) html.push(`<th>${renderInlineMd(c)}</th>`);
        html.push("</tr></thead><tbody>");
        inTable = true;
        tableHeaderDone = true;
      } else if (tableHeaderDone) {
        html.push("<tr>");
        for (const c of cells) {
          const withBr = renderInlineMd(c).replace(/&lt;br&gt;/gi, "<br/>");
          html.push(`<td>${withBr}</td>`);
        }
        html.push("</tr>");
      }
      continue;
    }
    closeTable();

    if (line.startsWith("### ")) {
      closeList();
      html.push(`<h3>${renderInlineMd(line.slice(4))}</h3>`);
    } else if (line.startsWith("## ")) {
      closeList();
      html.push(`<h2>${renderInlineMd(line.slice(3))}</h2>`);
    } else if (line.startsWith("# ")) {
      closeList();
      html.push(`<h1>${renderInlineMd(line.slice(2))}</h1>`);
    } else if (line.startsWith("> ")) {
      closeList();
      html.push(`<blockquote>${renderInlineMd(line.slice(2))}</blockquote>`);
    } else if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      const item = line.replace(/^([-*]|\d+\.)\s+/, "");
      html.push(`<li>${renderInlineMd(item)}</li>`);
    } else {
      closeList();
      html.push(`<p>${renderInlineMd(line)}</p>`);
    }
  }
  closeList();
  closeTable();
  return html.join("\n");
}

// ---- Data Bridge (MCP App or Standalone Browser) ----
async function fetchBootstrap(): Promise<BootstrapPayload> {
  if (state.inMcpHost) {
    const res = await mcpApp.callServerTool({
      name: "app_get_bootstrap",
      arguments: {},
    });
    if (res.structuredContent) {
      return res.structuredContent as unknown as BootstrapPayload;
    }
  }
  const resp = await fetch("/api/bootstrap");
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return (await resp.json()) as BootstrapPayload;
}

async function fetchNote(id: string): Promise<NoteFull | null> {
  if (state.noteCache.has(id)) return state.noteCache.get(id)!;
  let note: NoteFull | null = null;
  if (state.inMcpHost) {
    const res = await mcpApp.callServerTool({
      name: "app_get_note",
      arguments: { id },
    });
    const sc = res.structuredContent as { note?: NoteFull } | undefined;
    note = sc?.note ?? null;
  } else {
    const resp = await fetch(`/api/note?id=${encodeURIComponent(id)}`);
    if (resp.ok) note = (await resp.json()) as NoteFull;
  }
  if (note) state.noteCache.set(id, note);
  return note;
}

async function askAi(prompt: string) {
  if (!state.inMcpHost || !state.canMessage) return;
  await mcpApp.sendMessage({
    role: "user",
    content: [{ type: "text", text: prompt }],
  });
}

async function attachContext(label: string, text: string) {
  if (!state.inMcpHost || !state.canUpdateContext) return;
  await mcpApp.updateModelContext({
    content: [
      {
        type: "text",
        text,
        _meta: { "com.google.antigravity/ui": { label } },
      } as unknown as { type: "text"; text: string },
    ],
  });
  const badge = document.getElementById("modeBadge");
  if (badge) {
    const prev = badge.textContent;
    badge.textContent = `已附带：${label}`;
    setTimeout(() => {
      badge.textContent = prev;
    }, 2200);
  }
}

// ---- Tabs ----
function switchTab(tab: "graph" | "wiki" | "tiaohou" | "ziwei") {
  state.activeTab = tab;
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((el) => {
    el.classList.toggle("active", el.dataset.tab === tab);
  });
  document.querySelectorAll<HTMLElement>(".panel").forEach((el) => {
    el.classList.toggle("active", el.id === `panel-${tab}`);
  });
  if (tab === "graph") {
    resizeCanvas();
  }
}

// ---- Force-Directed Dual-Galaxy Graph ----
let graphNodes: GraphNode[] = [];
let graphNodeMap = new Map<string, GraphNode>();
let graphEdges: { source: GraphNode; target: GraphNode }[] = [];
let camX = 0;
let camY = 0;
let camScale = 0.92;
let hoveredNode: GraphNode | null = null;
let draggedNode: GraphNode | null = null;
let isPanning = false;
let panStartX = 0;
let panStartY = 0;
let animId = 0;

function initGraphSimulation() {
  if (!state.data) return;
  const deg = new Map<string, number>();
  for (const e of state.data.edges) {
    deg.set(e.source, (deg.get(e.source) ?? 0) + 1);
    deg.set(e.target, (deg.get(e.target) ?? 0) + 1);
  }

  graphNodes = state.data.notes.map((n, idx) => {
    const angle = (idx / state.data.notes.length) * Math.PI * 2;
    let baseX = -170;
    let spread = 160;
    if (n.galaxy === "ziwei") {
      baseX = 240;
      spread = 110;
    } else if (n.galaxy === "bridge") {
      baseX = 45;
      spread = 20;
    }
    const d = deg.get(n.id) ?? 1;
    return {
      ...n,
      x: baseX + Math.cos(angle * 3.1) * spread,
      y: Math.sin(angle * 2.7) * spread,
      vx: 0,
      vy: 0,
      degree: d,
      radius: Math.max(5.5, Math.min(14, 4.5 + Math.sqrt(d) * 1.7)),
    };
  });

  graphNodeMap = new Map(graphNodes.map((n) => [n.id, n]));
  graphEdges = state.data.edges
    .map((e) => {
      const s = graphNodeMap.get(e.source);
      const t = graphNodeMap.get(e.target);
      return s && t ? { source: s, target: t } : null;
    })
    .filter((x): x is { source: GraphNode; target: GraphNode } => x !== null);

  // Pre-settle simulation for clean initial Dual-Galaxy layout
  for (let iter = 0; iter < 180; iter++) {
    stepPhysics(0.85);
  }
  renderLegend();
  startGraphLoop();
}

function stepPhysics(damping = 0.86) {
  const nCount = graphNodes.length;
  for (let i = 0; i < nCount; i++) {
    const a = graphNodes[i];
    // Gentle galaxy gravity so Bazi (left) & Ziwei (right) stay clearly separated
    const targetX = a.galaxy === "ziwei" ? 235 : a.galaxy === "bridge" ? 45 : -145;
    a.vx += (targetX - a.x) * 0.0045;
    a.vy += (0 - a.y) * 0.0045;

    for (let j = i + 1; j < nCount; j++) {
      const b = graphNodes[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const distSq = dx * dx + dy * dy + 16;
      const force = 1150 / distSq;
      const dist = Math.sqrt(distSq);
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }
  }

  for (const e of graphEdges) {
    const dx = e.target.x - e.source.x;
    const dy = e.target.y - e.source.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const sameGalaxy = e.source.galaxy === e.target.galaxy;
    const ideal = sameGalaxy ? 85 : 190;
    const k = sameGalaxy ? 0.0038 : 0.0012;
    const f = (dist - ideal) * k;
    const fx = (dx / dist) * f;
    const fy = (dy / dist) * f;
    e.source.vx += fx;
    e.source.vy += fy;
    e.target.vx -= fx;
    e.target.vy -= fy;
  }

  for (const n of graphNodes) {
    if (n === draggedNode) continue;
    n.vx *= damping;
    n.vy *= damping;
    n.x += n.vx;
    n.y += n.vy;
  }
}

function isNodeVisible(n: GraphNode): boolean {
  if (state.galaxyFilter === "all") return true;
  if (state.galaxyFilter === "bridge") return n.galaxy === "bridge" || n.inLinks.includes("八字与紫微斗数跨体系对照") || n.outLinks.includes("八字与紫微斗数跨体系对照");
  return n.galaxy === state.galaxyFilter || n.galaxy === "bridge";
}

function resizeCanvas() {
  const canvas = document.getElementById("graphCanvas") as HTMLCanvasElement | null;
  if (!canvas || !canvas.parentElement) return;
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
}

function screenToWorld(sx: number, sy: number) {
  const canvas = document.getElementById("graphCanvas") as HTMLCanvasElement;
  const rect = canvas.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  return {
    x: (sx - cx - camX) / camScale,
    y: (sy - cy - camY) / camScale,
  };
}

function drawGraph() {
  const canvas = document.getElementById("graphCanvas") as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  const labelColor = isDark ? "#e2e8f0" : "#1e293b";
  const edgeBase = isDark ? "rgba(148,163,184,0.16)" : "rgba(100,116,139,0.16)";
  const edgeHi = isDark ? "rgba(167,139,250,0.75)" : "rgba(124,58,237,0.72)";

  ctx.translate(w / 2 + camX, h / 2 + camY);
  ctx.scale(camScale, camScale);

  const q = state.graphSearch.trim().toLowerCase();
  const focusNode = hoveredNode ?? (state.selectedNoteId ? graphNodeMap.get(state.selectedNoteId) ?? null : null);
  const focusNeighbors = new Set<string>();
  if (focusNode) {
    focusNeighbors.add(focusNode.id);
    focusNode.inLinks.forEach((id) => focusNeighbors.add(id));
    focusNode.outLinks.forEach((id) => focusNeighbors.add(id));
  }

  // Draw galaxy region halos
  if (state.galaxyFilter === "all") {
    ctx.font = "700 13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = isDark ? "rgba(96,165,250,0.35)" : "rgba(37,99,235,0.28)";
    ctx.fillText("子平八字星团（四大经典）", -155, -245);
    ctx.fillStyle = isDark ? "rgba(196,181,253,0.42)" : "rgba(124,58,237,0.35)";
    ctx.fillText("中州派紫微斗数星团", 240, -175);
  }

  // Draw edges
  for (const e of graphEdges) {
    if (!isNodeVisible(e.source) || !isNodeVisible(e.target)) continue;
    const highlighted =
      focusNode &&
      (e.source.id === focusNode.id || e.target.id === focusNode.id);
    ctx.beginPath();
    ctx.moveTo(e.source.x, e.source.y);
    ctx.lineTo(e.target.x, e.target.y);
    ctx.strokeStyle = highlighted ? edgeHi : edgeBase;
    ctx.lineWidth = highlighted ? 1.5 : 0.7;
    ctx.stroke();
  }

  // Draw nodes
  for (const n of graphNodes) {
    if (!isNodeVisible(n)) continue;
    const matchesSearch =
      !q ||
      n.title.toLowerCase().includes(q) ||
      n.aliases.some((a) => a.toLowerCase().includes(q)) ||
      n.tags.some((t) => t.toLowerCase().includes(q));
    const dimmed =
      (q && !matchesSearch) || (focusNode && !focusNeighbors.has(n.id));

    ctx.globalAlpha = dimmed ? 0.18 : 1;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
    ctx.fillStyle = n.color;
    ctx.fill();

    if (n.id === state.selectedNoteId || n === hoveredNode || (q && matchesSearch)) {
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = isDark ? "#ffffff" : "#0f172a";
      ctx.stroke();
    }

    const showLabel =
      camScale > 0.78 ||
      n.degree >= 14 ||
      n.galaxy === "ziwei" ||
      n.galaxy === "bridge" ||
      n === hoveredNode ||
      n.id === state.selectedNoteId ||
      (q && matchesSearch);

    if (showLabel) {
      ctx.font =
        n.id === state.selectedNoteId || n === hoveredNode
          ? "700 12px sans-serif"
          : "500 10.5px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = labelColor;
      ctx.fillText(n.title, n.x, n.y + n.radius + 12);
    }
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

function startGraphLoop() {
  if (animId) cancelAnimationFrame(animId);
  const tick = () => {
    if (state.activeTab === "graph") {
      stepPhysics(0.84);
      drawGraph();
    }
    animId = requestAnimationFrame(tick);
  };
  animId = requestAnimationFrame(tick);
}

function renderLegend() {
  const el = document.getElementById("graphLegend");
  if (!el || !state.data) return;
  const items = [
    { label: "中州派紫微斗数", color: "#8B5CF6" },
    { label: "跨体系桥梁", color: "#F59E0B" },
    { label: "渊海·滴天髓·穷通", color: "#06B6D4" },
    { label: "十神正格", color: "#EF4444" },
    { label: "命格变格", color: "#EC4899" },
    { label: "八字神煞", color: "#10B981" },
    { label: "五行干支/岁运", color: "#2563EB" },
    { label: "人事与赋诀", color: "#F97316" },
  ];
  el.innerHTML = items
    .map(
      (i) =>
        `<span class="legend-item"><span class="legend-dot" style="background:${i.color}"></span>${i.label}</span>`
    )
    .join("");
}

function openGraphDrawer(noteId: string) {
  const node = graphNodeMap.get(noteId);
  const drawer = document.getElementById("graphDrawer");
  if (!node || !drawer) return;
  state.selectedNoteId = noteId;
  drawer.classList.remove("hidden");

  const catEl = document.getElementById("drawerCat")!;
  catEl.textContent = node.categoryLabel;
  catEl.style.background = node.color;
  document.getElementById("drawerTitle")!.textContent = node.title;
  document.getElementById("drawerMeta")!.textContent = [
    node.book,
    node.volume,
    node.pages,
  ]
    .filter(Boolean)
    .join(" · ");
  document.getElementById("drawerSummary")!.textContent =
    node.summary || "点击下方按钮查看完整词条内容与典籍溯源。";

  const neighbors = Array.from(new Set([...node.outLinks, ...node.inLinks]));
  const pillsEl = document.getElementById("drawerNeighborPills")!;
  pillsEl.innerHTML = neighbors
    .slice(0, 18)
    .map((id) => `<button class="link-pill" data-jump="${escapeHtml(id)}">${escapeHtml(id)}</button>`)
    .join("");
  pillsEl.querySelectorAll<HTMLButtonElement>("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.jump!;
      openGraphDrawer(target);
    });
  });

  syncMcpButtonsVisibility();
}

function bindCanvasInteractions() {
  const canvas = document.getElementById("graphCanvas") as HTMLCanvasElement;
  const hitTest = (clientX: number, clientY: number): GraphNode | null => {
    const rect = canvas.getBoundingClientRect();
    const { x, y } = screenToWorld(clientX - rect.left, clientY - rect.top);
    for (let i = graphNodes.length - 1; i >= 0; i--) {
      const n = graphNodes[i];
      if (!isNodeVisible(n)) continue;
      const dx = n.x - x;
      const dy = n.y - y;
      if (dx * dx + dy * dy <= (n.radius + 5) * (n.radius + 5)) return n;
    }
    return null;
  };

  let moved = false;
  canvas.addEventListener("mousedown", (e) => {
    moved = false;
    const hit = hitTest(e.clientX, e.clientY);
    if (hit) {
      draggedNode = hit;
    } else {
      isPanning = true;
      panStartX = e.clientX - camX;
      panStartY = e.clientY - camY;
    }
  });

  window.addEventListener("mousemove", (e) => {
    if (draggedNode) {
      moved = true;
      const rect = canvas.getBoundingClientRect();
      const pos = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      draggedNode.x = pos.x;
      draggedNode.y = pos.y;
      draggedNode.vx = 0;
      draggedNode.vy = 0;
      return;
    }
    if (isPanning) {
      moved = true;
      camX = e.clientX - panStartX;
      camY = e.clientY - panStartY;
      return;
    }
    const hit = hitTest(e.clientX, e.clientY);
    hoveredNode = hit;
    canvas.style.cursor = hit ? "pointer" : "grab";
  });

  window.addEventListener("mouseup", (e) => {
    if (draggedNode && !moved) {
      openGraphDrawer(draggedNode.id);
    }
    draggedNode = null;
    isPanning = false;
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      camScale = Math.max(0.35, Math.min(2.6, camScale * factor));
    },
    { passive: false }
  );

  window.addEventListener("resize", resizeCanvas);
}

// ---- Wiki Panel ----
function populateWikiCategories() {
  const select = document.getElementById("wikiCategoryFilter") as HTMLSelectElement;
  if (!state.data || !select) return;
  const opts = [`<option value="all">全部分类（${state.data.notes.length} 篇）</option>`];
  for (const [cat, meta] of Object.entries(state.data.categories)) {
    const cnt = state.data.notes.filter((n) => n.category === cat).length;
    opts.push(`<option value="${escapeHtml(cat)}">${escapeHtml(meta.label)}（${cnt}）</option>`);
  }
  select.innerHTML = opts.join("");
}

function renderWikiList() {
  const listEl = document.getElementById("wikiList");
  if (!listEl || !state.data) return;
  const q = state.wikiSearch.trim().toLowerCase();
  const filtered = state.data.notes.filter((n) => {
    if (state.wikiCategory !== "all" && n.category !== state.wikiCategory) return false;
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.summary.toLowerCase().includes(q) ||
      n.aliases.some((a) => a.toLowerCase().includes(q)) ||
      n.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  listEl.innerHTML = filtered
    .map(
      (n) => `
    <div class="wiki-item ${n.id === state.selectedNoteId ? "active" : ""}" data-id="${escapeHtml(n.id)}">
      <div class="wiki-item-title">
        <span class="legend-dot" style="background:${n.color}"></span>
        <span>${escapeHtml(n.title)}</span>
      </div>
      <div class="wiki-item-sub">${escapeHtml(n.categoryLabel)} · ${n.inLinks.length + n.outLinks.length} 关联</div>
    </div>`
    )
    .join("");

  listEl.querySelectorAll<HTMLElement>(".wiki-item").forEach((item) => {
    item.addEventListener("click", () => openWikiNote(item.dataset.id!));
  });
}

async function openWikiNote(id: string) {
  state.selectedNoteId = id;
  renderWikiList();
  const reader = document.getElementById("wikiReader");
  if (!reader) return;
  reader.innerHTML = `<div class="empty-state">加载词条《${escapeHtml(id)}》中…</div>`;

  const note = await fetchNote(id);
  if (!note) {
    reader.innerHTML = `<div class="empty-state">未找到词条：${escapeHtml(id)}</div>`;
    return;
  }

  const backlinks = note.inLinks
    .map((x) => `<button class="link-pill" data-open-note="${escapeHtml(x)}">${escapeHtml(x)}</button>`)
    .join("");

  reader.innerHTML = `
    <div class="reader-card">
      <div class="reader-header">
        <div>
          <span class="cat-badge" style="background:${note.color}">${escapeHtml(note.categoryLabel)}</span>
          <div class="reader-meta-row">
            <span>📖 ${escapeHtml(note.book || "命理 Wiki")}</span>
            ${note.volume ? `<span>· ${escapeHtml(note.volume)}</span>` : ""}
            ${note.pages ? `<span>· ${escapeHtml(note.pages)}</span>` : ""}
          </div>
        </div>
        <div class="drawer-actions">
          <button class="btn-subtle" id="readerLocateGraphBtn">在图谱定位</button>
          <button class="btn-accent mcp-only hidden" id="readerAskAiBtn">发给 AI 深度解读</button>
          <button class="btn-subtle mcp-only-ctx hidden" id="readerAttachCtxBtn">加入下句上下文</button>
        </div>
      </div>
      <div class="md-body">${renderMarkdown(note.body)}</div>
      ${
        backlinks
          ? `<div style="margin-top:20px;padding-top:12px;border-top:1px solid var(--bd-1)">
              <h4 style="margin:0 0 8px;font-size:12px;color:var(--fg-3)">反向链接（以下 ${note.inLinks.length} 篇引用了本词条）</h4>
              <div class="link-pills">${backlinks}</div>
            </div>`
          : ""
      }
    </div>
  `;

  reader.querySelectorAll<HTMLElement>(".wikilink").forEach((a) => {
    a.addEventListener("click", () => openWikiNote(a.dataset.noteId!));
  });
  reader.querySelectorAll<HTMLButtonElement>("[data-open-note]").forEach((btn) => {
    btn.addEventListener("click", () => openWikiNote(btn.dataset.openNote!));
  });
  document.getElementById("readerLocateGraphBtn")?.addEventListener("click", () => {
    switchTab("graph");
    openGraphDrawer(note.id);
  });
  document.getElementById("readerAskAiBtn")?.addEventListener("click", () => {
    askAi(`请结合传统命理双星系 Wiki，为我深度解读《${note.title}》的核心原理与实战应用，并对比相关格局。`);
  });
  document.getElementById("readerAttachCtxBtn")?.addEventListener("click", () => {
    attachContext(note.title, `【Wiki词条：${note.title}】(${note.book} ${note.pages})\n\n${note.body.slice(0, 3200)}`);
  });
  syncMcpButtonsVisibility();
}

// ---- TiaoHou Panel ----
function renderTiaoHouPanel() {
  if (!state.data) return;
  const stemGrid = document.getElementById("thStemGrid")!;
  const monthGrid = document.getElementById("thMonthGrid")!;

  stemGrid.innerHTML = STEMS.map(
    (s) => `<button class="chip ${s === state.thStem ? "active" : ""}" data-stem="${s}">${s}</button>`
  ).join("");
  monthGrid.innerHTML = MONTHS.map(
    (m) =>
      `<button class="chip ${m.branch === state.thMonth ? "active" : ""}" data-month="${m.branch}">${m.label}</button>`
  ).join("");

  stemGrid.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => {
    b.addEventListener("click", () => {
      state.thStem = b.dataset.stem!;
      renderTiaoHouPanel();
    });
  });
  monthGrid.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => {
    b.addEventListener("click", () => {
      state.thMonth = b.dataset.month!;
      renderTiaoHouPanel();
    });
  });

  const advice = state.data.tiaohou[state.thStem]?.[state.thMonth] ?? "暂无记录";
  const dts = state.data.ditiansuiStems[state.thStem];
  const monthObj = MONTHS.find((m) => m.branch === state.thMonth);

  const card = document.getElementById("thResultCard")!;
  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <h3 style="margin:0;font-size:17px;">【${state.thStem}日主 · 生于${monthObj?.label ?? state.thMonth}】</h3>
      <div class="drawer-actions">
        <button class="btn-accent mcp-only hidden" id="thAskAiBtn">让 AI 结合实战八字细讲</button>
        <button class="btn-subtle" id="thOpenTableBtn">查看完整 120 组总表</button>
      </div>
    </div>
    <div style="margin:12px 0;padding:12px 14px;border-radius:10px;background:var(--accent-soft);font-size:15px;font-weight:700;">
      《穷通宝鉴》调候首选用神：${escapeHtml(advice)}
    </div>
    ${
      dts
        ? `<div style="margin-top:10px;padding:10px 14px;border-radius:10px;background:var(--bg-3);">
             <div style="font-size:12px;color:var(--fg-3);font-weight:700;">《滴天髓》${state.thStem}干体象原诀</div>
             <div style="font-weight:700;margin:4px 0;">${escapeHtml(dts.poem)}</div>
             <div style="font-size:13px;color:var(--fg-2);">${escapeHtml(dts.note)}</div>
           </div>`
        : ""
    }
  `;

  document.getElementById("thAskAiBtn")?.addEventListener("click", () => {
    askAi(
      `请综合《穷通宝鉴》《滴天髓》和《三命通会》，详细分析【${state.thStem}日主生于${state.thMonth}月】的调候喜忌、成格条件与行运要点（调候提要：${advice}）。`
    );
  });
  document.getElementById("thOpenTableBtn")?.addEventListener("click", () => {
    switchTab("wiki");
    openWikiNote("穷通宝鉴十干十二月调候总表");
  });
  syncMcpButtonsVisibility();
}

// ---- Zi Wei Panel ----
function renderZiWeiPanel() {
  if (!state.data) return;
  const stemGrid = document.getElementById("zwStemGrid")!;
  stemGrid.innerHTML = state.data.zhongzhouSihua
    .map(
      (s) =>
        `<button class="chip ${s.stem === state.zwStem ? "active" : ""} ${s.unique ? "unique-flag" : ""}" data-stem="${s.stem}">${s.stem}${s.unique ? "★" : ""}</button>`
    )
    .join("");
  stemGrid.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) => {
    b.addEventListener("click", () => {
      state.zwStem = b.dataset.stem!;
      renderZiWeiPanel();
    });
  });

  const entry = state.data.zhongzhouSihua.find((x) => x.stem === state.zwStem)!;
  const card = document.getElementById("zwSihuaCard")!;
  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <div>
        <strong style="font-size:16px;">${entry.stem}干中州派四化</strong>
        <span style="margin-left:8px;color:var(--fg-3);font-size:13px;">口诀：${entry.verse}</span>
      </div>
      <div class="drawer-actions">
        <button class="btn-accent mcp-only hidden" id="zwAskAiBtn">让 AI 详析${entry.stem}干四化飞动</button>
        <button class="btn-subtle" id="zwOpenSecretsBtn">查看中州三大秘法</button>
      </div>
    </div>
    <div class="sihua-grid">
      <div class="sihua-box lu"><div class="tag">化禄（财禄顺遂）</div><div class="star">${entry.lu}</div></div>
      <div class="sihua-box quan"><div class="tag">化权（权柄主动）</div><div class="star">${entry.quan}</div></div>
      <div class="sihua-box ke"><div class="tag">化科（声誉化解）</div><div class="star">${entry.ke}</div></div>
      <div class="sihua-box ji"><div class="tag">化忌（阻滞执着）</div><div class="star">${entry.ji}</div></div>
    </div>
    ${entry.unique ? `<div class="unique-banner">★ ${escapeHtml(entry.note)}</div>` : ""}
  `;

  document.getElementById("zwAskAiBtn")?.addEventListener("click", () => {
    askAi(
      `请按王亭之《中州派紫微斗数初级讲义》，详细讲解【${entry.stem}干四化：${entry.verse}（${entry.lu}化禄、${entry.quan}化权、${entry.ke}化科、${entry.ji}化忌）】在十二宫和大限流年飞动中的核心应用。`
    );
  });
  document.getElementById("zwOpenSecretsBtn")?.addEventListener("click", () => {
    switchTab("wiki");
    openWikiNote("中州派星盘推断三大秘法");
  });

  const stars = state.data.ziweiStars.filter(
    (s) => state.zwStarGroup === "all" || s.group === state.zwStarGroup
  );
  const starGrid = document.getElementById("zwStarGrid")!;
  starGrid.innerHTML = stars
    .map(
      (s) => `
    <div class="star-card">
      <div class="star-card-head">
        <strong>${escapeHtml(s.name)}</strong>
        <span class="cat-badge" style="background:${s.group === "紫微系" ? "#7c3aed" : "#2563eb"}">${escapeHtml(s.group)} · ${escapeHtml(s.element)}</span>
      </div>
      <div><strong>化气：</strong>${escapeHtml(s.nature)}</div>
      <div><strong>庙/陷：</strong>庙(${escapeHtml(s.miao)}) / 陷(${escapeHtml(s.xian)})</div>
      <div><strong>最喜：</strong>${escapeHtml(s.like)}</div>
      <div><strong>最忌：</strong>${escapeHtml(s.avoid)}</div>
    </div>`
    )
    .join("");

  syncMcpButtonsVisibility();
}

function syncMcpButtonsVisibility() {
  document.querySelectorAll(".mcp-only").forEach((el) => {
    el.classList.toggle("hidden", !(state.inMcpHost && state.canMessage));
  });
  document.querySelectorAll(".mcp-only-ctx").forEach((el) => {
    el.classList.toggle("hidden", !(state.inMcpHost && state.canUpdateContext));
  });
}

// ---- React to LLM Tool Calls ----
function applyToolPayload(sc: Record<string, unknown> | undefined) {
  if (!sc) return;
  const view = sc.view as string | undefined;
  if (view === "tiaohou") {
    if (typeof sc.stem === "string") state.thStem = sc.stem;
    if (typeof sc.month === "string") state.thMonth = sc.month;
    renderTiaoHouPanel();
    switchTab("tiaohou");
  } else if (view === "ziwei") {
    if (typeof sc.stem === "string") state.zwStem = sc.stem;
    renderZiWeiPanel();
    switchTab("ziwei");
  } else if (view === "note" && typeof sc.noteId === "string") {
    switchTab("wiki");
    openWikiNote(sc.noteId);
  } else if (view === "search" && typeof sc.query === "string") {
    state.wikiSearch = sc.query;
    const input = document.getElementById("wikiSearch") as HTMLInputElement | null;
    if (input) input.value = sc.query;
    renderWikiList();
    switchTab("wiki");
    if (typeof sc.topNoteId === "string") openWikiNote(sc.topNoteId);
  } else if (view === "graph") {
    switchTab("graph");
    if (typeof sc.noteId === "string") openGraphDrawer(sc.noteId);
  }
}

// ---- Boot ----
function bindStaticUiEvents() {
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab as "graph" | "wiki" | "tiaohou" | "ziwei");
    });
  });

  document.querySelectorAll<HTMLButtonElement>("#galaxyFilters .pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.galaxyFilter = btn.dataset.galaxy as "all" | "bazi" | "ziwei" | "bridge";
      document
        .querySelectorAll("#galaxyFilters .pill")
        .forEach((p) => p.classList.toggle("active", p === btn));
    });
  });

  document.getElementById("graphSearch")?.addEventListener("input", (e) => {
    state.graphSearch = (e.target as HTMLInputElement).value;
  });

  document.getElementById("resetGraphBtn")?.addEventListener("click", () => {
    camX = 0;
    camY = 0;
    camScale = 0.92;
  });

  document.getElementById("closeDrawerBtn")?.addEventListener("click", () => {
    document.getElementById("graphDrawer")?.classList.add("hidden");
  });

  document.getElementById("drawerOpenFullBtn")?.addEventListener("click", () => {
    if (state.selectedNoteId) {
      switchTab("wiki");
      openWikiNote(state.selectedNoteId);
    }
  });

  document.getElementById("drawerAskAiBtn")?.addEventListener("click", () => {
    if (state.selectedNoteId) {
      askAi(`请基于传统命理双星系 Wiki，为我深入讲解《${state.selectedNoteId}》并串联其关键关联概念。`);
    }
  });

  document.getElementById("drawerAttachCtxBtn")?.addEventListener("click", async () => {
    if (!state.selectedNoteId) return;
    const note = await fetchNote(state.selectedNoteId);
    if (note) {
      attachContext(note.title, `【Wiki词条：${note.title}】\n\n${note.body.slice(0, 3200)}`);
    }
  });

  document.getElementById("wikiSearch")?.addEventListener("input", (e) => {
    state.wikiSearch = (e.target as HTMLInputElement).value;
    renderWikiList();
  });

  document.getElementById("wikiCategoryFilter")?.addEventListener("change", (e) => {
    state.wikiCategory = (e.target as HTMLSelectElement).value;
    renderWikiList();
  });

  document.querySelectorAll<HTMLButtonElement>("#zwStarGroupFilter .pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.zwStarGroup = btn.dataset.group!;
      document
        .querySelectorAll("#zwStarGroupFilter .pill")
        .forEach((p) => p.classList.toggle("active", p === btn));
      renderZiWeiPanel();
    });
  });
}

async function boot() {
  bindStaticUiEvents();
  bindCanvasInteractions();

  // Register MCP handlers BEFORE connect() so no tool notification is missed
  let pendingToolPayload: Record<string, unknown> | undefined;
  mcpApp.ontoolresult = (result) => {
    const sc = result.structuredContent as Record<string, unknown> | undefined;
    if (state.data) {
      applyToolPayload(sc);
    } else {
      pendingToolPayload = sc;
    }
  };
  mcpApp.onhostcontextchanged = (ctx) => {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };

  // Detect MCP Host vs Standalone Browser
  const badge = document.getElementById("modeBadge")!;
  if (window.parent !== window) {
    try {
      await Promise.race([
        mcpApp.connect(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1800)),
      ]);
      state.inMcpHost = true;
      const ctx = mcpApp.getHostContext();
      if (ctx?.theme) applyDocumentTheme(ctx.theme);
      if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
      const caps = mcpApp.getHostCapabilities() as Record<string, unknown> | undefined;
      state.canMessage = Boolean(caps?.message);
      state.canUpdateContext = Boolean(caps?.updateModelContext);
      badge.textContent = "MCP App 已联动";
    } catch {
      state.inMcpHost = false;
      badge.textContent = "独立网页模式";
    }
  } else {
    state.inMcpHost = false;
    badge.textContent = "独立网页模式";
    if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
      document.documentElement.setAttribute("data-theme", "dark");
    }
  }

  state.data = await fetchBootstrap();
  document.getElementById("subtitle")!.textContent =
    `${state.data.stats.noteCount} 篇词条 · ${state.data.stats.edgeCount} 条双链 · 120 组调候 · 中州派四化`;

  resizeCanvas();
  initGraphSimulation();
  populateWikiCategories();
  renderWikiList();
  renderTiaoHouPanel();
  renderZiWeiPanel();
  syncMcpButtonsVisibility();

  if (pendingToolPayload) {
    applyToolPayload(pendingToolPayload);
  }
}

boot().catch((err) => {
  console.error("Failed to boot Mingli Wiki App:", err);
  const badge = document.getElementById("modeBadge");
  if (badge) badge.textContent = "加载失败";
});
