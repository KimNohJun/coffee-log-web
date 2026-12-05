import { roastDay, today } from "./dates.mjs";
import { accessJournal, backupFrom, brewers, gaugeLabels, makeBean, makeBrew, mergeBackup, newId, outcomes, roastLevels } from "./data.mjs";

import { aiPrompt, clicksText, filterRecipes, grindBasis, parseAiRanking, rankRecipes, recipes, serveLabels, serveOf, variantFilters, variantLabel } from "./recipes.mjs";
import { loadUnspecialty } from "./unspecialty.mjs";

const byId = (id) => document.getElementById(id);
const beanForm = byId("bean-form");
const brewForm = byId("brew-form");
const beanSelect = byId("bean-select");
const brewDate = byId("brew-date");
const brewDetails = byId("brew-details");
const backupFile = byId("backup-file");
const deleteDialog = byId("delete-dialog");
const tabs = [...document.querySelectorAll(".tabs button")];
const screens = ["home", "recommendations", "record", "beans", "bean-new", "history", "settings"];
const headings = {
  home: "home-title", recommendations: "recommend-title",
  record: "record-title", beans: "beans-title", "bean-new": "bean-new-title",
  history: "history-title", settings: "settings-title",
};
const metrics = [
  { key: "coffee", label: "원두 (g)", min: 0.1, max: 1000, step: 0.1, change: 0.5 },
  { key: "water", label: "물 (g)", min: 0.1, max: 10000, step: 0.1, change: 5 },
  { key: "clicks", label: "C40 클릭", min: 0, max: 300, step: 1, change: 1 },
  { key: "temperature", label: "온도 (°C)", min: 0, max: 100, step: 0.1, change: 1 },
  { key: "duration", label: "총 시간 (분:초)", min: 0, max: 59999, change: 5 },
];
const storageError = "브라우저 저장 공간에 접근할 수 없어요. 저장 공간과 Safari 설정을 확인해 주세요.";
let journal;
let rankNotes = new Map();
let catalogBeans = [];
let activeScreen = "home";
// 탭마다 마지막으로 보던 화면과 스크롤 위치. 다른 탭에 다녀와도 이어서 본다.
const lastScreens = {};
const scrollPositions = {};
let registrationOrigin = "beans";
let selectedRecipe;
let historyBeanId;
let editing;
let pendingDelete;
let busy = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, className, onClick) {
  const control = element("button", text, className);
  control.type = "button";
  control.addEventListener("click", onClick);
  return control;
}

function message(text = "", error = false) {
  const status = byId("status");
  status.textContent = text;
  status.classList.toggle("error", error);
  if (error && !deleteDialog.open) status.scrollIntoView({ block: "nearest" });
}

function report(error) {
  message(error instanceof Error && !(error instanceof DOMException) ? error.message : storageError, true);
}

function setBusy(value) {
  busy = value;
  for (const control of document.querySelectorAll('button[type="submit"], #confirm-delete, #export, #import')) {
    control.disabled = value;
  }
}

function show(screen, focus = true, restoreScroll = false) {
  scrollPositions[activeScreen] = window.scrollY;
  activeScreen = screen;
  const hasBeans = journal.beans.length > 0;
  for (const id of screens) byId(id).hidden = id !== screen;
  byId("dock").hidden = false;
  byId("record-actions").hidden = screen !== "record";
  byId("cancel-edit").hidden = !editing;
  byId("restore-first").hidden = hasBeans;
  byId("back-to-register").hidden = hasBeans;
  document.body.dataset.screen = screen;
  let currentTab = screen;
  if (["record", "recommendations"].includes(screen)) currentTab = "home";
  if (["bean-new", "history"].includes(screen)) currentTab = "beans";
  lastScreens[currentTab] = screen;
  for (const tab of tabs) {
    if (tab.dataset.screen === currentTab) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  if (screen === "beans") renderBeans();
  if (screen === "history") renderHistory();
  if (screen === "settings") byId("backup-count").textContent = `원두 ${journal.beans.length}종 · 브루 ${journal.brews.length}잔`;
  window.scrollTo(0, restoreScroll ? scrollPositions[screen] ?? 0 : 0);
  if (focus) byId(headings[screen]).focus({ preventScroll: true });
}

function refreshBeanOptions(selected) {
  beanSelect.replaceChildren(...[...journal.beans].reverse().map((bean) => new Option(bean.name, bean.id)));
  beanSelect.value = selected || journal.brews.at(-1)?.beanId || journal.beans.at(-1)?.id || "";
  beanSelect.disabled = journal.beans.length === 0;
  beanSelect.hidden = beanSelect.disabled;
  byId("choose-first-bean").hidden = !beanSelect.disabled;
  byId("save-brew").textContent = editing ? "변경 저장" : beanSelect.disabled ? "원두 등록 후 저장" : "브루 저장";
}

function displayDate(date) {
  return date.replaceAll("-", ".");
}

function updateDay() {
  const bean = journal.beans.find((item) => item.id === beanSelect.value);
  const date = brewDate.value;
  const day = bean ? roastDay(bean.roastDate, date) : null;
  const invalid = Boolean(date && bean && day === null);
  brewDate.min = bean?.roastDate ?? "";
  brewDate.setCustomValidity(invalid ? "추출일은 로스팅일과 같거나 이후여야 해요." : "");
  if (invalid) brewDate.setAttribute("aria-describedby", "date-error");
  else brewDate.removeAttribute("aria-describedby");
  byId("date-error").hidden = !invalid;
  byId("chosen-bean").textContent = bean?.name ?? "원두를 등록하면 일차가 표시돼요";
  byId("roast-day").textContent = day === null ? "D+—" : `D+${day}`;
}

function measurements(record) {
  const values = [];
  if (record.coffee > 0 && record.water > 0) values.push(`1:${Number((record.water / record.coffee).toFixed(1))}`);
  if (record.clicks !== null) values.push(`C40 ${record.clicks}클릭`);
  if (record.temperature !== null) values.push(`${record.temperature}°C`);
  if (record.duration) values.push(record.duration);
  return values;
}

function updateFormDisplay() {
  const field = (name) => brewForm.elements.namedItem(name).value;
  const rating = Number(field("rating"));
  for (const label of byId("stars").children) {
    label.classList.toggle("filled", Number(label.firstElementChild.value) <= rating);
  }
  const summary = measurements({
    coffee: field("coffee") === "" ? null : Number(field("coffee")),
    water: field("water") === "" ? null : Number(field("water")),
    clicks: field("clicks") === "" ? null : Number(field("clicks")),
    temperature: field("temperature") === "" ? null : Number(field("temperature")),
    duration: field("duration"),
  });
  byId("setup-summary").textContent = summary.join(" · ") || "의도 · 드리퍼 · 추출 수치";
}

function loadSetup(beanId) {
  const previous = [...journal.brews].reverse().filter((brew) => brew.beanId === beanId)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  for (const key of ["brewer", "recipe", ...metrics.map((metric) => metric.key)]) {
    brewForm.elements.namedItem(key).value = previous?.[key] ?? "";
  }
  byId("other-brewer").hidden = previous?.brewer !== "기타";
}

function prepareBrew(beanId, brew = null, preset = undefined) {
  editing = brew;
  selectedRecipe = preset;
  brewForm.reset();
  refreshBeanOptions(beanId);
  brewDate.value = brew?.date ?? today();
  brewDetails.open = true;
  byId("record-title").textContent = brew ? "브루 수정" : "레시피 기록하기";
  byId("record-back").textContent = brew ? "← 원두별 기록" : preset ? "← 추천 레시피" : "← 처음으로";
  if (brew) {
    for (const key of ["intention", "brewer", "recipe", "rating", "taste", "outcome", "next", ...metrics.map((metric) => metric.key)]) {
      brewForm.elements.namedItem(key).value = brew[key] ?? "";
    }
    byId("other-brewer").hidden = brew.brewer !== "기타";
  } else if (preset) {
    for (const key of ["brewer", "recipe", "intention", "coffee", "water", "temperature"]) {
      brewForm.elements.namedItem(key).value = preset[key] ?? "";
    }
    // 추천 범위의 가운데 값으로 시작하고, 실제로 쓴 값으로 고쳐 저장한다.
    brewForm.elements.namedItem("clicks").value = preset.c40 ? Math.round((preset.c40[0] + preset.c40[1]) / 2) : "";
    byId("other-brewer").hidden = true;
  } else {
    loadSetup(beanSelect.value);
  }
  byId("recipe-guide").hidden = !preset;
  byId("guide-orientation").textContent = [preset && variantLabel(preset), preset?.ice && serveLabels.iced]
    .filter(Boolean).join(" · ");
  byId("inverted-note").hidden = preset?.orientation !== "inverted";
  byId("clicks-hint").textContent = preset?.c40 ? ` · 추천 ${clicksText(preset).replace("C40 ", "")}` : "";
  byId("recipe-grind").hidden = !preset?.c40;
  if (preset?.c40) {
    byId("recipe-grind").textContent = `추천 분쇄: ${clicksText(preset)} (${grindBasis[preset.grind.basis]}` +
      (preset.grind.original && preset.grind.original !== "원문 없음" ? ` · 원문: ${preset.grind.original})` : ")");
  }
  byId("recipe-steps").replaceChildren(...(preset?.steps ?? []).map((step) => element("li", step)));
  if (preset) byId("recipe-source").href = preset.source;
  updateDay();
  updateFormDisplay();
}

function changeMetric(input, metric, direction) {
  if (metric.key === "duration") {
    const [minutes, seconds] = input.value.split(":").map(Number);
    const total = /^\d{1,3}:[0-5]\d$/.test(input.value) ? minutes * 60 + seconds : 0;
    const next = Math.min(metric.max, Math.max(metric.min, total + direction * metric.change));
    input.value = `${Math.floor(next / 60)}:${String(next % 60).padStart(2, "0")}`;
  } else {
    const current = input.value === "" ? 0 : Number(input.value);
    const next = Math.min(metric.max, Math.max(metric.min, current + direction * metric.change));
    input.value = Number(next.toFixed(1));
  }
  updateFormDisplay();
}

for (const metric of metrics) {
  const row = element("div", undefined, "metric-row");
  const label = element("label", metric.label);
  label.htmlFor = metric.key;
  if (metric.key === "clicks") {
    const hint = element("span", "", "hint");
    hint.id = "clicks-hint";
    label.append(hint);
  }
  const controls = element("div", undefined, "stepper");
  const input = document.createElement("input");
  input.id = metric.key;
  input.name = metric.key;
  if (metric.key === "duration") {
    input.pattern = "[0-9]{1,3}:[0-5][0-9]";
    input.maxLength = 6;
    input.placeholder = "2:30";
  } else {
    input.type = "number";
    input.inputMode = metric.step === 1 ? "numeric" : "decimal";
    input.min = metric.min;
    input.max = metric.max;
    input.step = metric.step;
    input.placeholder = "—";
  }
  const minus = button("−", "step", () => changeMetric(input, metric, -1));
  const plus = button("+", "step", () => changeMetric(input, metric, 1));
  minus.setAttribute("aria-label", metric.label + " 줄이기");
  plus.setAttribute("aria-label", metric.label + " 늘리기");
  controls.append(minus, input, plus);
  row.append(label, controls);
  byId("metrics").append(row);
}

function openRegistration(origin) {
  registrationOrigin = origin;
  beanForm.reset();
  byId("roast-date").max = today();
  message();
  show("bean-new");
}

function openBrew(beanId, brew, preset) {
  message();
  prepareBrew(beanId, brew, preset);
  show("record");
}

function recipeItem(preset) {
  const row = element("li");
  const pick = button(undefined, "recipe-pick", () => openBrew(undefined, undefined, preset));
  const content = element("span", undefined, "recipe-content");
  const facts = [preset.orientation ? variantLabel(preset) : preset.base ? `${preset.brewer} + ${variantLabel(preset)}` : preset.brewer,
    serveOf(preset) === "iced" && serveLabels.iced,
    `${preset.coffee}g / ${preset.water}g` + (preset.ice ? ` + 얼음 ${preset.ice}g` : "")].filter(Boolean);
  if (preset.temperature) facts.push(`${preset.temperature}°C`);
  if (preset.c40) facts.push(clicksText(preset));
  if (rankNotes.has(preset)) facts.unshift(rankNotes.get(preset).place);
  content.append(
    element("span", facts.join(" · "), "recipe-facts"),
    element("strong", preset.recipe),
    element("span", preset.feature),
    element("span", preset.intention, "recipe-intention"),
  );
  if (rankNotes.get(preset)?.reason) content.append(element("span", rankNotes.get(preset).reason, "hint"));
  const arrow = element("span", "↗", "route-arrow");
  arrow.setAttribute("aria-hidden", "true");
  pick.append(content, arrow);
  row.append(pick);
  return row;
}

function recipeGroup(label, matches) {
  const list = element("ul", undefined, "recipe-list");
  list.append(...matches.map(recipeItem));
  if (!label) return list;

  const group = element("div", undefined, "recipe-group");
  const header = element("div", undefined, "recipe-group-heading");
  header.append(element("h2", label), element("span", `${matches.length}개`, "hint"));
  group.append(header, list);
  return group;
}

function renderRecipes() {
  const brewer = checkedValue("recipe-filter");
  const sub = variantFilters[brewer];
  for (const [key, filter] of Object.entries(variantFilters)) byId(`${filter.key}-filters`).hidden = key !== brewer;
  const variant = sub ? checkedValue(`${sub.key}-filter`) : "";
  const serve = checkedValue("serve-filter");
  const matching = filterRecipes(brewer, variant, serve);
  // "전체"로 둔 필터는 그룹 제목으로 펼친다 (예: 하리오 V60 · 아이스, 정방향 · 핫, 스위치 베이스 · 핫).
  const brewerKeys = brewer ? [brewer] : brewers;
  const variantKeys = sub && !variant ? Object.keys(sub.labels) : [variant];
  const serveKeys = serve ? [serve] : Object.keys(serveLabels);
  let groups = brewerKeys.flatMap((b) => variantKeys.flatMap((o) => serveKeys.map((s) => [
    [!brewer && b, !variant && sub?.labels[o], !serve && serveLabels[s]].filter(Boolean).join(" · "),
    filterRecipes(b, o, s),
  ])));
  rankNotes = new Map();
  const bean = journal?.beans.find((item) => item.id === byId("rank-bean").value);
  byId("rank-tools").hidden = !bean;
  if (bean) {
    const ranked = rankRecipes(bean, matching);
    const aiOrder = aiRanking(bean.id).map((number) => recipes[number - 1]).filter((recipe) => matching.includes(recipe));
    const order = [...aiOrder, ...ranked.map((item) => item.recipe).filter((recipe) => !aiOrder.includes(recipe))];
    for (const [position, recipe] of order.entries()) {
      const reason = aiOrder.includes(recipe) ? "구독 AI 추천" : ranked.find((item) => item.recipe === recipe).reasons.join(" · ");
      rankNotes.set(recipe, { place: `${position + 1}위`, reason });
    }
    groups = [[aiOrder.length ? "AI 순위" : "내 원두 추천 순위", order]];
    const profile = [roastLevels[bean.roastLevel], ...Object.entries(gaugeLabels)
      .filter(([key]) => bean[key]).map(([key, label]) => `${label} ${bean[key]}/5`)].filter(Boolean);
    byId("rank-hint").textContent = profile.length ? `${bean.name} · ${profile.join(" · ")}`
      : "이 원두에는 맛 프로필이 없어 순위가 기본 순서에 가까워요. 새 원두를 등록할 때 언스페셜티에서 불러오거나 맛 프로필을 넣어 주세요.";
  }
  byId("recipe-list").replaceChildren(...groups.filter(([, matches]) => matches.length)
    .map(([label, matches]) => recipeGroup(label, matches)));
  byId("recipe-count").textContent = `레시피 ${matching.length}개`;
}

const checkedValue = (id) => byId(id).querySelector("input:checked")?.value ?? "";

function mountRecipeFilter(id, options) {
  const filter = byId(id);
  for (const [value, title] of options) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = id;
    input.value = value;
    input.checked = value === "";
    label.append(input, element("span", title));
    filter.append(label);
  }
  filter.addEventListener("change", renderRecipes);
}

function mountRecipes() {
  const available = new Set(recipes.map((recipe) => recipe.brewer));
  const options = brewers.filter((brewer) => available.has(brewer))
    .map((brewer) => [brewer, brewer.replace("하리오 ", "")]);
  mountRecipeFilter("recipe-filter", [["", "전체"], ...options]);
  for (const { key, labels } of Object.values(variantFilters)) mountRecipeFilter(`${key}-filter`, [["", "전체"], ...Object.entries(labels)]);
  mountRecipeFilter("serve-filter", [["", "전체"], ...Object.entries(serveLabels)]);
  byId("rank-bean").addEventListener("change", renderRecipes);
  renderRecipes();
}

const aiKey = (beanId) => "ai-rank:" + beanId;

function aiRanking(beanId) {
  try {
    return JSON.parse(localStorage.getItem(aiKey(beanId)) ?? "[]");
  } catch {
    return [];
  }
}

function refreshRankBeans() {
  const select = byId("rank-bean");
  const selected = select.value;
  select.replaceChildren(new Option("원두 선택 안 함", ""),
    ...[...journal.beans].reverse().map((bean) => new Option(bean.name, bean.id)));
  select.value = journal.beans.some((bean) => bean.id === selected) ? selected : "";
  renderRecipes();
}

function currentMatches() {
  const brewer = checkedValue("recipe-filter");
  const sub = variantFilters[brewer];
  return filterRecipes(brewer, sub ? checkedValue(`${sub.key}-filter`) : "", checkedValue("serve-filter"));
}

byId("ask-ai").addEventListener("click", async () => {
  const bean = journal.beans.find((item) => item.id === byId("rank-bean").value);
  if (!bean) return;
  const text = aiPrompt(bean, currentMatches());
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // 공유 시트만으로도 보낼 수 있다.
  }
  if (navigator.share) {
    try {
      await navigator.share({ text });
      message("AI 앱에서 답을 받은 뒤 마지막 '순위:' 줄을 붙여 넣어 주세요.");
    } catch (error) {
      if (error.name !== "AbortError") report(error);
    }
  } else {
    message("질문을 복사했어요. ChatGPT·Gemini·Claude 앱에 붙여 넣고, 답의 마지막 '순위:' 줄을 여기에 붙여 넣어 주세요.");
  }
});

byId("apply-ai").addEventListener("click", () => {
  const beanId = byId("rank-bean").value;
  const numbers = parseAiRanking(byId("ai-answer").value);
  if (!beanId || !numbers.length) {
    message("'순위: 12, 3, 40' 형식의 줄을 찾지 못했어요.", true);
    return;
  }
  localStorage.setItem(aiKey(beanId), JSON.stringify(numbers));
  byId("ai-answer").value = "";
  message(`AI 순위 ${numbers.length}개를 적용했어요.`);
  renderRecipes();
});

byId("clear-ai").addEventListener("click", () => {
  localStorage.removeItem(aiKey(byId("rank-bean").value));
  message("규칙 순위로 되돌렸어요.");
  renderRecipes();
});

for (const select of document.querySelectorAll(".gauge-fields select")) {
  select.append(new Option("모름", ""), ...[1, 2, 3, 4, 5].map((value) => new Option(`${value}`, `${value}`)));
}

byId("load-catalog").addEventListener("click", async () => {
  const select = byId("catalog-bean");
  message("판매 중인 원두 목록을 불러오는 중이에요.");
  try {
    catalogBeans = await loadUnspecialty();
    select.replaceChildren(new Option("원두를 고르세요", ""),
      ...catalogBeans.map((bean, index) => new Option(`${bean.roaster} · ${bean.name}`, `${index}`)));
    select.hidden = false;
    select.focus();
    message(`지금 판매 중인 원두 ${catalogBeans.length}개를 불러왔어요.`);
  } catch {
    message("언스페셜티 원두 목록을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.", true);
  }
});

byId("catalog-bean").addEventListener("change", (event) => {
  const bean = catalogBeans[event.target.value];
  if (!bean) return;
  for (const [key, value] of Object.entries(bean)) {
    const field = beanForm.elements.namedItem(key);
    if (field) field.value = value ?? "";
  }
  for (const key of Object.keys(gaugeLabels)) {
    if (!(key in bean)) beanForm.elements.namedItem(key).value = "";
  }
  byId("profile-details").open = true;
  message(`${bean.name} 정보를 채웠어요. 로스팅일을 넣고 저장해 주세요.`);
});

function renderBeans() {
  const counts = new Map();
  for (const brew of journal.brews) counts.set(brew.beanId, (counts.get(brew.beanId) ?? 0) + 1);
  const cards = [...journal.beans].reverse().map((bean) => {
    const card = button(undefined, "bean-card", () => {
      historyBeanId = bean.id;
      message();
      show("history");
    });
    const labels = element("span", undefined, "bean-card-name");
    labels.append(element("strong", bean.name));
    labels.append(element("span", [bean.roaster, "로스팅 " + displayDate(bean.roastDate), bean.weight && `${bean.weight}g`].filter(Boolean).join(" · "), "hint"));
    const count = element("span", `${counts.get(bean.id) ?? 0}잔`, "bean-count");
    card.append(labels, count);
    return card;
  });
  byId("bean-list").replaceChildren(...cards);
}

function brewEntry(brew) {
  const card = element("li", undefined, "sheet brew-card");
  const header = element("div", undefined, "brew-card-heading");
  const date = element("time", displayDate(brew.date));
  date.dateTime = brew.date;
  header.append(element("strong", `D+${brew.day}`, "day-chip"), date);
  if (brew.rating !== null) header.append(element("span", `★ ${brew.rating}/5`, "brew-rating"));
  card.append(header);

  const setup = [brew.brewer, brew.recipe].filter(Boolean).join(" · ");
  const values = measurements(brew);
  if (brew.water !== null) values.unshift(`물 ${brew.water}g`);
  if (brew.coffee !== null) values.unshift(`원두 ${brew.coffee}g`);
  if (setup) card.append(element("h2", setup));
  if (values.length) card.append(element("p", values.join(" · "), "hint"));
  if (brew.intention) card.append(element("p", `의도 · ${brew.intention}`));
  if (brew.taste) card.append(element("p", brew.taste, "brew-note"));
  if (brew.outcome) card.append(element("p", `의도대로? ${outcomes[brew.outcome]}`, "hint"));
  if (brew.next) card.append(element("p", `다음엔? ${brew.next}`));

  const actions = element("div", undefined, "brew-card-actions");
  const edit = button("수정", "secondary", () => openBrew(brew.beanId, brew));
  const remove = button("삭제", "plain danger-text", () => {
    pendingDelete = brew;
    byId("delete-detail").textContent = `${byId("history-title").textContent} · D+${brew.day} · ${displayDate(brew.date)}`;
    deleteDialog.showModal();
  });
  edit.setAttribute("aria-label", `D+${brew.day} 브루 수정`);
  remove.setAttribute("aria-label", `D+${brew.day} 브루 삭제`);
  actions.append(edit, remove);
  card.append(actions);
  return card;
}

function renderHistory() {
  const bean = journal.beans.find((item) => item.id === historyBeanId);
  byId("history-title").textContent = bean.name;
  byId("history-meta").textContent = [bean.roaster, "로스팅 " + displayDate(bean.roastDate), bean.origin, bean.tastingNotes, bean.shop]
    .filter(Boolean).join(" · ");
  const brews = journal.brews.filter((brew) => brew.beanId === bean.id).sort((a, b) => a.day - b.day);
  const entries = brews.length ? brews.map(brewEntry) : [element("li", "아직 브루 기록이 없어요.", "empty-card")];
  byId("brew-list").replaceChildren(...entries);
}

function currentBrewIndex(current, original) {
  const index = current.brews.findIndex((brew) => brew.id === original.id);
  if (index < 0 || JSON.stringify(current.brews[index]) !== JSON.stringify(original)) {
    throw new Error("다른 화면에서 이 기록이 바뀌었어요. 목록에서 다시 열어 주세요.");
  }
  return index;
}

beanForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;

  setBusy(true);
  try {
    const bean = makeBean({ ...Object.fromEntries(new FormData(beanForm)), id: newId() });
    if (bean.roastDate > today()) throw new Error("로스팅일은 오늘과 같거나 이전이어야 해요.");
    journal = await accessJournal((current) => ({ ...current, beans: [...current.beans, bean] }));
    if (registrationOrigin === "record") {
      refreshBeanOptions(bean.id);
      updateDay();
      show("record");
    } else {
      show("beans");
    }
    message(`${bean.name} 원두를 등록했어요.`);
  } catch (error) {
    report(error);
  } finally {
    setBusy(false);
  }
});

brewForm.addEventListener("invalid", (event) => {
  if (brewDetails.contains(event.target)) brewDetails.open = true;
}, true);
brewForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  if (!journal.beans.length) {
    openRegistration("record");
    return;
  }

  const values = Object.fromEntries(new FormData(brewForm));
  for (const key of ["coffee", "water", "clicks", "temperature", "rating"]) {
    values[key] = values[key] ? Number(values[key]) : null;
  }

  setBusy(true);
  const original = editing;
  const id = original?.id ?? newId();
  try {
    journal = await accessJournal((current) => {
      const beans = new Map(current.beans.map((bean) => [bean.id, bean]));
      const brew = makeBrew({ ...values, id }, beans);
      const brews = [...current.brews];
      if (original) brews[currentBrewIndex(current, original)] = brew;
      else brews.push(brew);
      return { ...current, brews };
    });
    const saved = journal.brews.find((brew) => brew.id === id);
    prepareBrew(saved.beanId);
    if (original) historyBeanId = saved.beanId;
    show(original ? "history" : "home");
    message(original ? `D+${saved.day} 브루를 수정했어요.` : `D+${saved.day} 브루를 저장했어요.`);
  } catch (error) {
    report(error);
  } finally {
    setBusy(false);
  }
});

byId("confirm-delete").addEventListener("click", async () => {
  if (busy || !pendingDelete) return;
  const original = pendingDelete;
  setBusy(true);
  try {
    journal = await accessJournal((current) => {
      const index = currentBrewIndex(current, original);
      return { ...current, brews: current.brews.filter((_, position) => position !== index) };
    });
    if (!editing) prepareBrew(beanSelect.value);
    if (deleteDialog.open) deleteDialog.close();
    show("history");
    message(`D+${original.day} 브루를 삭제했어요.`);
  } catch (error) {
    if (deleteDialog.open) deleteDialog.close();
    report(error);
  } finally {
    setBusy(false);
  }
});

byId("cancel-delete").addEventListener("click", () => {
  if (!busy) deleteDialog.close();
});
deleteDialog.addEventListener("cancel", (event) => {
  if (busy) event.preventDefault();
});
deleteDialog.addEventListener("close", () => {
  if (!deleteDialog.open) pendingDelete = undefined;
});

byId("start-manual").addEventListener("click", () => {
  if (selectedRecipe || editing) openBrew();
  else {
    message();
    show("record");
  }
});
byId("start-recommendations").addEventListener("click", () => { message(); refreshRankBeans(); show("recommendations"); });
byId("recipes-home").addEventListener("click", () => { message(); show("home"); });
byId("record-back").addEventListener("click", () => {
  if (editing) byId("cancel-edit").click();
  else show(selectedRecipe ? "recommendations" : "home", true, true);
});
byId("jump-to-tasting").addEventListener("click", () => {
  const heading = byId("tasting-heading");
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: "start" });
});
byId("choose-first-bean").addEventListener("click", () => openRegistration("record"));
byId("register-bean").addEventListener("click", () => openRegistration("beans"));
byId("cancel-bean").addEventListener("click", () => { message(); show(registrationOrigin, true, true); });
byId("restore-first").addEventListener("click", () => { message(); show("settings"); });
byId("back-to-register").addEventListener("click", () => { message(); show("bean-new"); });
byId("back-to-beans").addEventListener("click", () => { message(); show("beans", true, true); });
byId("record-this-bean").addEventListener("click", () => openBrew(historyBeanId));
byId("cancel-edit").addEventListener("click", () => {
  historyBeanId = editing.beanId;
  prepareBrew();
  message();
  show("history", true, true);
});
for (const tab of tabs) tab.addEventListener("click", () => {
  if (busy || tab.dataset.screen === activeScreen) return;
  message();
  // 지금 탭을 다시 누르면 그 탭의 첫 화면으로, 다른 탭을 누르면 그 탭에서 보던 화면으로 간다.
  const current = tab.getAttribute("aria-current") === "page";
  const screen = current ? tab.dataset.screen : lastScreens[tab.dataset.screen] ?? tab.dataset.screen;
  show(screen, true, !current);
});
beanSelect.addEventListener("change", () => {
  if (!editing && !selectedRecipe) loadSetup(beanSelect.value);
  updateDay();
  updateFormDisplay();
  message();
});
brewDate.addEventListener("input", updateDay);
brewForm.addEventListener("input", updateFormDisplay);

byId("export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(journal, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `coffee-log-${today()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  message(`원두 ${journal.beans.length}종과 브루 ${journal.brews.length}잔을 내보냈어요.`);
});

byId("import").addEventListener("click", () => backupFile.click());
backupFile.addEventListener("change", async () => {
  const file = backupFile.files[0];
  backupFile.value = "";
  if (!file || busy) return;

  setBusy(true);
  try {
    let raw;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      throw new Error("JSON 파일을 읽을 수 없어요.");
    }
    const backup = backupFrom(raw);
    let counts;
    journal = await accessJournal((current) => {
      const merged = mergeBackup(current, backup);
      counts = {
        beans: merged.beans.length - current.beans.length,
        brews: merged.brews.length - current.brews.length,
        changed: JSON.stringify(merged) !== JSON.stringify(current),
      };
      return merged;
    });
    refreshBeanOptions(beanSelect.value);
    updateDay();
    show("settings");
    message(counts.beans || counts.brews ? `원두 ${counts.beans}종과 브루 ${counts.brews}잔을 가져왔어요.`
      : counts.changed ? "브루에 의도 결과를 추가했어요." : "가져올 새 기록이 없어요.");
  } catch (error) {
    report(error);
  } finally {
    setBusy(false);
  }
});

try {
  journal = await accessJournal();
  mountRecipes();
  prepareBrew();
  show("home", false);
} catch {
  message(storageError, true);
}

if ("serviceWorker" in navigator) {
  // 홈 화면 앱·열어 둔 탭은 다시 열지 않으면 예전 코드로 돈다. 앞으로 올 때 새 버전을 확인하고,
  // 새 버전이 자리를 잡으면 입력 중인 화면이 아닐 때만 새로고침한다.
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    if (["record", "bean-new"].includes(activeScreen)) message("새 버전이 준비됐어요. 앱을 다시 열면 적용돼요.");
    else location.reload();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") navigator.serviceWorker.getRegistration().then((registration) => registration?.update());
  });
  navigator.serviceWorker.register("./sw.js").catch(() => {
    message("오프라인 준비에 실패했어요. 온라인에서는 계속 사용할 수 있어요.", true);
  });
}
