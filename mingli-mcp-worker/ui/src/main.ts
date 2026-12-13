import "./styles.css";
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import type {
  BirthInput,
  CalendarType,
  DailyTransit,
  Gender,
  SchoolMode,
  ZiweiBoardType,
} from "../../src/engine/astrology";
import type {
  FullReadingResult,
  TopicKey,
} from "../../src/engine/advisor";
import type {
  LlmConfigInput,
  LlmProvider,
} from "../../src/engine/llm";
import type { RetrievedWikiDoc } from "../../src/engine/wiki-navigator";
import {
  CITIES,
  LOCATION_GROUPS,
  POPULAR_CITY_NAMES,
  findLocation,
  formatCityDisplay,
  formatLocationOffsetHint,
  formatLongitudeLabel,
  type CityInfo,
} from "../../src/engine/locations";

interface MetaPayload {
  version: string;
  cities: string[];
  hasServerInviteMode: boolean;
  stats: { noteCount: number; edgeCount: number; tiaohouCount: number };
}

interface StoredLlmSettings {
  mode: "invite" | "byok";
  inviteCode: string;
  provider: LlmProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
}

interface WikiNavTrace {
  mode: "llm-wiki" | "fallback-graph";
  reason: string;
  docs: RetrievedWikiDoc[];
}

interface ChatItem {
  role: "user" | "assistant";
  content: string;
  meta?: string;
  isError?: boolean;
  wikiNav?: WikiNavTrace;
}

const STORAGE_PROFILE_KEY = "mingli_advisor_v2_profile";
const STORAGE_LLM_KEY = "mingli_advisor_v2_llm";

const SHICHEN_LABELS = [
  "早子时", "丑时", "丑时", "寅时", "寅时", "卯时",
  "卯时", "辰时", "辰时", "巳时", "巳时", "午时",
  "午时", "未时", "未时", "申时", "申时", "酉时",
  "酉时", "戌时", "戌时", "亥时", "亥时", "晚子时",
];

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  gemini: "gemini-3.5-flash-lite",
  openai: "deepseek-chat",
  anthropic: "claude-3-7-sonnet-latest",
};

const state = {
  inMcpHost: false,
  canMessage: false,
  canUpdateContext: false,
  hasServerInviteMode: false,

  // Form draft state
  formCalendar: "solar" as CalendarType,
  formGender: "male" as Gender,
  formSchool: "combined" as SchoolMode,
  formCity: CITIES[0] as CityInfo,
  formCustomGeo: false,
  pickerActiveProvince: "直辖市" as string,
  formInitialized: false,

  // Active reading state
  birth: null as BirthInput | null,
  school: "combined" as SchoolMode,
  reading: null as FullReadingResult | null,
  activeView: "fortune" as "fortune" | "topics" | "profile",
  selectedDayIndex: 0,
  selectedTopic: "year" as Exclude<TopicKey, "custom">,
  topicsMode: "kit" as "kit" | "ai",

  // AI Consultation state
  llmSettings: {
    mode: "invite",
    inviteCode: "",
    provider: "gemini",
    apiKey: "",
    baseUrl: "https://api.deepseek.com/v1",
    model: "gemini-3.5-flash-lite",
  } as StoredLlmSettings,
  chatHistory: [] as ChatItem[],
  activeTurnIndex: 0,
  chatViewMode: "single" as "single" | "all",
  isAsking: false,
  pendingQuestionAfterAuth: "" as string,
};

const mcpApp = new App({ name: "mingli-destiny-advisor", version: "2.0.0" }, {});

// ---- Safe LocalStorage Helpers ----
function loadLocalJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function saveLocalJson(key: string, val: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore in restricted sandboxed contexts
  }
}

function removeLocalKey(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

// ---- HTML & Markdown Helpers ----
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineMd(line: string): string {
  let out = escapeHtml(line);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return out;
}

function renderMarkdown(md: string): string {
  const lines = md.split("\n");
  const html: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line === "---") {
      closeList();
      html.push("<hr/>");
      continue;
    }
    if (line.startsWith("#### ")) {
      closeList();
      html.push(`<h5>${renderInlineMd(line.slice(5))}</h5>`);
    } else if (line.startsWith("### ")) {
      closeList();
      html.push(`<h4>${renderInlineMd(line.slice(4))}</h4>`);
    } else if (line.startsWith("## ") || line.startsWith("# ")) {
      closeList();
      const txt = line.replace(/^#+\s+/, "");
      html.push(`<h4>${renderInlineMd(txt)}</h4>`);
    } else if (/^[-*•]\s+/.test(line)) {
      if (listType !== "ul") {
        closeList();
        html.push("<ul>");
        listType = "ul";
      }
      html.push(`<li>${renderInlineMd(line.replace(/^[-*•]\s+/, ""))}</li>`);
    } else if (/^\d+[.)、]\s*/.test(line)) {
      if (listType !== "ol") {
        closeList();
        html.push("<ol>");
        listType = "ol";
      }
      html.push(`<li>${renderInlineMd(line.replace(/^\d+[.)、]\s*/, ""))}</li>`);
    } else {
      closeList();
      html.push(`<p>${renderInlineMd(line)}</p>`);
    }
  }
  closeList();
  return html.join("\n");
}

function hasConfiguredLlm(): boolean {
  if (state.llmSettings.apiKey.trim().length > 5) {
    return true;
  }
  if (state.hasServerInviteMode && state.llmSettings.inviteCode.trim().length > 0) {
    return true;
  }
  return false;
}

function buildLlmPayload(): LlmConfigInput {
  if (state.llmSettings.mode === "byok" && state.llmSettings.apiKey.trim().length > 5) {
    return {
      provider: state.llmSettings.provider,
      apiKey: state.llmSettings.apiKey.trim(),
      baseUrl:
        state.llmSettings.provider === "openai"
          ? state.llmSettings.baseUrl.trim()
          : undefined,
      model: state.llmSettings.model.trim() || DEFAULT_MODELS[state.llmSettings.provider],
    };
  }
  if (state.llmSettings.inviteCode.trim()) {
    return { inviteCode: state.llmSettings.inviteCode.trim() };
  }
  if (state.llmSettings.apiKey.trim().length > 5) {
    return {
      provider: state.llmSettings.provider,
      apiKey: state.llmSettings.apiKey.trim(),
      baseUrl:
        state.llmSettings.provider === "openai"
          ? state.llmSettings.baseUrl.trim()
          : undefined,
      model: state.llmSettings.model.trim() || DEFAULT_MODELS[state.llmSettings.provider],
    };
  }
  return {};
}

// ---- API / MCP Data Transport ----
async function apiFetchMeta(): Promise<MetaPayload | null> {
  try {
    if (state.inMcpHost) {
      const res = await mcpApp.callServerTool({
        name: "app_get_meta",
        arguments: {},
      });
      if (res.structuredContent) {
        return res.structuredContent as unknown as MetaPayload;
      }
    }
    const resp = await fetch("/api/meta");
    if (!resp.ok) return null;
    return (await resp.json()) as MetaPayload;
  } catch {
    return null;
  }
}

async function apiComputeReading(
  birth: BirthInput,
  school: SchoolMode
): Promise<FullReadingResult> {
  if (state.inMcpHost) {
    const res = await mcpApp.callServerTool({
      name: "app_compute_reading",
      arguments: {
        birth: birth as unknown as Record<string, unknown>,
        school,
      },
    });
    const sc = res.structuredContent as { ok?: boolean; reading?: FullReadingResult; error?: string } | undefined;
    if (sc?.reading) return sc.reading;
    throw new Error(sc?.error ?? "排盘计算失败");
  }

  const resp = await fetch("/api/reading", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ birth, school }),
  });
  const data = (await resp.json()) as {
    ok: boolean;
    reading?: FullReadingResult;
    error?: string;
  };
  if (!resp.ok || !data.ok || !data.reading) {
    throw new Error(data.error ?? `请求失败 (${resp.status})`);
  }
  return data.reading;
}

async function apiAskQuestion(
  birth: BirthInput,
  school: SchoolMode,
  question: string,
  history: { role: "user" | "assistant"; content: string }[],
  llm: LlmConfigInput
): Promise<{
  answer: string;
  modelUsed: string;
  isBoundaryNotice?: boolean;
  wikiNav?: WikiNavTrace;
}> {
  if (state.inMcpHost) {
    const res = await mcpApp.callServerTool({
      name: "app_ask_llm",
      arguments: {
        birth: birth as unknown as Record<string, unknown>,
        school,
        question,
        history,
        llm: llm as unknown as Record<string, unknown>,
      },
    });
    const sc = res.structuredContent as
      | {
          ok?: boolean;
          answer?: string;
          modelUsed?: string;
          isBoundaryNotice?: boolean;
          wikiNav?: WikiNavTrace;
          error?: string;
        }
      | undefined;
    if (sc?.answer) {
      return {
        answer: sc.answer,
        modelUsed: sc.modelUsed ?? "AI",
        isBoundaryNotice: sc.isBoundaryNotice,
        wikiNav: sc.wikiNav,
      };
    }
    throw new Error(sc?.error ?? "AI 深度问答调用失败");
  }

  const resp = await fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ birth, school, question, history, llm }),
  });
  const data = (await resp.json()) as {
    ok: boolean;
    answer?: string;
    modelUsed?: string;
    isBoundaryNotice?: boolean;
    wikiNav?: WikiNavTrace;
    error?: string;
  };
  if (!resp.ok || !data.ok || !data.answer) {
    throw new Error(data.error ?? `AI 请求失败 (${resp.status})`);
  }
  return {
    answer: data.answer,
    modelUsed: data.modelUsed ?? "AI",
    isBoundaryNotice: data.isBoundaryNotice,
    wikiNav: data.wikiNav,
  };
}

// ---- Universal Modal / Bottom-Sheet City & Longitude Picker ----
function getCustomGeoDisplayLabel(): string {
  const nameVal = (document.getElementById("customCityNameInput") as HTMLInputElement | null)?.value.trim();
  const rawLng = (document.getElementById("customLngInput") as HTMLInputElement | null)?.value.trim();
  const lngNum = rawLng ? Number(rawLng) : NaN;
  if (nameVal && Number.isFinite(lngNum) && lngNum >= -180 && lngNum <= 180) {
    return `${nameVal}（${formatLongitudeLabel(lngNum)}）`;
  }
  if (Number.isFinite(lngNum) && lngNum >= -180 && lngNum <= 180) {
    return `自定义（${formatLongitudeLabel(lngNum)}）`;
  }
  return nameVal || "自定义经度坐标";
}

function updateCustomGeoPreview() {
  const previewEl = document.getElementById("customGeoPreviewHint");
  if (!previewEl) return;
  const rawLng = (document.getElementById("customLngInput") as HTMLInputElement | null)?.value.trim();
  const lngVal = rawLng ? Number(rawLng) : NaN;
  const tzVal = Number((document.getElementById("customTzSelect") as HTMLSelectElement | null)?.value ?? "8");
  if (Number.isFinite(lngVal) && lngVal >= -180 && lngVal <= 180) {
    previewEl.textContent = `实时校时预览：${formatLocationOffsetHint(lngVal, tzVal, tzVal === 8 ? "mainland" : "overseas")}`;
  } else {
    previewEl.textContent = "实时校时预览：请输入有效经度（-180° 至 180°，东经正 / 西经负）";
  }
}

function updateCityCalibrationHint() {
  const hintEl = document.getElementById("cityCalibrationHint");
  const labelEl = document.getElementById("cityTriggerLabel");
  const tagEl = document.getElementById("cityModalCurrentTag");

  if (state.formCustomGeo) {
    const display = getCustomGeoDisplayLabel();
    if (labelEl) labelEl.textContent = display;
    if (tagEl) tagEl.textContent = display;
    if (hintEl) {
      const rawLng = (document.getElementById("customLngInput") as HTMLInputElement | null)?.value.trim();
      const lngVal = rawLng ? Number(rawLng) : NaN;
      const tzVal = Number((document.getElementById("customTzSelect") as HTMLSelectElement | null)?.value ?? "8");
      if (Number.isFinite(lngVal) && lngVal >= -180 && lngVal <= 180) {
        hintEl.textContent = formatLocationOffsetHint(lngVal, tzVal, tzVal === 8 ? "mainland" : "overseas");
      } else {
        hintEl.textContent = "请点击填写有效经度（-180° 至 180°）";
      }
    }
    updateCustomGeoPreview();
    return;
  }

  const c = state.formCity;
  const display = formatCityDisplay(c);
  if (labelEl) labelEl.textContent = display;
  if (tagEl) tagEl.textContent = c.name;
  if (hintEl) {
    hintEl.textContent = formatLocationOffsetHint(c.lng, c.tzOffset, c.region);
  }
  document.querySelectorAll<HTMLButtonElement>("#cityPopularBar .city-pop-chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.city === c.name);
  });
}

function switchCityModalPane(pane: "select" | "custom") {
  const selectPane = document.getElementById("cityModalSelectPane");
  const customPane = document.getElementById("cityModalCustomPane");
  const toggleBtn = document.getElementById("toggleCustomGeoBtn");
  const errEl = document.getElementById("customGeoError");
  errEl?.classList.add("hidden");

  if (pane === "custom") {
    selectPane?.classList.add("hidden");
    customPane?.classList.remove("hidden");
    if (toggleBtn) toggleBtn.textContent = "返回城市列表";
    updateCustomGeoPreview();
  } else {
    customPane?.classList.add("hidden");
    selectPane?.classList.remove("hidden");
    if (toggleBtn) toggleBtn.textContent = "找不到？手动填经度";
  }
}

function setCustomGeoMode(enabled: boolean) {
  state.formCustomGeo = enabled;
  updateCityCalibrationHint();
}

function selectFormCity(city: CityInfo, closeAfter = true) {
  state.formCity = city;
  state.pickerActiveProvince = city.province;
  state.formCustomGeo = false;
  updateCityCalibrationHint();
  if (closeAfter) closeCityPicker();
}

function renderCityBrowseView() {
  const provListEl = document.getElementById("cityProvinceList");
  const gridListEl = document.getElementById("cityGridList");
  if (!provListEl || !gridListEl) return;

  provListEl.innerHTML = LOCATION_GROUPS.map((g) => {
    const active = g.province === state.pickerActiveProvince;
    return `<button type="button" class="city-prov-btn ${active ? "active" : ""}" data-prov="${escapeHtml(g.province)}">
      <span>${escapeHtml(g.province)}</span>
      <span class="city-prov-count">${g.cities.length}</span>
    </button>`;
  }).join("");

  const activeGroup =
    LOCATION_GROUPS.find((g) => g.province === state.pickerActiveProvince) ?? LOCATION_GROUPS[1];
  gridListEl.innerHTML = activeGroup.cities
    .map((c) => {
      const isCur = !state.formCustomGeo && state.formCity.name === c.name;
      return `<button type="button" class="city-item-btn ${isCur ? "active" : ""}" data-city="${escapeHtml(c.name)}">
        <span class="city-item-name">${escapeHtml(c.name)}</span>
        <span class="city-item-lng">${formatLongitudeLabel(c.lng)}</span>
      </button>`;
    })
    .join("");

  provListEl.querySelectorAll<HTMLButtonElement>(".city-prov-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pickerActiveProvince = btn.dataset.prov ?? "直辖市";
      renderCityBrowseView();
      gridListEl.scrollTop = 0;
    });
  });

  gridListEl.querySelectorAll<HTMLButtonElement>(".city-item-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectFormCity(findLocation(btn.dataset.city), true);
    });
  });
}

function renderCitySearchResults(query: string) {
  const browseEl = document.getElementById("cityBrowseView");
  const searchEl = document.getElementById("citySearchView");
  const clearBtn = document.getElementById("citySearchClearBtn");
  if (!browseEl || !searchEl) return;

  clearBtn?.classList.toggle("hidden", query.trim().length === 0);

  const q = query.trim().toLowerCase().replace(/市$/, "");
  if (!q) {
    browseEl.classList.remove("hidden");
    searchEl.classList.add("hidden");
    renderCityBrowseView();
    return;
  }

  browseEl.classList.add("hidden");
  searchEl.classList.remove("hidden");

  const hits = CITIES.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.province.toLowerCase().includes(q) ||
      formatCityDisplay(c).toLowerCase().includes(q)
  ).slice(0, 40);

  if (hits.length === 0) {
    searchEl.innerHTML = `<div class="city-search-empty">
      <div>未找到“${escapeHtml(query.trim())}”，可搜索所在<strong>地级市</strong>，或直接手动填写经度。</div>
      <button type="button" class="btn-subtle btn-sm js-empty-to-custom">手动填写经度坐标</button>
    </div>`;
    searchEl.querySelector(".js-empty-to-custom")?.addEventListener("click", () => {
      switchCityModalPane("custom");
      (document.getElementById("customCityNameInput") as HTMLInputElement | null)?.focus();
    });
    return;
  }

  searchEl.innerHTML = hits
    .map(
      (c) => `<button type="button" class="city-search-row" data-city="${escapeHtml(c.name)}">
        <span>${escapeHtml(formatCityDisplay(c))}</span>
        <span class="city-item-lng">${escapeHtml(formatLocationOffsetHint(c.lng, c.tzOffset, c.region))}</span>
      </button>`
    )
    .join("");

  searchEl.querySelectorAll<HTMLButtonElement>(".city-search-row").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectFormCity(findLocation(btn.dataset.city), true);
    });
  });
}

function openCityPicker() {
  const backdrop = document.getElementById("cityModalBackdrop");
  const searchInput = document.getElementById("citySearchInput") as HTMLInputElement | null;
  if (!backdrop) return;

  if (searchInput) searchInput.value = "";
  state.pickerActiveProvince = state.formCity.province || "直辖市";
  renderCitySearchResults("");
  switchCityModalPane(state.formCustomGeo ? "custom" : "select");
  updateCityCalibrationHint();

  backdrop.classList.add("is-open");
  backdrop.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";

  requestAnimationFrame(() => {
    const activeProv = document.querySelector<HTMLElement>("#cityProvinceList .city-prov-btn.active");
    activeProv?.scrollIntoView({ block: "nearest" });
    // Auto-focus search on desktop only so mobile soft keyboard never blocks the city list
    if (!state.formCustomGeo && window.innerWidth > 680) {
      searchInput?.focus();
    }
  });
}

function closeCityPicker() {
  const backdrop = document.getElementById("cityModalBackdrop");
  if (!backdrop || !backdrop.classList.contains("is-open")) return;
  backdrop.classList.remove("is-open");
  backdrop.setAttribute("aria-hidden", "true");
  const drawerOpen = document.getElementById("aiDrawerBackdrop")?.classList.contains("is-open");
  if (!drawerOpen) {
    document.body.style.overflow = "";
  }
}

function initCityPicker() {
  const popBar = document.getElementById("cityPopularBar");
  if (popBar) {
    popBar.innerHTML =
      `<span class="city-popular-label">热门</span>` +
      POPULAR_CITY_NAMES.map(
        (name) => `<button type="button" class="city-pop-chip" data-city="${escapeHtml(name)}">${escapeHtml(name)}</button>`
      ).join("");
    popBar.querySelectorAll<HTMLButtonElement>(".city-pop-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectFormCity(findLocation(btn.dataset.city), true);
      });
    });
  }

  selectFormCity(state.formCity, false);
  renderCityBrowseView();
}

// ---- Populate Form Selects ----
function populateFormSelects() {
  initCityPicker();

  const yearSel = document.getElementById("yearSelect") as HTMLSelectElement;
  const curY = new Date().getFullYear();
  const years: string[] = [];
  for (let y = curY; y >= 1940; y--) {
    years.push(`<option value="${y}" ${y === 1995 ? "selected" : ""}>${y} 年</option>`);
  }
  yearSel.innerHTML = years.join("");

  const monthSel = document.getElementById("monthSelect") as HTMLSelectElement;
  const months: string[] = [];
  for (let m = 1; m <= 12; m++) {
    months.push(`<option value="${m}" ${m === 8 ? "selected" : ""}>${m} 月</option>`);
  }
  monthSel.innerHTML = months.join("");

  updateDayOptions(12);

  const hourSel = document.getElementById("hourSelect") as HTMLSelectElement;
  const hours: string[] = [];
  for (let h = 0; h <= 23; h++) {
    const pad = String(h).padStart(2, "0");
    hours.push(
      `<option value="${h}" ${h === 9 ? "selected" : ""}>${pad} 时（${SHICHEN_LABELS[h]}）</option>`
    );
  }
  hourSel.innerHTML = hours.join("");

  const minSel = document.getElementById("minuteSelect") as HTMLSelectElement;
  const mins: string[] = [];
  for (let m = 0; m <= 59; m++) {
    const pad = String(m).padStart(2, "0");
    mins.push(`<option value="${m}" ${m === 30 ? "selected" : ""}>${pad} 分</option>`);
  }
  minSel.innerHTML = mins.join("");
  state.formInitialized = true;
}

function updateDayOptions(preferredDay?: number) {
  const yearSel = document.getElementById("yearSelect") as HTMLSelectElement;
  const monthSel = document.getElementById("monthSelect") as HTMLSelectElement;
  const daySel = document.getElementById("daySelect") as HTMLSelectElement;

  const y = Number(yearSel.value) || 1995;
  const m = Number(monthSel.value) || 8;
  const prevDay = preferredDay ?? (Number(daySel.value) || 12);

  const maxDay =
    state.formCalendar === "lunar" ? 30 : new Date(y, m, 0).getDate();

  const clamped = Math.min(prevDay, maxDay);
  const opts: string[] = [];
  for (let d = 1; d <= maxDay; d++) {
    opts.push(`<option value="${d}" ${d === clamped ? "selected" : ""}>${d} 日</option>`);
  }
  daySel.innerHTML = opts.join("");
}

function syncFormFromBirth(birth: BirthInput, school: SchoolMode) {
  state.formCalendar = birth.calendar;
  state.formGender = birth.gender;
  state.formSchool = school;

  document.querySelectorAll<HTMLButtonElement>("#calendarToggle .seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.cal === birth.calendar);
  });
  document.getElementById("leapMonthWrap")?.classList.toggle("hidden", birth.calendar !== "lunar");
  (document.getElementById("isLeapMonthCheck") as HTMLInputElement).checked = Boolean(
    birth.isLeapMonth
  );

  document.querySelectorAll<HTMLButtonElement>("#genderToggle .seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.gender === birth.gender);
  });

  if (typeof birth.longitude === "number" && Number.isFinite(birth.longitude)) {
    setCustomGeoMode(true);
    const nameIn = document.getElementById("customCityNameInput") as HTMLInputElement | null;
    const lngIn = document.getElementById("customLngInput") as HTMLInputElement | null;
    const tzSel = document.getElementById("customTzSelect") as HTMLSelectElement | null;
    if (nameIn) nameIn.value = birth.city ?? "";
    if (lngIn) lngIn.value = String(birth.longitude);
    if (tzSel && typeof birth.tzOffset === "number") tzSel.value = String(birth.tzOffset);
    updateCityCalibrationHint();
  } else {
    selectFormCity(findLocation(birth.city), true);
  }

  (document.getElementById("yearSelect") as HTMLSelectElement).value = String(birth.year);
  (document.getElementById("monthSelect") as HTMLSelectElement).value = String(birth.month);
  updateDayOptions(birth.day);

  const unknownCheck = document.getElementById("unknownTimeCheck") as HTMLInputElement;
  const isUnknown = birth.hour === null || birth.hour === undefined;
  unknownCheck.checked = isUnknown;
  toggleTimeSelectsVisibility(!isUnknown);
  if (!isUnknown) {
    (document.getElementById("hourSelect") as HTMLSelectElement).value = String(birth.hour);
    (document.getElementById("minuteSelect") as HTMLSelectElement).value = String(
      birth.minute ?? 0
    );
  }

  const schoolLabels: Record<SchoolMode, string> = {
    combined: "双轨合参（推荐）",
    bazi: "纯子平八字",
    ziwei: "纯中州派紫微斗数",
  };
  const schoolLabelEl = document.getElementById("selectedSchoolLabel");
  if (schoolLabelEl) schoolLabelEl.textContent = schoolLabels[school];

  document.querySelectorAll<HTMLButtonElement>("#formSchoolGroup .school-choice").forEach((b) => {
    b.classList.toggle("active", b.dataset.school === school);
  });
}

function toggleTimeSelectsVisibility(show: boolean) {
  const hw = document.getElementById("hourFieldWrap")!;
  const mw = document.getElementById("minuteFieldWrap")!;
  hw.style.opacity = show ? "1" : "0.4";
  mw.style.opacity = show ? "1" : "0.4";
  (document.getElementById("hourSelect") as HTMLSelectElement).disabled = !show;
  (document.getElementById("minuteSelect") as HTMLSelectElement).disabled = !show;
}

function readBirthFromForm(): { birth: BirthInput; school: SchoolMode } {
  const year = Number((document.getElementById("yearSelect") as HTMLSelectElement).value);
  const month = Number((document.getElementById("monthSelect") as HTMLSelectElement).value);
  const day = Number((document.getElementById("daySelect") as HTMLSelectElement).value);

  let city = state.formCity.name;
  let longitude: number | null = null;
  let tzOffset: number | null = null;

  if (state.formCustomGeo) {
    const customName = (document.getElementById("customCityNameInput") as HTMLInputElement).value.trim();
    const rawLng = Number((document.getElementById("customLngInput") as HTMLInputElement).value);
    const rawTz = Number((document.getElementById("customTzSelect") as HTMLSelectElement).value);
    if (Number.isFinite(rawLng) && rawLng >= -180 && rawLng <= 180) {
      longitude = rawLng;
      tzOffset = Number.isFinite(rawTz) ? rawTz : 8;
      city = customName || `自定义(${formatLongitudeLabel(rawLng)})`;
    }
  }

  const isLeapMonth =
    state.formCalendar === "lunar" &&
    (document.getElementById("isLeapMonthCheck") as HTMLInputElement).checked;
  const unknownTime = (document.getElementById("unknownTimeCheck") as HTMLInputElement).checked;

  const hour = unknownTime
    ? null
    : Number((document.getElementById("hourSelect") as HTMLSelectElement).value);
  const minute = unknownTime
    ? null
    : Number((document.getElementById("minuteSelect") as HTMLSelectElement).value);

  return {
    birth: {
      calendar: state.formCalendar,
      year,
      month,
      day,
      isLeapMonth,
      hour,
      minute,
      gender: state.formGender,
      city,
      longitude,
      tzOffset,
      boardType: state.birth?.boardType ?? "tian",
    },
    school: state.formSchool,
  };
}

// ---- Core Renderers ----
function getLevelClass(level: DailyTransit["level"]): string {
  if (level === "吉庆高光") return "level-high";
  if (level === "顺风推进") return "level-good";
  if (level === "谨慎避坑") return "level-caution";
  return "level-steady";
}

function getLevelColor(level: DailyTransit["level"]): string {
  if (level === "吉庆高光") return "var(--gold)";
  if (level === "顺风推进") return "var(--jade)";
  if (level === "谨慎避坑") return "var(--crimson)";
  return "var(--indigo)";
}

function renderProfileHeaderPill() {
  const btn = document.getElementById("profileSummaryBtn")!;
  const txt = document.getElementById("profileSummaryText")!;
  if (!state.birth) {
    btn.classList.add("hidden");
    return;
  }
  const b = state.birth;
  const calTag = b.calendar === "lunar" ? `农历${b.isLeapMonth ? "闰" : ""}` : "公历";
  const timeTag =
    b.hour !== null && b.hour !== undefined
      ? `${String(b.hour).padStart(2, "0")}:${String(b.minute ?? 0).padStart(2, "0")}`
      : "时辰未知";
  const genderTag = b.gender === "female" ? "女" : "男";
  const cityShort = (b.city ?? "").replace(/（.*）/, "");
  txt.textContent = `${calTag} ${b.year}-${b.month}-${b.day} ${timeTag} · ${genderTag} · ${cityShort}`;
  btn.classList.remove("hidden");
}

function renderLlmStatusUI() {
  const dot = document.getElementById("llmStatusDot")!;
  const txt = document.getElementById("llmStatusText")!;
  const hint = document.getElementById("chatAuthHint")!;
  const mcpBtn = document.getElementById("sendToMcpHostBtn")!;

  mcpBtn.classList.toggle("hidden", !(state.inMcpHost && state.canMessage));

  if (state.llmSettings.apiKey.trim().length > 5) {
    dot.classList.add("ready");
    txt.textContent = `自有模型已就绪 (${state.llmSettings.provider})`;
    hint.textContent = `当前使用 ${state.llmSettings.model || state.llmSettings.provider} 本地密钥直连推演`;
  } else if (state.hasServerInviteMode && state.llmSettings.inviteCode.trim().length > 0) {
    dot.classList.add("ready");
    txt.textContent = "亲友免Key专线已就绪";
    hint.textContent = "当前使用亲友免 Key 体验码调用云端模型";
  } else if (!state.hasServerInviteMode && state.llmSettings.inviteCode.trim().length > 0) {
    dot.classList.remove("ready");
    txt.textContent = "请配置 API Key";
    hint.textContent = "云端未开启亲友体验码：点击右侧按钮配置自有 API Key（支持 Gemini / DeepSeek）";
  } else if (state.inMcpHost && state.canMessage) {
    dot.classList.add("ready");
    txt.textContent = "MCP 宿主已联动";
    hint.textContent = "可一键发给当前 AI 宿主解答，也可配置自有 API Key";
  } else {
    dot.classList.remove("ready");
    txt.textContent = "配置亲友码 / API Key";
    hint.textContent = state.hasServerInviteMode
      ? "尚未配置：点击发起推演时将引导输入亲友码或自填 API Key"
      : "尚未配置模型密钥：点击发起推演时将引导填入自有 API Key（支持免费 Gemini）";
  }
}

function renderBanners(r: FullReadingResult) {
  const downEl = document.getElementById("downgradeBanner")!;
  if (r.downgradeNotice) {
    downEl.textContent = r.downgradeNotice;
    downEl.classList.remove("hidden");
  } else {
    downEl.classList.add("hidden");
  }

  const boundEl = document.getElementById("boundaryBanner")!;
  if (r.calibration.hasBirthTime && r.calibration.boundaryHint !== "none" && r.ziwei) {
    const posStr =
      r.calibration.boundaryHint === "head"
        ? "时头 15 分钟交界区"
        : "时尾 15 分钟交界区";
    const curBoard = state.birth?.boardType ?? "tian";
    boundEl.innerHTML = `
      <div>
        <strong>中州派交界时辰校盘提示：</strong>
        你的真太阳时（${escapeHtml(r.calibration.trueSolarYmdHm)}）处于【${escapeHtml(r.calibration.shichenBranch)}时·${posStr}】。若觉得默认天盘与你性格不符，可切换天地人三盘核对：
      </div>
      <div class="board-btns">
        <button type="button" class="mini-pill ${curBoard === "tian" ? "active" : ""}" data-board="tian">天盘（默认）</button>
        <button type="button" class="mini-pill ${curBoard === "di" ? "active" : ""}" data-board="di">地盘（身宫立命）</button>
        <button type="button" class="mini-pill ${curBoard === "ren" ? "active" : ""}" data-board="ren">人盘（福德立命）</button>
      </div>
    `;
    boundEl.querySelectorAll<HTMLButtonElement>("button[data-board]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.birth) return;
        const nextBoard = btn.dataset.board as ZiweiBoardType;
        state.birth = { ...state.birth, boardType: nextBoard };
        computeAndShowReading(state.birth, state.school);
      });
    });
    boundEl.classList.remove("hidden");
  } else {
    boundEl.classList.add("hidden");
  }
}

const ZIWEI_BRANCH_POS: Record<string, [number, number]> = {
  巳: [1, 1], 午: [2, 1], 未: [3, 1], 申: [4, 1],
  辰: [1, 2],                         酉: [4, 2],
  卯: [1, 3],                         戌: [4, 3],
  寅: [1, 4], 丑: [2, 4], 子: [3, 4], 亥: [4, 4],
};

function renderNatalSquareBoardHtml(r: FullReadingResult, includeHeader = true): string {
  const bz = r.bazi;
  const pillars = [
    { label: "年柱", p: bz.pillars.year },
    { label: "月柱", p: bz.pillars.month },
    { label: "日柱", p: bz.pillars.day },
    { label: "时柱", p: bz.pillars.time },
  ];

  if (!r.ziwei) {
    const headerHtml = includeHeader
      ? `
        <div class="natal-board-header">
          <h3>本命四柱排盘</h3>
          <span class="natal-board-meta">${escapeHtml(bz.patternName)} · ${escapeHtml(bz.strengthLevel)} · 真太阳时已校</span>
        </div>
      `
      : "";
    return `
      ${headerHtml}
      <table class="bazi-table">
        <thead>
          <tr>${pillars.map((c) => `<th>${escapeHtml(c.label)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          <tr>${pillars.map((c) => `<td>${c.p ? escapeHtml(c.p.tenGod) : "—"}</td>`).join("")}</tr>
          <tr>${pillars.map((c) => `<td class="gz-big">${c.p ? escapeHtml(c.p.gan + c.p.zhi) : "时辰未知"}</td>`).join("")}</tr>
          <tr>${pillars.map((c) => `<td>藏干：${c.p ? escapeHtml(c.p.hidden.join("·")) : "—"}<br/><span class="tiny muted">${c.p ? escapeHtml(c.p.nayin) : ""}</span></td>`).join("")}</tr>
        </tbody>
      </table>
      <div class="day-detail-box">
        <div><strong>扶抑喜用：</strong>${escapeHtml(bz.favorableElements.join("、"))} &nbsp;|&nbsp; <strong>空亡：</strong>${escapeHtml(bz.kongWang.join(""))}</div>
        <div class="tiny muted" style="margin-top:6px">大运序列：${bz.daYunList.map((d) => `${escapeHtml(d.ganZhi)}(${d.startAge}岁)`).join(" → ")}</div>
      </div>
    `;
  }

  const zw = r.ziwei;
  const boardLabel = zw.boardType === "di" ? "地盘" : zw.boardType === "ren" ? "人盘" : "天盘";
  const headerHtml = includeHeader
    ? `
      <div class="natal-board-header">
        <h3>本命紫微十二宫方盘</h3>
        <span class="natal-board-meta">中州派 · ${escapeHtml(zw.wuXingJuName)} · ${boardLabel}</span>
      </div>
    `
    : "";

  const palaceCellsHtml = zw.palaces
    .map((pal) => {
      const [col, row] = ZIWEI_BRANCH_POS[pal.branch] ?? [1, 1];
      const isMing = pal.palaceName === "命宫";
      const isEmpty = pal.majorStars.length === 0;
      const eff = isEmpty ? pal.borrowedMajorStars : pal.majorStars;
      const effAuxSha = isEmpty
        ? [
            ...pal.auxStars,
            ...pal.shaStars,
            ...pal.borrowedAuxStars.map((x) => `${x}借`),
            ...pal.borrowedShaStars.map((x) => `${x}借`),
          ]
        : [...pal.auxStars, ...pal.shaStars];
      const starLine = eff
        .map(
          (s) =>
            `<span>${escapeHtml(s.name)}<small class="muted">${escapeHtml(s.brightness)}${s.sihua ? "·" + escapeHtml(s.sihua) : ""}</small></span>`
        )
        .join(" ");
      return `
        <div class="zw-palace-cell ${isMing ? "is-ming" : ""}" data-branch="${escapeHtml(pal.branch)}" style="grid-column:${col};grid-row:${row}">
          <div>
            <div class="zw-branch-top">${escapeHtml(pal.stem + pal.branch)}</div>
            <span class="zw-palace-tag">${escapeHtml(pal.palaceName)}${pal.isBodyPalace ? "·身" : ""}</span>
          </div>
          <div class="zw-major-stars">${starLine || "空宫"}${isEmpty && eff.length ? ' <span class="tiny muted">[借]</span>' : ""}</div>
          <div class="zw-aux-stars">${escapeHtml(effAuxSha.slice(0, 6).join(" "))}</div>
          <div class="zw-cell-foot">
            <span>${pal.daXianRange[0]}-${pal.daXianRange[1]}岁</span>
            <span>${escapeHtml(pal.branch)}宫</span>
          </div>
        </div>
      `;
    })
    .join("");

  const centerHtml = `
    <div class="zw-center-court">
      <div>
        <h4 class="court-title">${escapeHtml(zw.wuXingJuName)}</h4>
        <div class="court-sub">${escapeHtml(bz.patternName)} · ${escapeHtml(bz.strengthLevel)}</div>
      </div>
      <div class="court-pillars">
        ${pillars
          .map(
            (c) => `
          <div class="court-pillar-col">
            <span class="court-pillar-label">${escapeHtml(c.label)}</span>
            <span class="court-pillar-gz">${c.p ? escapeHtml(c.p.gan + c.p.zhi) : "—"}</span>
          </div>
        `
          )
          .join("")}
      </div>
      <div class="court-kv">
        <strong>生年四化</strong>
        ${escapeHtml(zw.yearSihua.lu)}禄 · ${escapeHtml(zw.yearSihua.quan)}权 · ${escapeHtml(zw.yearSihua.ke)}科 · ${escapeHtml(zw.yearSihua.ji)}忌
      </div>
      <div class="court-kv">
        <strong>扶抑喜用</strong>
        ${escapeHtml(bz.favorableElements.join("、"))} · ${escapeHtml(r.calibration.city.replace(/（.*）/, ""))}
      </div>
      <span class="court-seal" aria-hidden="true">知机</span>
    </div>
  `;

  return `
    ${headerHtml}
    <div class="ziwei-square-board">
      ${palaceCellsHtml}
      ${centerHtml}
    </div>
  `;
}

function renderFortuneView(r: FullReadingResult) {
  const t = r.today;
  const almanacEl = document.getElementById("liveAlmanacText");
  if (almanacEl) {
    almanacEl.textContent = `${t.yearGanZhi}年 · ${t.monthGanZhi}月 · ${t.dayGanZhi}日 · ${t.dateYmd.replace(/-/g, ".")}`;
  }

  const todayEl = document.getElementById("todayCard")!;
  const sigs: string[] = [
    `流日：${t.dayGanZhi}（${t.baziTenGod}）`,
    t.baziIsFavorable ? "五行契合喜用" : "五行宜稳守蓄力",
  ];
  if (t.ziweiFlow) {
    sigs.push(
      `紫微流日入${t.ziweiFlow.liuRiOriginalPalace}宫`,
      `四化：${t.ziweiFlow.liuRiSihua.lu}禄 / ${t.ziweiFlow.liuRiSihua.ji}忌`
    );
  }
  t.baziInteractions.forEach((x) => sigs.push(x));

  todayEl.innerHTML = `
    <div class="slip-meta-row">
      <span>今日气机 · ${escapeHtml(t.yearGanZhi)}年 ${escapeHtml(t.monthGanZhi)}月</span>
      <span class="consensus-tag">${escapeHtml(t.consensusTag)}</span>
    </div>

    <h2 class="slip-day-hero">${escapeHtml(t.dayGanZhi)}日</h2>
    <div class="slip-date-sub">${escapeHtml(t.dateYmd)} ${escapeHtml(t.weekday)} · ${escapeHtml(t.lunarStr)} · ${escapeHtml(t.baziTenGod)}</div>

    <div class="slip-score-line">
      <span class="score-num" style="color:${getLevelColor(t.level)}">${t.score}</span>
      <span class="slip-score-slash">/</span>
      <span class="slip-level-text" style="color:${getLevelColor(t.level)}">${escapeHtml(t.level)}</span>
      <span class="source-pill source-classic">历法干支 · 依原典</span>
    </div>

    <p class="slip-advice">${escapeHtml(t.masterTip.includes(t.headline) ? t.masterTip : `${t.headline}。${t.masterTip}`)}</p>

    <div class="signal-tags">
      ${sigs.map((s) => `<span class="sig-tag">${escapeHtml(s)}</span>`).join("")}
    </div>

    <div class="do-dont-grid">
      <div class="do-box">
        <h4>宜</h4>
        <p class="yiji-line">${escapeHtml(t.dos.join(" · "))}</p>
      </div>
      <div class="dont-box">
        <h4>忌</h4>
        <p class="yiji-line">${escapeHtml(t.donts.join(" · "))}</p>
      </div>
    </div>
  `;

  // Right Column: Authentic 4x4 Ziwei / Bazi Natal Board
  const natalPane = document.getElementById("natalBoardPane");
  if (natalPane) {
    natalPane.innerHTML = renderNatalSquareBoardHtml(r, true);
  }

  // Weekly 7-Day Rhythm
  document.getElementById("weeklyAvgBadge")!.textContent = `7日均分 ${r.weekly.averageScore}`;
  document.getElementById("weeklySummaryText")!.textContent = r.weekly.summary;

  const rbGrid = document.getElementById("redBlackGrid")!;
  rbGrid.innerHTML = `
    <div class="rb-card red">
      <h4>红榜高光日 · 宜谈判签约与关键推进</h4>
      ${r.weekly.bestDays
        .map(
          (b) =>
            `<div class="rb-item"><strong>${escapeHtml(b.dateYmd)}（${escapeHtml(b.weekday)} · ${b.score}分）</strong>：${escapeHtml(b.reason)}</div>`
        )
        .join("")}
    </div>
    <div class="rb-card black">
      <h4>低调避坑日 · 宜复盘核对与慢做决定</h4>
      ${
        r.weekly.cautionDays.length > 0
          ? r.weekly.cautionDays
              .map(
                (c) =>
                  `<div class="rb-item"><strong>${escapeHtml(c.dateYmd)}（${escapeHtml(c.weekday)} · ${c.score}分）</strong>：${escapeHtml(c.reason)}</div>`
              )
              .join("")
          : `<div class="rb-item muted">未来 7 天整体气机平稳，无明显冲克高危日，按计划稳步推进即可。</div>`
      }
    </div>
  `;

  renderWeeklyBars(r);
  renderSelectedDayDetail(r);
}

function renderWeeklyBars(r: FullReadingResult) {
  const barsEl = document.getElementById("weeklyBars")!;
  barsEl.innerHTML = r.weekly.days
    .map((d, idx) => {
      const pct = Math.max(18, Math.min(100, d.score));
      const shortMd = d.dateYmd.slice(5);
      const isAct = idx === state.selectedDayIndex;
      return `
        <button type="button" class="ruler-row-btn ${isAct ? "active" : ""}" data-day-idx="${idx}">
          <span class="ruler-wk">${idx === 0 ? "今日" : escapeHtml(d.weekday)}</span>
          <span class="ruler-dt">${escapeHtml(shortMd)}</span>
          <span class="ruler-gz">${escapeHtml(d.dayGanZhi)}</span>
          <div class="ruler-track">
            <div class="ruler-fill" style="width:${pct}%"></div>
          </div>
          <span class="ruler-score" style="color:${isAct ? "var(--accent)" : getLevelColor(d.level)}">${d.score}</span>
        </button>
      `;
    })
    .join("");

  barsEl.querySelectorAll<HTMLButtonElement>(".ruler-row-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedDayIndex = Number(btn.dataset.dayIdx) || 0;
      renderWeeklyBars(r);
      renderSelectedDayDetail(r);
    });
  });
}

function renderSelectedDayDetail(r: FullReadingResult) {
  const d = r.weekly.days[state.selectedDayIndex] ?? r.today;
  const box = document.getElementById("selectedDayDetail")!;
  const zwNotes =
    d.ziweiFlow && d.ziweiFlow.activatedSignals.length > 0
      ? `；紫微流日入【${d.ziweiFlow.liuRiOriginalPalace}宫】（${d.ziweiFlow.activatedSignals.join("，")}）`
      : d.ziweiFlow
      ? `；紫微流日行至本命【${d.ziweiFlow.liuRiOriginalPalace}宫】`
      : "";
  const bzNotes = d.baziInteractions.length > 0 ? `；${d.baziInteractions.join("，")}` : "";

  box.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:6px">
      <strong>${escapeHtml(d.dateYmd)}（${escapeHtml(d.weekday)} · ${escapeHtml(d.lunarStr)}）· ${escapeHtml(d.dayGanZhi)}日 [${escapeHtml(d.baziTenGod)}]</strong>
      <span class="level-badge ${getLevelClass(d.level)}">${escapeHtml(d.level)} · ${d.score}分</span>
    </div>
    <p style="margin:4px 0 8px">${escapeHtml(d.headline)}${escapeHtml(bzNotes)}${escapeHtml(zwNotes)}。</p>
    <div>
      <span style="color:var(--jade);font-weight:600">宜：</span>${escapeHtml(d.dos.join("、"))}
      &nbsp;&nbsp;|&nbsp;&nbsp;
      <span style="color:var(--crimson);font-weight:600">忌：</span>${escapeHtml(d.donts.join("、"))}
    </div>
  `;
}

function renderTopicsView(r: FullReadingResult) {
  document.querySelectorAll<HTMLButtonElement>("#topicSelector .topic-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.topic === state.selectedTopic);
  });

  const item = r.topics[state.selectedTopic];
  const box = document.getElementById("topicResultBox")!;
  const badgeCls =
    item.verdictBadge === "积极进取"
      ? "level-good"
      : item.verdictBadge === "谨慎蓄力"
      ? "level-caution"
      : item.verdictBadge === "择吉而动"
      ? "level-high"
      : "level-steady";

  box.innerHTML = `
    <div class="topic-badges">
      <span class="level-badge ${badgeCls}">倾向判断：${escapeHtml(item.verdictBadge)}</span>
      <span class="consensus-tag">${escapeHtml(item.consensusTag)}</span>
      <span class="source-pill source-algo">规则引擎推演 · 未调用大模型</span>
    </div>
    <p class="topic-conclusion">${escapeHtml(item.conclusion)}</p>

    <div class="topic-sub">命理多维拆解 <span class="source-pill source-classic">底层干支 · 依原典</span></div>
    <ul class="bullet-list">
      ${item.keyPoints.map((kp) => `<li>${escapeHtml(kp)}</li>`).join("")}
    </ul>

    <div class="topic-sub">可执行行动建议 <span class="source-pill source-modern">现代场景转译</span></div>
    <ol class="action-list">
      ${item.actionAdvice.map((ad) => `<li>${escapeHtml(ad)}</li>`).join("")}
    </ol>
    <div class="source-footnote">
      说明：以上内容由确定性排盘规则即时合成（不调用大模型）。其中干支、神煞、紫微十二宫与《穷通宝鉴》调候忠实对应典籍；强弱百分比与现代行业建议属辅助参考。如需结合具体事件深聊，可<button type="button" class="inline-switch-ai-btn js-switch-to-ai">打开「私人问事深析」抽屉 →</button>
    </div>
  `;
  box.querySelector(".js-switch-to-ai")?.addEventListener("click", () => {
    openAiDrawer();
  });
}

function renderProfileView(r: FullReadingResult) {
  const pCard = document.getElementById("personaCard")!;
  const fg = r.persona.favorableGuide;

  pCard.innerHTML = `
    <div class="archetype-hero">
      <span class="eyebrow">本命核心画像与喜用指南</span>
      <h2>${escapeHtml(r.persona.archetype)}</h2>
      <p class="muted" style="margin:0">${escapeHtml(r.persona.currentCycleSummary)}</p>
    </div>

    <div class="tiaohou-callout">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
        <span class="source-pill source-classic">《穷通宝鉴》原典调候直引</span>
        <strong style="font-family:var(--font);font-size:12.5px;font-weight:500">${escapeHtml(r.bazi.dayMaster)}${escapeHtml(r.bazi.dayElement)}生于${escapeHtml(r.bazi.monthBranch)}月调候法</strong>
      </div>
      <div>${escapeHtml(fg.tiaohouText)}</div>
    </div>

    <h4 style="margin:0 0 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-weight:500">性格与格局三维核验 <span class="source-pill source-modern">现代语言转译</span></h4>
    <div class="traits-grid">
      ${r.persona.verifyTraits
        .map((tr) => `<div class="trait-item">${escapeHtml(tr)}</div>`)
        .join("")}
    </div>

    <h4 style="margin:0 0 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-weight:500">扶抑喜用五行与生活参考（喜用：${escapeHtml(fg.elements.join("、"))}） <span class="source-pill source-algo">扶抑启发式</span> <span class="source-pill source-modern">现代行业参考</span></h4>
    <div class="guide-grid">
      <div class="guide-cell">
        <h4>现代行业参考</h4>
        <p>${escapeHtml(fg.industries.join("、"))}</p>
      </div>
      <div class="guide-cell">
        <h4>五行传统方位</h4>
        <p>${escapeHtml(fg.directions.join("；"))}</p>
      </div>
      <div class="guide-cell">
        <h4>日常调理参考</h4>
        <p>${escapeHtml(fg.dailyTips)}</p>
      </div>
    </div>
  `;

  // Collapsible Classical Evidence & Chart Details
  const bodyEl = document.getElementById("classicalDrawerBody")!;
  const bz = r.bazi;
  const cols = [
    { label: "年柱", p: bz.pillars.year },
    { label: "月柱（提纲）", p: bz.pillars.month },
    { label: "日柱（命主）", p: bz.pillars.day },
    { label: "时柱", p: bz.pillars.time },
  ];

  const metaLegendHtml = `
    <div class="source-legend-box">
      <div><span class="source-pill source-classic">标准历法与典籍原规</span><div class="muted" style="margin-top:4px">${escapeHtml(r.sourceMeta.chartEngine)}</div></div>
      <div><span class="source-pill source-classic">经典原典直引</span><div class="muted" style="margin-top:4px">${escapeHtml(r.sourceMeta.classicalDirect)}</div></div>
      <div><span class="source-pill source-algo">启发式量化推演</span><div class="muted" style="margin-top:4px">${escapeHtml(r.sourceMeta.heuristicScoring)}</div></div>
      <div><span class="source-pill source-modern">现代场景参考文案</span><div class="muted" style="margin-top:4px">${escapeHtml(r.sourceMeta.modernCopy)}</div></div>
    </div>
  `;

  const baziHtml = `
    ${metaLegendHtml}
    <div class="tiny muted" style="margin-bottom:10px">
      真太阳时校准：${escapeHtml(r.calibration.trueSolarYmdHm)}（${escapeHtml(r.calibration.city)}，经度 ${r.calibration.longitude}°E${r.calibration.dstDeducted ? "，已扣除历史夏令时 60 分钟" : ""}，总修正 ${r.calibration.offsetMinutes >= 0 ? "+" : ""}${r.calibration.offsetMinutes} 分钟）
    </div>
    <h4 style="margin:0 0 8px">一、子平八字排盘明细（${escapeHtml(bz.patternName)} · ${escapeHtml(bz.strengthLevel)} · 空亡：${escapeHtml(bz.kongWang.join(""))}）</h4>
    <table class="bazi-table">
      <thead>
        <tr>
          ${cols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        <tr>
          ${cols.map((c) => `<td>${c.p ? escapeHtml(c.p.tenGod) : "—"}</td>`).join("")}
        </tr>
        <tr>
          ${cols
            .map(
              (c) =>
                `<td class="gz-big">${c.p ? escapeHtml(c.p.gan + c.p.zhi) : "时辰未知"}</td>`
            )
            .join("")}
        </tr>
        <tr>
          ${cols
            .map(
              (c) =>
                `<td>藏干：${c.p ? escapeHtml(c.p.hidden.join("·")) : "—"}<br/><span class="tiny muted">${c.p ? escapeHtml(c.p.nayin) : ""}</span></td>`
            )
            .join("")}
        </tr>
      </tbody>
    </table>
    <div class="tiny muted" style="margin-bottom:16px">
      神煞：${escapeHtml(bz.shensha.join("、") || "平实无特殊神煞")} &nbsp;|&nbsp;
      大运序列：${bz.daYunList.map((d) => `${d.ganZhi}(${d.startAge}岁)`).join(" → ")}
    </div>
  `;

  let ziweiHtml = "";
  if (r.ziwei) {
    const zw = r.ziwei;
    const boardLabel =
      zw.boardType === "di" ? "地盘" : zw.boardType === "ren" ? "人盘" : "天盘";
    ziweiHtml = `
      <h4 style="margin:0 0 12px">二、王亭之中州派紫微斗数十二宫（${escapeHtml(zw.wuXingJuName)} · ${boardLabel} · 生年四化：${escapeHtml(zw.yearSihua.lu)}禄/${escapeHtml(zw.yearSihua.quan)}权/${escapeHtml(zw.yearSihua.ke)}科/${escapeHtml(zw.yearSihua.ji)}忌）</h4>
      <div style="margin-bottom:18px">${renderNatalSquareBoardHtml(r, false)}</div>
    `;
  }

  const evHtml = `
    <h4 style="margin:0 0 8px">${r.ziwei ? "三" : "二"}、幕后知识库命中的经典原典依据</h4>
    <div class="evidence-list">
      ${r.evidences
        .map(
          (ev) => `
          <div class="evidence-item">
            <strong>${escapeHtml(ev.source)} · ${escapeHtml(ev.title)}</strong>
            <div class="muted" style="margin-top:3px">${escapeHtml(ev.excerpt)}</div>
          </div>
        `
        )
        .join("")}
    </div>
  `;

  bodyEl.innerHTML = baziHtml + ziweiHtml + evHtml;
}

function renderAllDashboard() {
  if (!state.reading) return;
  const r = state.reading;

  renderProfileHeaderPill();
  document.querySelectorAll<HTMLButtonElement>("#quickSchoolSwitch .mini-pill").forEach((b) => {
    b.classList.toggle("active", b.dataset.school === state.school);
  });

  renderBanners(r);
  renderFortuneView(r);
  renderTopicsView(r);
  renderProfileView(r);

  // Sync context passively to MCP host if supported
  if (state.inMcpHost && state.canUpdateContext) {
    mcpApp
      .updateModelContext({
        content: [
          {
            type: "text",
            text: `用户当前命盘：${r.persona.archetype} | 八字格局：${r.bazi.patternName}(${r.bazi.strengthLevel}) 喜用：${r.bazi.favorableElements.join("、")} | 今日运势：${r.today.score}分(${r.today.level}) ${r.today.masterTip}`,
            _meta: { "com.google.antigravity/ui": { label: r.persona.archetype } },
          } as unknown as { type: "text"; text: string },
        ],
      })
      .catch(() => {});
  }
}

function switchView(view: "fortune" | "topics" | "profile") {
  state.activeView = view;
  document.querySelectorAll<HTMLButtonElement>(".view-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === view);
  });
  document.querySelectorAll<HTMLElement>(".view-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `view-${view}`);
  });
}

function openAiDrawer() {
  const backdrop = document.getElementById("aiDrawerBackdrop");
  if (!backdrop) return;
  backdrop.classList.add("is-open");
  backdrop.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  setTimeout(() => {
    (document.getElementById("customQuestionInput") as HTMLTextAreaElement | null)?.focus();
  }, 180);
}

function closeAiDrawer() {
  const backdrop = document.getElementById("aiDrawerBackdrop");
  if (!backdrop) return;
  backdrop.classList.remove("is-open");
  backdrop.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

async function computeAndShowReading(birth: BirthInput, school: SchoolMode) {
  const submitBtn = document.getElementById("submitBirthBtn") as HTMLButtonElement;
  const errEl = document.getElementById("formErrorMsg")!;
  errEl.classList.add("hidden");
  submitBtn.disabled = true;
  const origText = submitBtn.textContent;
  submitBtn.textContent = "正在校准真太阳时并推演命盘…";

  try {
    const reading = await apiComputeReading(birth, school);
    state.birth = birth;
    state.school = school;
    state.reading = reading;
    state.selectedDayIndex = 0;

    saveLocalJson(STORAGE_PROFILE_KEY, { birth, school });

    document.getElementById("birthFormSection")!.classList.add("hidden");
    document.getElementById("dashboardSection")!.classList.remove("hidden");
    document.getElementById("cancelEditBtn")!.classList.remove("hidden");

    renderAllDashboard();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "排盘失败，请检查输入日期";
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
    document.getElementById("birthFormSection")!.classList.remove("hidden");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = origText;
  }
}

// ---- AI Deep Consultation Chat ----
interface ChatTurn {
  index: number;
  user?: ChatItem;
  assistant?: ChatItem;
}

function groupChatTurns(): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let current: ChatTurn | null = null;
  for (const item of state.chatHistory) {
    if (item.role === "user") {
      current = { index: turns.length, user: item };
      turns.push(current);
    } else if (current && !current.assistant) {
      current.assistant = item;
    } else {
      turns.push({ index: turns.length, assistant: item });
      current = null;
    }
  }
  return turns;
}

function renderChatItemHtml(item: ChatItem): string {
  if (item.role === "user") {
    return `
      <div class="chat-msg user">
        <span class="chat-role-mark">问</span>
        <div class="chat-user-text">${escapeHtml(item.content)}</div>
      </div>
    `;
  }
  const wikiHtml =
    item.wikiNav && item.wikiNav.docs.length > 0
      ? `
        <details class="wiki-cite-box">
          <summary class="wiki-cite-summary">
            <span>${
              item.wikiNav.mode === "llm-wiki"
                ? "LLM Wiki 自主翻阅原典"
                : "知识图谱双链匹配原典"
            }（${item.wikiNav.docs.length} 篇）</span>
            <span class="wiki-cite-reason">${escapeHtml(item.wikiNav.reason)}</span>
          </summary>
          <ul class="wiki-cite-list">
            ${item.wikiNav.docs
              .map((d) => {
                const meta = [d.book, d.volume, d.pages].filter(Boolean).join(" · ");
                return `<li>
                  <span class="wiki-role-tag ${d.role === "primary" ? "is-primary" : "is-linked"}">${
                    d.role === "primary" ? "精读" : "双链"
                  }</span>
                  <strong>《${escapeHtml(d.title)}》</strong>
                  ${meta ? `<span class="wiki-cite-meta">${escapeHtml(meta)}</span>` : ""}
                  <span class="wiki-cite-via">· ${escapeHtml(d.via)}</span>
                </li>`;
              })
              .join("")}
          </ul>
        </details>
      `
      : "";
  const errorActionHtml = item.isError
    ? `<div class="chat-error-action"><button type="button" class="btn-subtle btn-sm js-open-llm-modal">立即配置 API Key / 体验码</button></div>`
    : "";
  return `
    <div class="chat-msg assistant ${item.isError ? "is-error" : ""}">
      <div class="msg-head">
        <span class="chat-role-mark ${item.isError ? "is-error" : "is-answer"}">${item.isError ? "注" : "答"}</span>
        ${item.meta ? `<span class="msg-meta">${escapeHtml(item.meta)}</span>` : ""}
      </div>
      <div class="msg-body">${renderMarkdown(item.content)}</div>
      ${errorActionHtml}
      ${wikiHtml}
    </div>
  `;
}

function renderChatThread() {
  const thread = document.getElementById("chatThread")!;
  const turnsBar = document.getElementById("chatTurnsBar")!;
  const clearBtn = document.getElementById("clearChatBtn")!;
  const drawerLabel = document.getElementById("openAiDrawerLabel");
  const turns = groupChatTurns();

  if (drawerLabel) {
    drawerLabel.textContent =
      turns.length > 0 ? `向大模型深问 · 已存 ${turns.length} 问` : "向大模型深问";
  }

  if (turns.length === 0) {
    thread.classList.add("hidden");
    turnsBar.classList.add("hidden");
    clearBtn.classList.add("hidden");
    const promptsWrap = document.getElementById("quickPromptsWrap") as HTMLDetailsElement | null;
    if (promptsWrap) promptsWrap.open = true;
    return;
  }

  if (state.activeTurnIndex < 0 || state.activeTurnIndex >= turns.length) {
    state.activeTurnIndex = turns.length - 1;
  }

  thread.classList.remove("hidden");
  clearBtn.classList.remove("hidden");

  // Render 问事签 turn switcher bar
  turnsBar.classList.remove("hidden");
  const tabsHtml = turns
    .map((t, idx) => {
      const rawQ = (t.user?.content ?? "推演记录").replace(/\s+/g, " ").trim();
      const shortQ = rawQ.length > 12 ? `${rawQ.slice(0, 12)}…` : rawQ;
      const isActive = state.chatViewMode === "single" && idx === state.activeTurnIndex;
      const isLatest = turns.length >= 2 && idx === turns.length - 1;
      return `
        <button type="button" class="chat-turn-tab ${isActive ? "active" : ""}" data-turn-idx="${idx}" title="${escapeHtml(rawQ)}">
          <span class="chat-turn-num">第${idx + 1}问</span>
          <span class="chat-turn-label">${escapeHtml(shortQ)}</span>
          ${isLatest ? `<span class="chat-turn-badge">最新</span>` : ""}
        </button>
      `;
    })
    .join("");

  const modeBtnHtml =
    turns.length >= 2
      ? `<button type="button" class="btn-subtle btn-sm chat-view-toggle" id="toggleChatViewModeBtn">${
          state.chatViewMode === "single" ? `展开全部（${turns.length}）` : "单篇精读"
        }</button>`
      : "";

  turnsBar.innerHTML = `
    <div class="chat-turn-tabs">${tabsHtml}</div>
    ${modeBtnHtml}
  `;

  turnsBar.querySelectorAll<HTMLButtonElement>(".chat-turn-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTurnIndex = Number(btn.dataset.turnIdx) || 0;
      state.chatViewMode = "single";
      renderChatThread();
    });
  });

  document.getElementById("toggleChatViewModeBtn")?.addEventListener("click", () => {
    state.chatViewMode = state.chatViewMode === "single" ? "all" : "single";
    renderChatThread();
  });

  // Render active turn only (single) or all turns (all)
  const visibleTurns =
    state.chatViewMode === "all" ? turns : [turns[state.activeTurnIndex]];

  thread.innerHTML = visibleTurns
    .map((t, idx) => {
      const parts: string[] = [];
      if (t.user) parts.push(renderChatItemHtml(t.user));
      if (t.assistant) parts.push(renderChatItemHtml(t.assistant));
      const divider =
        state.chatViewMode === "all" && idx < visibleTurns.length - 1
          ? `<div class="chat-turn-divider"></div>`
          : "";
      return parts.join("") + divider;
    })
    .join("");

  thread.querySelectorAll<HTMLButtonElement>(".js-open-llm-modal").forEach((btn) => {
    btn.addEventListener("click", () => openLlmModal());
  });
}

async function submitCustomQuestion() {
  if (state.isAsking || !state.birth || !state.reading) return;
  const inputEl = document.getElementById("customQuestionInput") as HTMLTextAreaElement;
  const question = inputEl.value.trim();
  if (!question) {
    inputEl.focus();
    return;
  }

  if (!hasConfiguredLlm()) {
    state.pendingQuestionAfterAuth = question;
    openLlmModal();
    return;
  }

  state.isAsking = true;
  const askBtn = document.getElementById("askAiSubmitBtn") as HTMLButtonElement;
  askBtn.disabled = true;
  askBtn.textContent = "推演中…";

  // Remove any trailing failed error turn (and its paired user prompt) so retries never stack duplicate errors
  while (
    state.chatHistory.length > 0 &&
    state.chatHistory[state.chatHistory.length - 1].isError
  ) {
    state.chatHistory.pop();
    if (
      state.chatHistory.length > 0 &&
      state.chatHistory[state.chatHistory.length - 1].role === "user"
    ) {
      state.chatHistory.pop();
    }
  }

  const priorHistory = state.chatHistory
    .filter((m) => !m.isError)
    .map((m) => ({ role: m.role, content: m.content }));

  state.chatHistory.push({ role: "user", content: question });
  state.chatHistory.push({
    role: "assistant",
    content: "正在按 LLM Wiki 全库索引自主挑选典籍、循双链精读并结合命盘深度推演，请稍候…",
    meta: "知机 LLM Wiki 推演引擎",
  });
  state.chatViewMode = "single";
  state.activeTurnIndex = groupChatTurns().length - 1;
  const promptsWrap = document.getElementById("quickPromptsWrap") as HTMLDetailsElement | null;
  if (promptsWrap) promptsWrap.open = false;
  inputEl.value = "";
  renderChatThread();

  try {
    const res = await apiAskQuestion(
      state.birth,
      state.school,
      question,
      priorHistory,
      buildLlmPayload()
    );
    state.chatHistory[state.chatHistory.length - 1] = {
      role: "assistant",
      content: res.answer,
      meta: `推演完成 · 驱动模型：${res.modelUsed} · ${
        state.reading.effectiveSchool === "combined"
          ? "八字×中州紫微双轨对账"
          : state.reading.effectiveSchool === "ziwei"
          ? "中州派紫微斗数"
          : "子平八字"
      }${res.wikiNav ? ` · 已阅 ${res.wikiNav.docs.length} 篇原典` : ""}`,
      wikiNav: res.wikiNav,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "调用失败";
    state.chatHistory[state.chatHistory.length - 1] = {
      role: "assistant",
      content: `**未能完成模型调用**：${msg}\n\n请点击下方按钮核对亲友体验码或切换为自有 API Key 后重试。`,
      meta: "配置提示",
      isError: true,
    };
    if (!inputEl.value.trim()) {
      inputEl.value = question;
    }
  } finally {
    state.isAsking = false;
    askBtn.disabled = false;
    askBtn.textContent = "发起深度推演";
    renderChatThread();
  }
}

async function sendQuestionToMcpHost() {
  if (!state.inMcpHost || !state.canMessage || !state.reading) return;
  const inputEl = document.getElementById("customQuestionInput") as HTMLTextAreaElement;
  const q = inputEl.value.trim() || "请结合我当前的命盘、今日与本周流日运势，给我一份详尽的近期行动建议。";
  const r = state.reading;
  const p = r.bazi.pillars;
  const prompt = [
    `请基于以下【知机引擎零幻觉精算命盘与原典依据】，用现代直白语言回答我的具体问题（结论先行 + 3条可执行行动建议）：`,
    `• 我的问题：${q}`,
    `• 八字四柱：${p.year.gan}${p.year.zhi} ${p.month.gan}${p.month.zhi} ${p.day.gan}${p.day.zhi} ${p.time ? p.time.gan + p.time.zhi : "(三柱)"} | ${r.bazi.patternName}(${r.bazi.strengthLevel}) | 喜用五行：${r.bazi.favorableElements.join("、")}`,
    r.ziwei
      ? `• 中州紫微：${r.ziwei.wuXingJuName} | 命宫坐${r.ziwei.mingBranch} | 格局：${r.ziwei.patterns.join("、") || "稳健格"}`
      : "",
    `• 今日运势（${r.today.dateYmd} ${r.today.dayGanZhi}）：${r.today.score}分(${r.today.level}) ${r.today.masterTip}`,
    `• 原典依据：${r.evidences.map((e) => `【${e.source}】${e.excerpt}`).join("；")}`,
  ]
    .filter(Boolean)
    .join("\n");

  await mcpApp.sendMessage({
    role: "user",
    content: [{ type: "text", text: prompt }],
  });
  inputEl.value = "";
}

// ---- BYOK & Invite Code Modal ----
function openLlmModal() {
  const modal = document.getElementById("llmModalBackdrop")!;
  syncModalInputsFromSettings();
  modal.classList.remove("hidden");
}

function closeLlmModal() {
  document.getElementById("llmModalBackdrop")!.classList.add("hidden");
  state.pendingQuestionAfterAuth = "";
}

function syncModalInputsFromSettings() {
  const s = state.llmSettings;
  const preferredMode = !state.hasServerInviteMode && s.apiKey.trim().length <= 5 ? "byok" : s.mode;
  switchModalAuthTab(preferredMode);
  (document.getElementById("inviteCodeInput") as HTMLInputElement).value = s.inviteCode;
  (document.getElementById("providerSelect") as HTMLSelectElement).value = s.provider;
  (document.getElementById("apiKeyInput") as HTMLInputElement).value = s.apiKey;
  (document.getElementById("baseUrlInput") as HTMLInputElement).value =
    s.baseUrl || "https://api.deepseek.com/v1";
  (document.getElementById("modelNameInput") as HTMLInputElement).value =
    s.model || DEFAULT_MODELS[s.provider];
  document
    .getElementById("baseUrlFieldWrap")!
    .classList.toggle("hidden", s.provider !== "openai");

  const hintEl = document.getElementById("serverInviteStatusHint")!;
  hintEl.textContent = state.hasServerInviteMode
    ? "✓ 站长已在云端开启亲友免 Key 专线，输入口令即可直接对话。"
    : "注：若你是站长本人，可在 Cloudflare Workers 环境变量中设置 INVITE_CODE 与 GEMINI_API_KEY 开启亲友免 Key 模式；也可切换到右侧填入自己的 API Key。";
}

function switchModalAuthTab(mode: "invite" | "byok") {
  state.llmSettings.mode = mode;
  document.querySelectorAll<HTMLButtonElement>("#authModeTabs .seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.auth === mode);
  });
  document.getElementById("inviteAuthPane")!.classList.toggle("hidden", mode !== "invite");
  document.getElementById("byokAuthPane")!.classList.toggle("hidden", mode !== "byok");
}

// ---- Event Bindings ----
function bindEvents() {
  // Calendar toggle
  document.querySelectorAll<HTMLButtonElement>("#calendarToggle .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.formCalendar = btn.dataset.cal as CalendarType;
      document
        .querySelectorAll("#calendarToggle .seg-btn")
        .forEach((b) => b.classList.toggle("active", b === btn));
      document
        .getElementById("leapMonthWrap")!
        .classList.toggle("hidden", state.formCalendar !== "lunar");
      updateDayOptions();
    });
  });

  // Gender toggle
  document.querySelectorAll<HTMLButtonElement>("#genderToggle .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.formGender = btn.dataset.gender as Gender;
      document
        .querySelectorAll("#genderToggle .seg-btn")
        .forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  document.getElementById("yearSelect")?.addEventListener("change", () => updateDayOptions());
  document.getElementById("monthSelect")?.addEventListener("change", () => updateDayOptions());

  // Unknown birth time toggle
  document.getElementById("unknownTimeCheck")?.addEventListener("change", (e) => {
    const unknown = (e.target as HTMLInputElement).checked;
    toggleTimeSelectsVisibility(!unknown);
  });

  // Form school choice
  const schoolLabels: Record<SchoolMode, string> = {
    combined: "双轨合参（推荐）",
    bazi: "纯子平八字",
    ziwei: "纯中州派紫微斗数",
  };
  document.querySelectorAll<HTMLButtonElement>("#formSchoolGroup .school-choice").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.formSchool = btn.dataset.school as SchoolMode;
      const labelEl = document.getElementById("selectedSchoolLabel");
      if (labelEl) labelEl.textContent = schoolLabels[state.formSchool];
      document
        .querySelectorAll("#formSchoolGroup .school-choice")
        .forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  // Universal Modal / Bottom-Sheet City & Longitude Picker events
  document.getElementById("cityTriggerBtn")?.addEventListener("click", () => {
    openCityPicker();
  });

  document.getElementById("closeCityModalBtn")?.addEventListener("click", () => {
    closeCityPicker();
  });

  document.getElementById("cityModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeCityPicker();
  });

  const cityInput = document.getElementById("citySearchInput") as HTMLInputElement | null;
  cityInput?.addEventListener("input", () => {
    renderCitySearchResults(cityInput.value);
  });
  cityInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const firstRow = document.querySelector<HTMLButtonElement>("#citySearchView .city-search-row");
      if (firstRow && !document.getElementById("citySearchView")?.classList.contains("hidden")) {
        e.preventDefault();
        firstRow.click();
      }
    }
  });

  document.getElementById("citySearchClearBtn")?.addEventListener("click", () => {
    if (cityInput) {
      cityInput.value = "";
      renderCitySearchResults("");
      cityInput.focus();
    }
  });

  document.getElementById("toggleCustomGeoBtn")?.addEventListener("click", () => {
    const isCustomVisible = !document.getElementById("cityModalCustomPane")?.classList.contains("hidden");
    switchCityModalPane(isCustomVisible ? "select" : "custom");
    if (!isCustomVisible && window.innerWidth > 680) {
      (document.getElementById("customLngInput") as HTMLInputElement | null)?.focus();
    }
  });

  document.getElementById("cancelCustomGeoBtn")?.addEventListener("click", () => {
    switchCityModalPane("select");
  });

  document.getElementById("applyCustomGeoBtn")?.addEventListener("click", () => {
    const rawLng = (document.getElementById("customLngInput") as HTMLInputElement | null)?.value.trim() ?? "";
    const lngVal = rawLng ? Number(rawLng) : NaN;
    const errEl = document.getElementById("customGeoError");
    if (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180) {
      if (errEl) {
        errEl.textContent = "请输入有效经度数值（范围 -180° 至 180°，东经为正、西经为负）。";
        errEl.classList.remove("hidden");
      }
      return;
    }
    errEl?.classList.add("hidden");
    setCustomGeoMode(true);
    closeCityPicker();
  });

  document.getElementById("customLngInput")?.addEventListener("input", updateCustomGeoPreview);
  document.getElementById("customTzSelect")?.addEventListener("change", updateCustomGeoPreview);

  // Sample Demo button
  document.getElementById("trySampleBtn")?.addEventListener("click", () => {
    const sampleBirth: BirthInput = {
      calendar: "solar",
      year: 1995,
      month: 8,
      day: 12,
      hour: 9,
      minute: 30,
      gender: "male",
      city: "深圳",
      boardType: "tian",
    };
    syncFormFromBirth(sampleBirth, "combined");
    computeAndShowReading(sampleBirth, "combined");
  });

  // Submit birth form
  document.getElementById("birthForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const { birth, school } = readBirthFromForm();
    computeAndShowReading(birth, school);
  });

  // Edit profile pill & cancel edit
  document.getElementById("profileSummaryBtn")?.addEventListener("click", () => {
    if (state.birth) syncFormFromBirth(state.birth, state.school);
    document.getElementById("birthFormSection")!.classList.remove("hidden");
    document.getElementById("dashboardSection")!.classList.add("hidden");
  });

  document.getElementById("cancelEditBtn")?.addEventListener("click", () => {
    if (!state.reading) return;
    document.getElementById("birthFormSection")!.classList.add("hidden");
    document.getElementById("dashboardSection")!.classList.remove("hidden");
  });

  // Dashboard View Tabs
  document.querySelectorAll<HTMLButtonElement>(".view-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchView(btn.dataset.view as "fortune" | "topics" | "profile");
    });
  });

  // Quick School Switcher in Dashboard
  document.querySelectorAll<HTMLButtonElement>("#quickSchoolSwitch .mini-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!state.birth) return;
      const nextSchool = btn.dataset.school as SchoolMode;
      if (nextSchool === state.school) return;
      computeAndShowReading(state.birth, nextSchool);
    });
  });

  // AI Consultation Slide-Over Drawer open/close
  document.getElementById("openAiDrawerBtn")?.addEventListener("click", openAiDrawer);
  document.getElementById("closeAiDrawerBtn")?.addEventListener("click", closeAiDrawer);
  document.getElementById("aiDrawerBackdrop")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeAiDrawer();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const llmModal = document.getElementById("llmModalBackdrop");
      if (llmModal && !llmModal.classList.contains("hidden")) {
        closeLlmModal();
        return;
      }
      const cityModal = document.getElementById("cityModalBackdrop");
      if (cityModal?.classList.contains("is-open")) {
        closeCityPicker();
        return;
      }
      const drawer = document.getElementById("aiDrawerBackdrop");
      if (drawer?.classList.contains("is-open")) {
        closeAiDrawer();
      }
    }
  });

  // 5 Topic buttons
  document.querySelectorAll<HTMLButtonElement>("#topicSelector .topic-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedTopic = btn.dataset.topic as Exclude<TopicKey, "custom">;
      if (state.reading) renderTopicsView(state.reading);
    });
  });

  // Quick Prompt Chips
  document.querySelectorAll<HTMLButtonElement>("#quickPromptChips .prompt-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const inputEl = document.getElementById("customQuestionInput") as HTMLTextAreaElement;
      inputEl.value = chip.textContent?.trim() ?? "";
      inputEl.focus();
    });
  });

  // Ask AI buttons
  document.getElementById("askAiSubmitBtn")?.addEventListener("click", () => {
    submitCustomQuestion();
  });

  document.getElementById("customQuestionInput")?.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      submitCustomQuestion();
    }
  });

  document.getElementById("sendToMcpHostBtn")?.addEventListener("click", () => {
    sendQuestionToMcpHost();
  });

  document.getElementById("clearChatBtn")?.addEventListener("click", () => {
    state.chatHistory = [];
    state.activeTurnIndex = 0;
    state.chatViewMode = "single";
    renderChatThread();
  });

  // Modal open/close/save
  document.getElementById("openLlmModalBtn")?.addEventListener("click", openLlmModal);
  document.getElementById("configAiInlineBtn")?.addEventListener("click", openLlmModal);
  document.getElementById("closeLlmModalBtn")?.addEventListener("click", closeLlmModal);
  document.getElementById("cancelLlmModalBtn")?.addEventListener("click", closeLlmModal);

  document.querySelectorAll<HTMLButtonElement>("#authModeTabs .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchModalAuthTab(btn.dataset.auth as "invite" | "byok");
    });
  });

  document.getElementById("providerSelect")?.addEventListener("change", (e) => {
    const prov = (e.target as HTMLSelectElement).value as LlmProvider;
    document.getElementById("baseUrlFieldWrap")!.classList.toggle("hidden", prov !== "openai");
    (document.getElementById("modelNameInput") as HTMLInputElement).value = DEFAULT_MODELS[prov];
  });

  document.querySelectorAll<HTMLButtonElement>("#baseUrlPresets button").forEach((btn) => {
    btn.addEventListener("click", () => {
      (document.getElementById("baseUrlInput") as HTMLInputElement).value = btn.dataset.url ?? "";
      (document.getElementById("modelNameInput") as HTMLInputElement).value =
        btn.dataset.model ?? "";
    });
  });

  document.getElementById("saveLlmConfigBtn")?.addEventListener("click", () => {
    const prov = (document.getElementById("providerSelect") as HTMLSelectElement)
      .value as LlmProvider;
    state.llmSettings = {
      mode: state.llmSettings.mode,
      inviteCode: (document.getElementById("inviteCodeInput") as HTMLInputElement).value.trim(),
      provider: prov,
      apiKey: (document.getElementById("apiKeyInput") as HTMLInputElement).value.trim(),
      baseUrl: (document.getElementById("baseUrlInput") as HTMLInputElement).value.trim(),
      model:
        (document.getElementById("modelNameInput") as HTMLInputElement).value.trim() ||
        DEFAULT_MODELS[prov],
    };
    saveLocalJson(STORAGE_LLM_KEY, state.llmSettings);
    renderLlmStatusUI();

    const pendingQ = state.pendingQuestionAfterAuth;
    closeLlmModal();
    if (pendingQ && hasConfiguredLlm()) {
      (document.getElementById("customQuestionInput") as HTMLTextAreaElement).value = pendingQ;
      submitCustomQuestion();
    }
  });

  document.getElementById("clearLlmConfigBtn")?.addEventListener("click", () => {
    removeLocalKey(STORAGE_LLM_KEY);
    state.llmSettings = {
      mode: state.hasServerInviteMode ? "invite" : "byok",
      inviteCode: "",
      provider: "gemini",
      apiKey: "",
      baseUrl: "https://api.deepseek.com/v1",
      model: "gemini-3.5-flash-lite",
    };
    syncModalInputsFromSettings();
    renderLlmStatusUI();
  });
}

function applyMcpToolPayload(sc: Record<string, unknown> | undefined) {
  if (!sc) return;
  if (sc.reading && sc.birth) {
    state.birth = sc.birth as BirthInput;
    state.school = (sc.school as SchoolMode) ?? "combined";
    state.reading = sc.reading as FullReadingResult;
    syncFormFromBirth(state.birth, state.school);
    document.getElementById("birthFormSection")!.classList.add("hidden");
    document.getElementById("dashboardSection")!.classList.remove("hidden");
    document.getElementById("cancelEditBtn")!.classList.remove("hidden");
    renderAllDashboard();
  }
  if (sc.view === "fortune" || sc.view === "topics" || sc.view === "profile") {
    switchView(sc.view);
  }
  if (typeof sc.question === "string" && sc.question.trim()) {
    switchView("topics");
    openAiDrawer();
    (document.getElementById("customQuestionInput") as HTMLTextAreaElement).value =
      sc.question.trim();
  }
}

function initCelestialDial() {
  const ns = "http://www.w3.org/2000/svg";
  const cx = 180;
  const cy = 180;

  // Faint Star-Chart Meridian Backdrop (星图经纬底纹)
  const backdropGroup = document.getElementById("dialBackdropGrid");
  if (backdropGroup && backdropGroup.childElementCount === 0) {
    const frag = document.createDocumentFragment();
    [206, 224].forEach((r, idx) => {
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", String(cx));
      c.setAttribute("cy", String(cy));
      c.setAttribute("r", String(r));
      c.setAttribute("stroke", "currentColor");
      c.setAttribute("stroke-opacity", idx === 0 ? "0.08" : "0.055");
      c.setAttribute("stroke-width", "0.55");
      frag.appendChild(c);
    });
    for (let i = 0; i < 16; i++) {
      const rad = ((i * 22.5 - 90) * Math.PI) / 180;
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", (cx + 172 * Math.cos(rad)).toFixed(2));
      line.setAttribute("y1", (cy + 172 * Math.sin(rad)).toFixed(2));
      line.setAttribute("x2", (cx + 230 * Math.cos(rad)).toFixed(2));
      line.setAttribute("y2", (cy + 230 * Math.sin(rad)).toFixed(2));
      line.setAttribute("stroke", "currentColor");
      line.setAttribute("stroke-opacity", i % 2 === 0 ? "0.08" : "0.045");
      line.setAttribute("stroke-width", "0.5");
      frag.appendChild(line);
    }
    backdropGroup.appendChild(frag);
  }

  // Outer Eight Trigrams Ring (淡墨八卦外环 · 后天八卦方位：上南离、下北坎)
  const baguaGroup = document.getElementById("dialBaguaRing");
  if (baguaGroup && baguaGroup.childElementCount === 0) {
    // 1 = Yang (solid bar), 0 = Yin (broken bar), outer-to-inner order
    const trigrams: [number, number, number][] = [
      [1, 0, 1], // 离 (South / Top)
      [0, 0, 0], // 坤 (SW)
      [0, 1, 1], // 兑 (West)
      [1, 1, 1], // 乾 (NW)
      [0, 1, 0], // 坎 (North / Bottom)
      [1, 0, 0], // 艮 (NE)
      [0, 0, 1], // 震 (East)
      [1, 1, 0], // 巽 (SE)
    ];
    const frag = document.createDocumentFragment();
    trigrams.forEach((bars, idx) => {
      const deg = idx * 45;
      const g = document.createElementNS(ns, "g");
      g.setAttribute("transform", `rotate(${deg} ${cx} ${cy})`);
      bars.forEach((isYang, rowIdx) => {
        const y = cy - 196 + rowIdx * 4.8;
        if (isYang) {
          const rect = document.createElementNS(ns, "rect");
          rect.setAttribute("x", String(cx - 10));
          rect.setAttribute("y", y.toFixed(2));
          rect.setAttribute("width", "20");
          rect.setAttribute("height", "2.1");
          rect.setAttribute("fill", "currentColor");
          rect.setAttribute("fill-opacity", "0.17");
          g.appendChild(rect);
        } else {
          [-10, 2].forEach((dx) => {
            const rect = document.createElementNS(ns, "rect");
            rect.setAttribute("x", String(cx + dx));
            rect.setAttribute("y", y.toFixed(2));
            rect.setAttribute("width", "8");
            rect.setAttribute("height", "2.1");
            rect.setAttribute("fill", "currentColor");
            rect.setAttribute("fill-opacity", "0.17");
            g.appendChild(rect);
          });
        }
      });
      frag.appendChild(g);
    });
    baguaGroup.appendChild(frag);
  }

  const ticksGroup = document.getElementById("dialVernierTicks");
  if (ticksGroup && ticksGroup.childElementCount === 0) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 72; i++) {
      const rad = ((i * 5 - 90) * Math.PI) / 180;
      const isCardinal = i % 18 === 0;
      const isBranch = i % 6 === 0;
      const isTerm = i % 3 === 0;
      const rOut = 166;
      const rIn = isCardinal ? 155 : isBranch ? 157.5 : isTerm ? 160 : 162.5;
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", (cx + rIn * Math.cos(rad)).toFixed(2));
      line.setAttribute("y1", (cy + rIn * Math.sin(rad)).toFixed(2));
      line.setAttribute("x2", (cx + rOut * Math.cos(rad)).toFixed(2));
      line.setAttribute("y2", (cy + rOut * Math.sin(rad)).toFixed(2));
      line.setAttribute("stroke", isCardinal ? "#9e2a22" : "currentColor");
      line.setAttribute(
        "stroke-opacity",
        isCardinal ? "0.68" : isBranch ? "0.34" : isTerm ? "0.24" : "0.14"
      );
      line.setAttribute(
        "stroke-width",
        isCardinal ? "0.9" : isBranch ? "0.7" : isTerm ? "0.6" : "0.5"
      );
      frag.appendChild(line);
    }
    ticksGroup.appendChild(frag);
  }

  const branchGroup = document.getElementById("dialBranchRing");
  if (branchGroup && branchGroup.childElementCount === 0) {
    const branches = ["午", "未", "申", "酉", "戌", "亥", "子", "丑", "寅", "卯", "辰", "巳"];
    const frag = document.createDocumentFragment();
    branches.forEach((ch, idx) => {
      // Subtle radial palace divider between branches (+15 deg)
      const divRad = ((idx * 30 + 15 - 90) * Math.PI) / 180;
      const divLine = document.createElementNS(ns, "line");
      divLine.setAttribute("x1", (cx + 132 * Math.cos(divRad)).toFixed(2));
      divLine.setAttribute("y1", (cy + 132 * Math.sin(divRad)).toFixed(2));
      divLine.setAttribute("x2", (cx + 154 * Math.cos(divRad)).toFixed(2));
      divLine.setAttribute("y2", (cy + 154 * Math.sin(divRad)).toFixed(2));
      divLine.setAttribute("stroke", "currentColor");
      divLine.setAttribute("stroke-opacity", "0.14");
      divLine.setAttribute("stroke-width", "0.55");
      frag.appendChild(divLine);

      // Songti serif Earthly Branch glyph
      const rad = ((idx * 30 - 90) * Math.PI) / 180;
      const x = cx + 143 * Math.cos(rad);
      const y = cy + 143 * Math.sin(rad);
      const txt = document.createElementNS(ns, "text");
      txt.setAttribute("x", x.toFixed(2));
      txt.setAttribute("y", y.toFixed(2));
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("dominant-baseline", "central");
      txt.setAttribute("class", "dial-glyph-branch");
      const isAxis = ch === "午" || ch === "子";
      txt.setAttribute("fill", isAxis ? "#9e2a22" : "currentColor");
      txt.setAttribute("fill-opacity", isAxis ? "0.78" : "0.52");
      txt.setAttribute("transform", `rotate(${idx * 30} ${x.toFixed(2)} ${y.toFixed(2)})`);
      txt.textContent = ch;
      frag.appendChild(txt);
    });
    branchGroup.appendChild(frag);
  }

  const stemGroup = document.getElementById("dialStemRing");
  if (stemGroup && stemGroup.querySelectorAll(".dial-glyph-stem").length === 0) {
    const stems = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
    const frag = document.createDocumentFragment();
    stems.forEach((ch, idx) => {
      const deg = idx * 36;
      const rad = ((deg - 90) * Math.PI) / 180;
      const x = cx + 81 * Math.cos(rad);
      const y = cy + 81 * Math.sin(rad);
      const txt = document.createElementNS(ns, "text");
      txt.setAttribute("x", x.toFixed(2));
      txt.setAttribute("y", y.toFixed(2));
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("dominant-baseline", "central");
      txt.setAttribute("class", "dial-glyph-stem");
      txt.setAttribute("fill", "currentColor");
      txt.setAttribute("fill-opacity", "0.36");
      txt.setAttribute("transform", `rotate(${deg} ${x.toFixed(2)} ${y.toFixed(2)})`);
      txt.textContent = ch;
      frag.appendChild(txt);
    });
    stemGroup.appendChild(frag);
  }

  // Align the alidade sighting needle to current local hour (午=12:00 at top, 子=00:00 at bottom)
  const alidadeAnchor = document.getElementById("dialAlidadeAnchor");
  if (alidadeAnchor) {
    const now = new Date();
    const hours = now.getHours() + now.getMinutes() / 60;
    const angle = ((hours - 12) * 15 + 360) % 360;
    alidadeAnchor.setAttribute("transform", `rotate(${angle.toFixed(1)} ${cx} ${cy})`);
  }
}

async function boot() {
  initCelestialDial();

  // Load saved LLM config
  const savedLlm = loadLocalJson<StoredLlmSettings>(STORAGE_LLM_KEY);
  if (savedLlm) {
    state.llmSettings = { ...state.llmSettings, ...savedLlm };
  }

  // Register MCP handlers BEFORE connect()
  let pendingPayload: Record<string, unknown> | undefined;
  mcpApp.ontoolresult = (result) => {
    const sc = result.structuredContent as Record<string, unknown> | undefined;
    if (state.formInitialized) {
      applyMcpToolPayload(sc);
    } else {
      pendingPayload = sc;
    }
  };
  mcpApp.onhostcontextchanged = (ctx) => {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };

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
    } catch {
      state.inMcpHost = false;
    }
  } else {
    // Default to Contemporary Oriental Almanac (Xuan Paper) light theme
    document.documentElement.setAttribute("data-theme", "light");
  }

  const almanacEl = document.getElementById("liveAlmanacText");
  if (almanacEl) {
    const now = new Date();
    const ymd = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, "0")}.${String(now.getDate()).padStart(2, "0")}`;
    almanacEl.textContent = `${ymd} · 真太阳时校盘`;
  }

  const meta = await apiFetchMeta();
  if (meta) {
    state.hasServerInviteMode = Boolean(meta.hasServerInviteMode);
    if (!savedLlm && !state.hasServerInviteMode) {
      state.llmSettings.mode = "byok";
    }
  }

  populateFormSelects();
  bindEvents();
  renderLlmStatusUI();

  if (pendingPayload) {
    applyMcpToolPayload(pendingPayload);
    return;
  }

  // Restore saved user birth profile automatically so returning users see Today's Fortune immediately
  const savedProfile = loadLocalJson<{ birth: BirthInput; school: SchoolMode }>(
    STORAGE_PROFILE_KEY
  );
  if (savedProfile?.birth) {
    syncFormFromBirth(savedProfile.birth, savedProfile.school ?? "combined");
    await computeAndShowReading(savedProfile.birth, savedProfile.school ?? "combined");
  }
}

boot().catch((err) => {
  console.error("Failed to boot Mingli Destiny Advisor:", err);
});
