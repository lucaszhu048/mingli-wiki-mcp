import "./styles.css";
import { App } from "@modelcontextprotocol/ext-apps";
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

const SHICHEN = [
  "早子", "丑", "丑", "寅", "寅", "卯",
  "卯", "辰", "辰", "巳", "巳", "午",
  "午", "未", "未", "申", "申", "酉",
  "酉", "戌", "戌", "亥", "亥", "晚子",
];

const app = new App({ name: "zhiji-birth-intake", version: "2.1.0" }, {});

const state = {
  connected: false,
  canMessage: false,
  canUpdateContext: false,
  calendar: "solar" as "solar" | "lunar",
  gender: "male" as "male" | "female",
  school: "combined" as "combined" | "bazi" | "ziwei",
  city: findLocation("深圳") as CityInfo,
  customGeo: false,
  activeProvince: "广东",
};

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function updateDaySelect(preferDay?: number) {
  const y = Number(el<HTMLSelectElement>("yearSel").value) || 1995;
  const m = Number(el<HTMLSelectElement>("monthSel").value) || 8;
  const daySel = el<HTMLSelectElement>("daySel");
  const cur = preferDay ?? (Number(daySel.value) || 12);
  const maxD = state.calendar === "lunar" ? 30 : new Date(y, m, 0).getDate();
  const clamped = Math.min(cur, maxD);
  let html = "";
  for (let d = 1; d <= maxD; d++) {
    html += `<option value="${d}" ${d === clamped ? "selected" : ""}>${d}日</option>`;
  }
  daySel.innerHTML = html;
}

function updateCityHint() {
  const hint = el<HTMLSpanElement>("cityHint");
  if (state.customGeo) {
    const lng = Number(el<HTMLInputElement>("customLng").value);
    const tz = Number(el<HTMLSelectElement>("customTz").value || "8");
    hint.textContent =
      Number.isFinite(lng) && lng >= -180 && lng <= 180
        ? formatLocationOffsetHint(lng, tz, tz === 8 ? "mainland" : "overseas")
        : "请输入有效经度（-180° 至 180°）";
    return;
  }
  const c = state.city;
  hint.textContent = formatLocationOffsetHint(c.lng, c.tzOffset, c.region);
}

function selectCity(city: CityInfo, closeDrawer = true) {
  state.city = city;
  state.activeProvince = city.province;
  if (state.customGeo) setCustomGeo(false);
  el<HTMLInputElement>("citySearch").value = formatCityDisplay(city);
  updateCityHint();
  if (closeDrawer) el("cityDrawer").classList.add("hidden");
}

function setCustomGeo(on: boolean) {
  state.customGeo = on;
  el("customGeoBox").classList.toggle("hidden", !on);
  const input = el<HTMLInputElement>("citySearch");
  if (on) {
    el("cityDrawer").classList.add("hidden");
    input.value = "自定义经度坐标";
    input.disabled = true;
  } else {
    input.disabled = false;
    input.value = formatCityDisplay(state.city);
  }
  updateCityHint();
}

function renderBrowse() {
  const provCol = el("provCol");
  const cityCol = el("cityCol");
  provCol.innerHTML = LOCATION_GROUPS.map(
    (g) =>
      `<button type="button" class="prov-btn ${g.province === state.activeProvince ? "active" : ""}" data-prov="${esc(
        g.province
      )}"><span>${esc(g.province)}</span><small>${g.cities.length}</small></button>`
  ).join("");

  const grp = LOCATION_GROUPS.find((g) => g.province === state.activeProvince) ?? LOCATION_GROUPS[1];
  cityCol.innerHTML = grp.cities
    .map(
      (c) =>
        `<button type="button" class="city-btn ${c.name === state.city.name ? "active" : ""}" data-city="${esc(
          c.name
        )}"><span>${esc(c.name)}</span><small>${formatLongitudeLabel(c.lng)}</small></button>`
    )
    .join("");

  provCol.querySelectorAll<HTMLButtonElement>(".prov-btn").forEach((b) => {
    b.addEventListener("click", () => {
      state.activeProvince = b.dataset.prov ?? "直辖市";
      renderBrowse();
    });
  });
  cityCol.querySelectorAll<HTMLButtonElement>(".city-btn").forEach((b) => {
    b.addEventListener("click", () => selectCity(findLocation(b.dataset.city)));
  });
}

function renderSearch(query: string) {
  const q = query.trim().toLowerCase().replace(/市$/, "");
  const browseEl = el("browseGrid");
  const listEl = el("searchList");
  if (!q) {
    browseEl.classList.remove("hidden");
    listEl.classList.add("hidden");
    renderBrowse();
    return;
  }
  browseEl.classList.add("hidden");
  listEl.classList.remove("hidden");

  const hits = CITIES.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.province.toLowerCase().includes(q) ||
      formatCityDisplay(c).toLowerCase().includes(q)
  ).slice(0, 24);

  if (hits.length === 0) {
    listEl.innerHTML = `<div class="tiny" style="padding:14px;text-align:center">未找到“${esc(
      query.trim()
    )}”，请搜所在地级市或点右下角填经度。</div>`;
    return;
  }
  listEl.innerHTML = hits
    .map(
      (c) =>
        `<button type="button" class="search-row" data-city="${esc(c.name)}"><span>${esc(
          formatCityDisplay(c)
        )}</span><span class="tiny">${formatLongitudeLabel(c.lng)}</span></button>`
    )
    .join("");
  listEl.querySelectorAll<HTMLButtonElement>(".search-row").forEach((b) => {
    b.addEventListener("click", () => selectCity(findLocation(b.dataset.city)));
  });
}

function initSelects() {
  const curY = new Date().getFullYear();
  let yHtml = "";
  for (let y = curY; y >= 1940; y--) {
    yHtml += `<option value="${y}" ${y === 1995 ? "selected" : ""}>${y}年</option>`;
  }
  el<HTMLSelectElement>("yearSel").innerHTML = yHtml;

  let mHtml = "";
  for (let m = 1; m <= 12; m++) {
    mHtml += `<option value="${m}" ${m === 8 ? "selected" : ""}>${m}月</option>`;
  }
  el<HTMLSelectElement>("monthSel").innerHTML = mHtml;
  updateDaySelect(12);

  let hHtml = "";
  for (let h = 0; h <= 23; h++) {
    hHtml += `<option value="${h}" ${h === 9 ? "selected" : ""}>${String(h).padStart(2, "0")}时(${SHICHEN[h]})</option>`;
  }
  el<HTMLSelectElement>("hourSel").innerHTML = hHtml;

  let minHtml = "";
  for (let m = 0; m <= 59; m++) {
    minHtml += `<option value="${m}" ${m === 30 ? "selected" : ""}>${String(m).padStart(2, "0")}分</option>`;
  }
  el<HTMLSelectElement>("minSel").innerHTML = minHtml;

  el("popBar").innerHTML =
    `<span class="pop-lbl">热门</span>` +
    POPULAR_CITY_NAMES.map(
      (n) => `<button type="button" class="pop-chip" data-city="${esc(n)}">${esc(n)}</button>`
    ).join("");
  el("popBar")
    .querySelectorAll<HTMLButtonElement>(".pop-chip")
    .forEach((b) => b.addEventListener("click", () => selectCity(findLocation(b.dataset.city))));

  selectCity(state.city, true);
}

function applyPrefill(data: Record<string, unknown> | undefined) {
  if (!data) return;
  if (data.calendar === "lunar" || data.calendar === "solar") {
    state.calendar = data.calendar;
    el("calToggle")
      .querySelectorAll<HTMLButtonElement>(".seg")
      .forEach((b) => b.classList.toggle("active", b.dataset.cal === state.calendar));
    el("leapWrap").classList.toggle("hidden", state.calendar !== "lunar");
  }
  if (data.gender === "female" || data.gender === "male") {
    state.gender = data.gender;
    el("genderToggle")
      .querySelectorAll<HTMLButtonElement>(".seg")
      .forEach((b) => b.classList.toggle("active", b.dataset.gender === state.gender));
  }
  if (typeof data.year === "number") el<HTMLSelectElement>("yearSel").value = String(data.year);
  if (typeof data.month === "number") el<HTMLSelectElement>("monthSel").value = String(data.month);
  if (typeof data.day === "number") updateDaySelect(data.day);
  if (typeof data.hour === "number") el<HTMLSelectElement>("hourSel").value = String(data.hour);
  if (typeof data.minute === "number") el<HTMLSelectElement>("minSel").value = String(data.minute);
  if (typeof data.city === "string" && data.city.trim()) selectCity(findLocation(data.city), true);
  if (typeof data.question === "string" && data.question.trim()) {
    el<HTMLTextAreaElement>("questionInput").value = data.question.trim();
  }
  if (data.school === "bazi" || data.school === "ziwei" || data.school === "combined") {
    state.school = data.school;
    el("schoolToggle")
      .querySelectorAll<HTMLButtonElement>(".school-pill")
      .forEach((b) => b.classList.toggle("active", b.dataset.school === state.school));
  }
}

function buildPromptText(): string {
  const year = Number(el<HTMLSelectElement>("yearSel").value);
  const month = Number(el<HTMLSelectElement>("monthSel").value);
  const day = Number(el<HTMLSelectElement>("daySel").value);
  const isLeap = state.calendar === "lunar" && el<HTMLInputElement>("leapCheck").checked;
  const unknownTime = el<HTMLInputElement>("unknownTimeCheck").checked;
  const hour = Number(el<HTMLSelectElement>("hourSel").value);
  const minute = Number(el<HTMLSelectElement>("minSel").value);

  const calStr = state.calendar === "lunar" ? `农历${isLeap ? "闰" : ""}` : "公历";
  const timeStr = unknownTime
    ? "时辰未知（请启用三柱模式）"
    : `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const genderStr = state.gender === "female" ? "女" : "男";
  const schoolStr =
    state.school === "bazi"
      ? "纯子平八字"
      : state.school === "ziwei"
      ? "纯中州派紫微斗数"
      : "双轨合参（子平八字 × 中州派紫微）";

  let locStr = `${formatCityDisplay(state.city)}（${formatLongitudeLabel(state.city.lng)}）`;
  if (state.customGeo) {
    const cname = el<HTMLInputElement>("customName").value.trim() || "自定义地点";
    const clng = Number(el<HTMLInputElement>("customLng").value);
    const ctz = Number(el<HTMLSelectElement>("customTz").value || "8");
    if (Number.isFinite(clng) && clng >= -180 && clng <= 180) {
      locStr = `${cname}（longitude=${clng}, tzOffset=${ctz}）`;
    }
  }

  const question = el<HTMLTextAreaElement>("questionInput").value.trim();
  const lines = [
    "请先调用 cast_natal_chart 为我精准排盘，再结合我的问题查阅 LLM Wiki 原典（list_mingli_wiki_index / read_mingli_wiki_note）后作答：",
    `• 出生时间：${calStr} ${year}年${month}月${day}日 ${timeStr}`,
    `• 性别：${genderStr}`,
    `• 出生地点：${locStr}`,
    `• 分析体系：${schoolStr}`,
    question
      ? `• 我想咨询的问题：${question}`
      : "• 问题：请先简明核对我的本命核心特质与当前岁运大势，并引导我针对具体事项（事业/财运/感情/择日）继续追问。",
  ];
  return lines.join("\n");
}

function bindEvents() {
  el("calToggle")
    .querySelectorAll<HTMLButtonElement>(".seg")
    .forEach((b) =>
      b.addEventListener("click", () => {
        state.calendar = (b.dataset.cal as "solar" | "lunar") ?? "solar";
        el("calToggle")
          .querySelectorAll(".seg")
          .forEach((x) => x.classList.toggle("active", x === b));
        el("leapWrap").classList.toggle("hidden", state.calendar !== "lunar");
        updateDaySelect();
      })
    );

  el("genderToggle")
    .querySelectorAll<HTMLButtonElement>(".seg")
    .forEach((b) =>
      b.addEventListener("click", () => {
        state.gender = (b.dataset.gender as "male" | "female") ?? "male";
        el("genderToggle")
          .querySelectorAll(".seg")
          .forEach((x) => x.classList.toggle("active", x === b));
      })
    );

  el("yearSel").addEventListener("change", () => updateDaySelect());
  el("monthSel").addEventListener("change", () => updateDaySelect());

  el<HTMLInputElement>("unknownTimeCheck").addEventListener("change", (e) => {
    const off = (e.target as HTMLInputElement).checked;
    el<HTMLSelectElement>("hourSel").disabled = off;
    el<HTMLSelectElement>("minSel").disabled = off;
  });

  const citySearch = el<HTMLInputElement>("citySearch");
  citySearch.addEventListener("focus", () => {
    if (state.customGeo) return;
    el("cityDrawer").classList.remove("hidden");
    renderSearch("");
    citySearch.select();
  });
  citySearch.addEventListener("input", () => {
    el("cityDrawer").classList.remove("hidden");
    renderSearch(citySearch.value);
  });
  el("cityToggleBtn").addEventListener("click", () => {
    if (state.customGeo) return;
    const d = el("cityDrawer");
    const open = d.classList.contains("hidden");
    d.classList.toggle("hidden", !open);
    if (open) renderSearch("");
  });
  el("customGeoBtn").addEventListener("click", () => setCustomGeo(true));
  el("backToCityBtn").addEventListener("click", () => setCustomGeo(false));
  el("customLng").addEventListener("input", updateCityHint);
  el("customTz").addEventListener("change", updateCityHint);

  el("qChips")
    .querySelectorAll<HTMLButtonElement>(".chip")
    .forEach((c) =>
      c.addEventListener("click", () => {
        const ta = el<HTMLTextAreaElement>("questionInput");
        ta.value = c.textContent?.trim() ?? "";
        ta.focus();
      })
    );

  el("schoolToggle")
    .querySelectorAll<HTMLButtonElement>(".school-pill")
    .forEach((b) =>
      b.addEventListener("click", () => {
        state.school = (b.dataset.school as "combined" | "bazi" | "ziwei") ?? "combined";
        el("schoolToggle")
          .querySelectorAll(".school-pill")
          .forEach((x) => x.classList.toggle("active", x === b));
      })
    );

  el<HTMLFormElement>("intakeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = el<HTMLButtonElement>("submitBtn");
    const status = el("statusBox");
    const promptText = buildPromptText();

    btn.disabled = true;
    try {
      if (state.connected && state.canMessage) {
        await app.sendMessage({
          role: "user",
          content: [{ type: "text", text: promptText }],
        });
        status.innerHTML = `<strong>✓ 已发送给 AI</strong>：正在调用知机排盘引擎与 LLM Wiki 典籍库为你深度推演…`;
        status.classList.remove("hidden");
        return;
      }
      if (state.connected && state.canUpdateContext) {
        await app.updateModelContext({
          content: [{ type: "text", text: promptText }],
        });
      }
      // Graceful clipboard fallback for hosts without sendMessage
      let copied = false;
      try {
        await navigator.clipboard.writeText(promptText);
        copied = true;
      } catch {
        copied = false;
      }
      status.innerHTML = `<strong>${
        copied ? "✓ 已复制生辰与提问内容" : "请复制下方内容发送到对话框"
      }</strong>（当前对话框暂不支持卡片直发消息，直接粘贴发送即可触发排盘与原典推演）：<pre>${esc(
        promptText
      )}</pre>`;
      status.classList.remove("hidden");
    } catch {
      status.innerHTML = `<strong>请复制下方内容发送到对话框即可触发排盘与原典推演：</strong><pre>${esc(
        promptText
      )}</pre>`;
      status.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  });
}

async function boot() {
  initSelects();
  bindEvents();

  app.ontoolinput = ({ arguments: args }) => {
    applyPrefill(args as Record<string, unknown> | undefined);
  };
  app.ontoolresult = (res) => {
    applyPrefill(res.structuredContent as Record<string, unknown> | undefined);
  };

  if (window.parent !== window) {
    try {
      await Promise.race([
        app.connect(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500)),
      ]);
      state.connected = true;
      const caps = app.getHostCapabilities() as Record<string, unknown> | undefined;
      state.canMessage = Boolean(caps?.message);
      state.canUpdateContext = Boolean(caps?.updateModelContext);
    } catch {
      state.connected = false;
    }
  }
}

boot();
