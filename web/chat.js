import { setBossPose } from "./boss-reactions.js";

const byId = id => document.getElementById(id);
const layout = byId("layout");
const office = byId("office");
const panelScrim = byId("panel-scrim");
const narrow = matchMedia("(max-width: 1050px)");
const panels = Object.fromEntries(["sessions", "history"].map(name => [name, {
  body: byId(name + "-panel"),
  toggle: byId(name + "-toggle"),
  desktopOpen: true,
}]));
let drawer = null;
let drawerTrigger = null;

function syncPanels() {
  for (const [name, panel] of Object.entries(panels)) {
    const open = narrow.matches ? drawer === name : panel.desktopOpen;
    layout.classList.toggle(name + "-open", open);
    panel.body.inert = !open;
    panel.toggle.setAttribute("aria-expanded", String(open));
  }
  layout.classList.toggle("drawer-open", narrow.matches && drawer !== null);
  office.inert = narrow.matches && drawer !== null;
}

function openPanel(name, open, trigger = panels[name].toggle) {
  const panel = panels[name];
  const wasClosed = panel.body.inert;
  if (narrow.matches) {
    if (open) drawerTrigger = trigger;
    drawer = open ? name : null;
  } else panel.desktopOpen = open;
  syncPanels();
  if (open) {
    if (wasClosed && name === "history") messages.scrollTop = messages.scrollHeight;
    panel.toggle.focus({ preventScroll: true });
  } else {
    (narrow.matches && drawerTrigger?.isConnected ? drawerTrigger : panel.toggle).focus();
    drawerTrigger = null;
  }
}

for (const [name, panel] of Object.entries(panels)) {
  panel.toggle.addEventListener("click", () => openPanel(name, panel.body.inert));
}
panelScrim.addEventListener("click", () => {
  if (drawer) openPanel(drawer, false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && drawer && !byId("manage-dialog").open) openPanel(drawer, false);
});
narrow.addEventListener("change", () => {
  const focusedPanel = Object.keys(panels).find(name => panels[name].body.contains(document.activeElement));
  drawer = null;
  drawerTrigger = null;
  syncPanels();
  if (focusedPanel && panels[focusedPanel].body.inert) panels[focusedPanel].toggle.focus();
});
syncPanels();

const resizer = byId("history-resizer");
const preferredWidths = { desktop: undefined, drawer: undefined };
let historyDrag;
for (const mode of Object.keys(preferredWidths)) {
  try {
    preferredWidths[mode] = Number(localStorage.getItem("beoreok-history-width-" + mode)) || undefined;
  } catch {
    // The current width can still be adjusted when browser storage is blocked.
  }
}

function historyDimensions() {
  const mode = narrow.matches ? "drawer" : "desktop";
  const min = mode === "drawer" ? Math.min(280, Math.round(innerWidth * .72)) : 280;
  const max = Math.floor(Math.min(720, mode === "drawer" ? innerWidth - 22 : innerWidth * .47));
  const defaultWidth = mode === "drawer" ? Math.min(520, max) : Math.min(400, innerWidth * .24);
  const width = Math.min(max, Math.max(min, Math.round(preferredWidths[mode] ?? defaultWidth)));
  return { mode, min, max, width };
}

function updateHistoryWidth() {
  const { min, max, width } = historyDimensions();
  layout.style.setProperty("--history-width", width + "px");
  resizer.setAttribute("aria-valuemin", min);
  resizer.setAttribute("aria-valuemax", max);
  resizer.setAttribute("aria-valuenow", width);
}

function saveHistoryWidth(mode) {
  if (preferredWidths[mode] === undefined) return;
  try {
    localStorage.setItem("beoreok-history-width-" + mode, String(preferredWidths[mode]));
  } catch {
    // Width still applies for the current page.
  }
}

function resizeHistory(width) {
  const { mode, min, max } = historyDimensions();
  preferredWidths[mode] = Math.min(max, Math.max(min, Math.round(width)));
  updateHistoryWidth();
  return mode;
}

resizer.addEventListener("pointerdown", event => {
  if (event.button !== 0 || historyDrag) return;
  resizer.setPointerCapture(event.pointerId);
  const { mode, width } = historyDimensions();
  historyDrag = { pointerId: event.pointerId, startX: event.clientX, mode, width };
  layout.classList.add("resizing");
});
resizer.addEventListener("pointermove", event => {
  if (historyDrag?.pointerId !== event.pointerId) return;
  if (historyDrag.mode !== historyDimensions().mode) return;
  resizeHistory(historyDrag.width + historyDrag.startX - event.clientX);
});
resizer.addEventListener("lostpointercapture", event => {
  if (historyDrag?.pointerId !== event.pointerId) return;
  saveHistoryWidth(historyDrag.mode);
  historyDrag = null;
  layout.classList.remove("resizing");
});
resizer.addEventListener("keydown", event => {
  const { min, max, width } = historyDimensions();
  const widths = {
    ArrowLeft: width + 24,
    ArrowRight: width - 24,
    Home: min,
    End: max,
  };
  if (!(event.key in widths)) return;
  event.preventDefault();
  saveHistoryWidth(resizeHistory(widths[event.key]));
});
window.addEventListener("resize", updateHistoryWidth);
updateHistoryWidth();

const sessionsList = byId("sessions");
const sessionsEmpty = byId("sessions-empty");
const sessionsNotice = byId("sessions-notice");
const reportRecovery = byId("report-recovery");
const newChat = byId("new-chat");
const heading = byId("conversation-heading");
const messages = byId("messages");
const pendingReport = byId("pending-report");
const pendingText = byId("pending-text");
const latest = byId("latest");
const reaction = byId("reaction");
const showEvidence = byId("show-evidence");
const form = byId("report");
const field = byId("report-text");
const sendButton = byId("send");
const examples = [...document.querySelectorAll("[data-report]")];
const notice = byId("chat-notice");
const errorText = byId("chat-error");
const retry = byId("retry");
const lastSessionKey = "beoreok-last-conversation";
const sessions = new Map();
let summaries = [];
let listVersion = 0;
let config;
let configLoading = false;
let configError = "";
const thinkingLines = ["흠…", "어디 보자…", "가만, 좀 보자…", "그래, 잠깐만…"];
let nextThinkingLine = 0;

function getSession(id, created = false) {
  if (!sessions.has(id)) {
    sessions.set(id, { id, created, title: null, turns: [], input: "", updatedAt: Date.now() });
  }
  return sessions.get(id);
}

function rememberedSession() {
  try {
    return localStorage.getItem(lastSessionKey);
  } catch {
    return null;
  }
}

function rememberSelection() {
  try {
    if (active.title || active.turns.length) localStorage.setItem(lastSessionKey, active.id);
    else localStorage.removeItem(lastSessionKey);
  } catch {
    // Conversations remain available in the sidebar when browser storage is disabled.
  }
}

function sessionIdFromLocation() {
  return location.pathname.match(/^\/conversations\/([0-9a-f-]+)\/?$/i)?.[1] || null;
}

function updateSessionUrl(replace = false) {
  const path = active.created ? "/conversations/" + encodeURIComponent(active.id) : "/";
  if (location.pathname !== path) {
    history[replace ? "replaceState" : "pushState"](null, "", path);
  }
}

const initialSessionId = sessionIdFromLocation() || rememberedSession();
let active = getSession(initialSessionId || crypto.randomUUID(), Boolean(initialSessionId));
updateSessionUrl(true);

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    const error = new Error("요청을 처리하지 못했어요.");
    error.status = response.status;
    throw error;
  }
  if (response.status !== 204) return response.json();
}

function jsonRequest(method, body) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function conversationPath(id) {
  return "/api/conversations/" + encodeURIComponent(id);
}

const dateFormat = new Intl.DateTimeFormat("ko-KR", { month: "short", day: "numeric" });

function listButton(action, label, handler) {
  const button = node("button", action === "open" ? "session-select" : "text-button", label);
  button.type = "button";
  button.dataset.action = action;
  button.addEventListener("click", handler);
  return button;
}

function renderSessionList() {
  const focusedButton = document.activeElement.closest("#sessions button");
  const focusedId = focusedButton?.closest("li")?.dataset.id;
  const focusedAction = focusedButton?.dataset.action;
  const savedIds = new Set(summaries.map(summary => summary.id));
  const drafts = [...sessions.values()]
    .filter(session => !savedIds.has(session.id) && !session.unavailable
      && (session.request || session.turns.length))
    .map(session => ({
      id: session.id,
      title: session.title || session.request?.message || "새 대화",
      updated_at: session.updatedAt,
    }));
  const visibleSummaries = [...drafts, ...summaries]
    .sort((a, b) => b.updated_at - a.updated_at);
  sessionsEmpty.hidden = visibleSummaries.length > 0;
  const items = visibleSummaries.map(summary => {
    const selected = summary.id === active.id;
    const item = node("li", "session-item");
    item.dataset.id = summary.id;
    const button = listButton("open", "", () => {
      const session = getSession(summary.id, savedIds.has(summary.id));
      if (savedIds.has(summary.id)) session.title = summary.title;
      chooseSession(session);
      if (narrow.matches) {
        openPanel("sessions", false);
        field.focus();
      }
    });
    const title = node("span", "session-title", summary.title);
    title.title = summary.title;
    const date = new Date(summary.updated_at);
    const time = node("time", "session-date", dateFormat.format(date));
    time.dateTime = date.toISOString();
    button.append(title, time);
    item.append(button);
    if (selected) {
      button.setAttribute("aria-current", "true");
    }
    if (selected && savedIds.has(summary.id)) {
      const actions = node("div", "session-actions");
      actions.append(
        listButton("rename", "이름 변경", () => manageSession(summary, false)),
        listButton("delete", "삭제", () => manageSession(summary, true)),
      );
      item.append(actions);
    }
    return item;
  });
  sessionsList.replaceChildren(...items);
  if (focusedId) {
    const item = items.find(item => item.dataset.id === focusedId);
    (item?.querySelector('[data-action="' + focusedAction + '"]') || newChat).focus();
  }
  const unsaved = [...sessions.values()].filter(session =>
    session !== active && !session.turns.length && session.request?.error && !session.unavailable);
  reportRecovery.hidden = !unsaved.length;
  reportRecovery.replaceChildren(node("p", "muted", "답변을 받지 못한 보고"), ...unsaved.map(session => {
    const button = node("button", "text-button", session.request.message);
    button.type = "button";
    button.title = session.request.message;
    button.addEventListener("click", () => {
      chooseSession(session);
      if (narrow.matches) openPanel("sessions", false);
      retry.focus();
    });
    return button;
  }));
}

function renderHeading() {
  const title = summaries.find(summary => summary.id === active.id)?.title || active.title;
  heading.textContent = title || "새 대화";
  document.title = title ? title + " | 버럭사장" : "버럭사장 — 사장님께 보고해 봐";
}

async function refreshList() {
  const version = ++listVersion;
  sessionsNotice.hidden = true;
  try {
    const next = await api("/api/conversations");
    if (version !== listVersion) return;
    summaries = next;
    sessionsEmpty.hidden = summaries.length > 0;
    sessionsEmpty.textContent = "저장된 대화가 없어요.";
    renderSessionList();
    renderHeading();
  } catch {
    if (version !== listVersion) return;
    sessionsEmpty.hidden = true;
    sessionsNotice.hidden = false;
  }
}

function sourceHeading(source) {
  let url;
  try {
    url = new URL(source.url);
  } catch {
    // Some indexed records only have a title.
  }
  const hasLink = url && (url.protocol === "https:" || url.protocol === "http:");
  const anchor = node(hasLink ? "a" : "strong", null, source.title);
  if (hasLink) {
    anchor.href = url.href;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }
  return anchor;
}

function evidenceDetails(turn, expanded) {
  const details = node("details", "sources");
  details.id = "evidence-" + turn.id;
  details.dataset.evidence = turn.id;
  details.open = expanded.has(turn.id);
  details.append(node("summary", null, "상세 근거"));
  for (const [index, finding] of turn.answer.findings.entries()) {
    const item = node("div", "finding");
    item.append(node("p", "finding-text", finding.text));
    const groups = new Map();
    for (const id of new Set(finding.chunk_ids)) {
      const excerpt = turn.sources[id];
      if (!excerpt) continue;
      if (!groups.has(excerpt.source_id)) groups.set(excerpt.source_id, []);
      groups.get(excerpt.source_id).push(excerpt);
    }
    for (const [sourceId, excerpts] of groups) {
      const source = node("details", "source");
      source.dataset.evidence = [turn.id, index, sourceId].join(":");
      source.open = expanded.has(source.dataset.evidence);
      const summary = node("summary", "source-heading");
      summary.append(sourceHeading(excerpts[0]));
      const quotes = node("div", "source-excerpts");
      for (const excerpt of excerpts) {
        const location = [excerpt.department, excerpt.locator, excerpt.section].filter(Boolean).join(" · ");
        if (location) quotes.append(node("small", null, location));
        quotes.append(node("blockquote", null, excerpt.text));
      }
      source.append(summary, quotes);
      item.append(source);
    }
    details.append(item);
  }
  return details;
}

function message(author, text, className) {
  const article = node("article", "message " + className);
  article.append(node("span", "author", author), node("p", null, text));
  return article;
}

function appendQuestions(parent, questions) {
  if (!questions.length) return;
  const list = node("ul", "questions");
  for (const question of questions) list.append(node("li", null, question));
  parent.append(list);
}

function renderHistory() {
  const sameSession = messages.dataset.sessionId === active.id;
  const expanded = new Set(sameSession
    ? [...messages.querySelectorAll("details[open]")].map(details => details.dataset.evidence)
    : []);
  const atBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40;
  const scrollTop = messages.scrollTop;
  const records = document.createDocumentFragment();
  for (const turn of active.turns) {
    const group = node("div", "turn");
    const label = config?.emotions[turn.answer.emotion];
    group.append(message("나", turn.message, "is-user"));
    const answer = message(label ? "버럭사장 · " + label : "버럭사장", turn.answer.reply, "is-boss");
    appendQuestions(answer, turn.answer.follow_up_questions);
    if (turn.answer.findings.length) {
      answer.append(evidenceDetails(turn, expanded));
    }
    group.append(answer);
    records.append(group);
  }
  if (active.request) {
    const report = message("나", active.request.message, "is-user");
    report.append(node("small", "muted", active.request.pending ? "답변 대기 중" : "답변 대기"));
    records.append(report);
  } else if (!active.turns.length) {
    records.append(node("p", "muted", active.loading
      ? "대화 기록을 불러오는 중…"
      : "보고를 보내면 여기에 대화와 근거가 쌓여요."));
  }
  messages.dataset.sessionId = active.id;
  messages.replaceChildren(records);
  messages.scrollTop = atBottom || !sameSession ? messages.scrollHeight : scrollTop;
}

function renderConversation() {
  renderHeading();
  renderHistory();
  const turn = active.turns.at(-1);
  const busy = Boolean(active.request?.pending);
  const text = busy ? active.request.filler : (turn?.answer.reply || config?.greeting);
  pendingReport.hidden = !active.request;
  pendingText.textContent = active.request?.message || "";
  latest.replaceChildren(node("p", null, active.loading
    ? "대화 기록을 불러오는 중…"
    : text || "사장실을 불러오는 중…"));
  if (turn && !busy) appendQuestions(latest, turn.answer.follow_up_questions);
  latest.scrollTop = 0;
  reaction.textContent = busy ? "" : (config?.emotions[turn?.answer.emotion] || "");
  reaction.hidden = !reaction.textContent;
  showEvidence.hidden = busy || !turn?.answer.findings.length;

  const issue = configError || active.loadError || active.request?.error;
  notice.hidden = !issue;
  errorText.textContent = issue || "";
  retry.hidden = Boolean(active.unavailable);
  retry.disabled = active.loading || configLoading;
  const enabled = Boolean(config && !busy && !active.loading && !active.loadError && !active.unavailable);
  field.disabled = !config;
  field.readOnly = !enabled;
  form.setAttribute("aria-busy", String(busy));
  for (const button of [...examples, sendButton]) button.disabled = !enabled;
}

function restoreBossPose() {
  setBossPose(active.request?.pending ? "thinking" : active.turns.at(-1)?.answer.emotion);
}

function chooseSession(session, replaceUrl = false) {
  if (active !== session) {
    active = session;
    field.value = session.input;
    rememberSelection();
    restoreBossPose();
  }
  updateSessionUrl(replaceUrl);
  renderSessionList();
  if (session.created && !session.request?.pending && !session.loading) loadHistory(session);
  else renderConversation();
}

function createDraft(replaceUrl = false) {
  chooseSession(getSession(crypto.randomUUID()), replaceUrl);
}

window.addEventListener("popstate", () => {
  const id = sessionIdFromLocation();
  if (id) chooseSession(getSession(id, true), true);
  else createDraft(true);
});

async function loadHistory(session) {
  session.loading = true;
  session.loadError = "";
  if (session === active) renderConversation();
  try {
    const detail = await api(conversationPath(session.id));
    const previousEmotion = session.turns.at(-1)?.answer.emotion;
    session.title = detail.title;
    session.turns = detail.turns;
    if (session.turns.some(turn => turn.id === session.request?.id)) session.request = null;
    if (session === active) {
      rememberSelection();
      if (previousEmotion !== session.turns.at(-1)?.answer.emotion) restoreBossPose();
    }
  } catch (error) {
    if (error.status === 404 || error.status === 422) {
      sessions.delete(session.id);
      if (session === active) createDraft(true);
      refreshList();
    } else {
      session.loadError = "대화 기록을 불러오지 못했어요.";
    }
  } finally {
    session.loading = false;
    if (session === active) renderConversation();
  }
}

async function runTurn(session, request) {
  request.pending = true;
  request.error = "";
  request.filler = thinkingLines[nextThinkingLine];
  session.updatedAt = Date.now();
  nextThinkingLine = (nextThinkingLine + 1) % thinkingLines.length;
  renderSessionList();
  if (session === active) {
    setBossPose("thinking");
    renderConversation();
  }
  let turn;
  try {
    if (!session.created) {
      await api("/api/conversations", jsonRequest("POST", { id: session.id }));
      session.created = true;
      if (session === active) updateSessionUrl();
    }
    turn = await api("/api/chat", jsonRequest("POST", {
      conversation_id: session.id, turn_id: request.id, message: request.message,
    }));
  } catch (error) {
    request.pending = false;
    session.unavailable = error.status === 404;
    if (session.unavailable) {
      request.error = "이 대화가 삭제됐어요. 새 대화를 열어 다시 보고해 주세요.";
      refreshList();
    } else {
      request.error = error.status === 422
        ? "보고 내용을 확인해 주세요."
        : "사장님의 답변을 가져오지 못했어요.";
    }
    if (session === active) {
      restoreBossPose();
      renderConversation();
    }
    renderSessionList();
    return;
  }
  session.turns.push({ ...turn, id: request.id });
  session.request = null;
  if (session === active) {
    rememberSelection();
    renderConversation();
    setBossPose(turn.answer.emotion, { animate: true });
  }
  refreshList();
}

function send(text) {
  const content = text.trim();
  if (!config || active.loading || active.loadError || active.unavailable
      || active.request?.pending || !content) return;
  if ([...content].length > config.max_message_length) return;
  field.value = "";
  active.input = "";
  active.request = { id: crypto.randomUUID(), message: content };
  runTurn(active, active.request);
}

async function loadConfig() {
  if (configLoading) return;
  configLoading = true;
  configError = "";
  try {
    config = await api("/api/chat/config");
    field.maxLength = config.max_message_length;
  } catch {
    configError = "채팅을 연결하지 못했어요.";
  } finally {
    configLoading = false;
    renderConversation();
  }
}

const manageDialog = byId("manage-dialog");
const manageForm = byId("manage-form");
const manageTitle = byId("conversation-title");
const manageSubmit = byId("manage-submit");
const manageCancel = byId("manage-cancel");
const manageError = byId("manage-error");
const deleteDescription = byId("delete-description");
let management;

function manageSession(summary, deleting) {
  management = { summary, deleting };
  byId("manage-heading").textContent = deleting ? "대화 삭제" : "이름 변경";
  deleteDescription.hidden = !deleting;
  deleteDescription.textContent = deleting ? '‘' + summary.title + '’ 대화를 삭제할까요?' : "";
  byId("title-label").hidden = deleting;
  manageTitle.hidden = deleting;
  manageTitle.disabled = deleting;
  manageTitle.value = deleting ? "" : summary.title;
  manageTitle.maxLength = config?.max_title_length || 80;
  manageSubmit.textContent = deleting ? "삭제" : "저장";
  manageSubmit.classList.toggle("danger", deleting);
  manageError.hidden = true;
  manageDialog.showModal();
  if (deleting) manageCancel.focus();
  else {
    manageTitle.focus();
    manageTitle.select();
  }
}

manageCancel.addEventListener("click", () => manageDialog.close());
manageDialog.addEventListener("cancel", event => {
  if (manageSubmit.disabled) event.preventDefault();
});
manageForm.addEventListener("submit", async event => {
  event.preventDefault();
  const { summary, deleting } = management;
  const title = manageTitle.value.trim();
  if (!deleting && !title) {
    manageError.textContent = "대화 제목을 입력해 주세요.";
    manageError.hidden = false;
    return;
  }
  manageSubmit.disabled = true;
  manageCancel.disabled = true;
  manageError.hidden = true;
  try {
    const saved = await api(conversationPath(summary.id), deleting
      ? { method: "DELETE" }
      : jsonRequest("PATCH", { title }));
    manageDialog.close();
    if (deleting) {
      sessions.delete(summary.id);
      summaries = summaries.filter(item => item.id !== summary.id);
      if (active.id === summary.id) createDraft();
      newChat.focus();
    } else {
      if (sessions.has(summary.id)) sessions.get(summary.id).title = saved.title;
      summaries = summaries.map(item => item.id === saved.id ? saved : item);
      renderHeading();
    }
    renderSessionList();
    refreshList();
  } catch (error) {
    manageError.textContent = error.status === 404 ? "대화를 찾을 수 없어요."
      : deleting ? "대화를 삭제하지 못했어요." : "이름을 저장하지 못했어요.";
    manageError.hidden = false;
  } finally {
    manageSubmit.disabled = false;
    manageCancel.disabled = false;
  }
});

newChat.addEventListener("click", () => {
  createDraft();
  if (narrow.matches) openPanel("sessions", false);
  field.focus();
});
byId("sessions-retry").addEventListener("click", refreshList);
showEvidence.addEventListener("click", () => {
  const details = byId("evidence-" + active.turns.at(-1)?.id);
  if (!details) return;
  openPanel("history", true, showEvidence);
  details.open = true;
  const summary = details.querySelector("summary");
  summary.focus({ preventScroll: true });
  messages.scrollTop += summary.getBoundingClientRect().top - messages.getBoundingClientRect().top - 12;
});
retry.addEventListener("click", () => {
  if (active.loading) return;
  if (configError) loadConfig();
  else if (active.loadError) loadHistory(active);
  else if (active.request && !active.request.pending) runTurn(active, active.request);
});
field.addEventListener("input", () => { active.input = field.value; });
form.addEventListener("submit", event => {
  event.preventDefault();
  send(field.value);
});
for (const button of examples) button.addEventListener("click", () => send(button.dataset.report));

loadConfig();
refreshList();
if (active.created) loadHistory(active);
