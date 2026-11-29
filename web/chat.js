import { reactToAnswer, setBossPose } from "./boss-reactions.js";

const byId = id => document.getElementById(id);
const appHeader = byId("app-header");
const office = byId("office");
const panelScrim = byId("panel-scrim");
const narrow = matchMedia("(max-width: 1050px)");
const panels = Object.fromEntries(["sessions", "history"].map(name => [name, {
  body: byId(name + "-panel"),
  toggle: byId(name + "-toggle"),
  close: byId(name + "-close"),
  desktopOpen: true,
}]));
let drawer = null;
let drawerTrigger = null;

function syncPanels() {
  for (const [name, panel] of Object.entries(panels)) {
    const open = narrow.matches ? drawer === name : panel.desktopOpen;
    panel.body.hidden = !open;
    panel.toggle.setAttribute("aria-expanded", String(open));
  }
  const modalPanel = narrow.matches && drawer !== null;
  panelScrim.hidden = !modalPanel;
  appHeader.inert = modalPanel;
  office.inert = modalPanel;
}

function openPanel(name, open, trigger = panels[name].toggle) {
  const panel = panels[name];
  const wasHidden = panel.body.hidden;
  if (narrow.matches) {
    if (open) drawerTrigger = trigger;
    drawer = open ? name : null;
  } else panel.desktopOpen = open;
  syncPanels();
  if (open) {
    if (wasHidden && name === "history") messages.scrollTop = messages.scrollHeight;
    panel.close.focus();
  } else {
    (narrow.matches && drawerTrigger?.isConnected ? drawerTrigger : panel.toggle).focus();
    drawerTrigger = null;
  }
}

for (const [name, panel] of Object.entries(panels)) {
  panel.toggle.addEventListener("click", () => openPanel(name, panel.body.hidden));
  panel.close.addEventListener("click", () => openPanel(name, false));
}
panelScrim.addEventListener("click", () => openPanel(drawer, false));
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && drawer && !byId("manage-dialog").open) openPanel(drawer, false);
});
narrow.addEventListener("change", () => {
  const focusedPanel = Object.keys(panels).find(name => panels[name].body.contains(document.activeElement));
  drawer = null;
  drawerTrigger = null;
  syncPanels();
  if (focusedPanel && panels[focusedPanel].body.hidden) panels[focusedPanel].toggle.focus();
});
syncPanels();

const sessionsList = byId("sessions");
const sessionsEmpty = byId("sessions-empty");
const sessionsNotice = byId("sessions-notice");
const reportRecovery = byId("report-recovery");
const newChat = byId("new-chat");
const heading = byId("conversation-heading");
const messages = byId("messages");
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

function getSession(id, created = false) {
  if (!sessions.has(id)) {
    sessions.set(id, { id, created, title: null, turns: [], input: "" });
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

const initialSessionId = rememberedSession();
let active = getSession(initialSessionId || crypto.randomUUID(), Boolean(initialSessionId));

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
  const items = summaries.map(summary => {
    const selected = summary.id === active.id;
    const item = node("li", "session-item");
    item.dataset.id = summary.id;
    const button = listButton("open", "", () => {
      const session = getSession(summary.id, true);
      session.title = summary.title;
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
  heading.textContent = summaries.find(summary => summary.id === active.id)?.title
    || active.title || "새 대화";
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

function evidenceDetails(turn) {
  const details = node("details", "sources");
  details.id = "evidence-" + turn.id;
  details.dataset.evidence = turn.id;
  details.append(node("summary", null, "상세 근거"));
  for (const finding of turn.answer.findings) {
    const item = node("div", "finding");
    item.append(node("p", "finding-text", finding.text));
    const groups = new Map();
    for (const id of new Set(finding.chunk_ids)) {
      const excerpt = turn.sources[id];
      if (!excerpt) continue;
      if (!groups.has(excerpt.source_id)) groups.set(excerpt.source_id, []);
      groups.get(excerpt.source_id).push(excerpt);
    }
    for (const excerpts of groups.values()) {
      const source = node("section", "source");
      source.append(sourceHeading(excerpts[0]));
      for (const excerpt of excerpts) {
        const location = [excerpt.department, excerpt.locator, excerpt.section].filter(Boolean).join(" · ");
        if (location) source.append(node("small", null, location));
        source.append(node("blockquote", null, excerpt.text));
      }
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
      const evidence = evidenceDetails(turn);
      evidence.open = expanded.has(turn.id);
      answer.append(evidence);
    }
    group.append(answer);
    records.append(group);
  }
  if (active.request) {
    const pendingReport = message("나", active.request.message, "is-user");
    pendingReport.append(node("small", "muted", active.request.pending ? "검토 중" : "답변 대기"));
    records.append(pendingReport);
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
  const text = busy ? "보고를 검토하는 중…" : (turn?.answer.reply || config?.greeting);
  latest.replaceChildren(node("p", null, active.loading
    ? "대화 기록을 불러오는 중…"
    : text || "사장실을 불러오는 중…"));
  if (turn && !busy) appendQuestions(latest, turn.answer.follow_up_questions);
  latest.scrollTop = 0;
  reaction.textContent = busy ? "검토 중" : (config?.emotions[turn?.answer.emotion] || "");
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

function chooseSession(session) {
  if (active !== session) {
    active = session;
    field.value = session.input;
    rememberSelection();
    setBossPose(session.request?.pending ? "thinking" : "waiting");
  }
  renderSessionList();
  if (session.created && !session.request?.pending && !session.loading) loadHistory(session);
  else renderConversation();
}

function createDraft() {
  chooseSession(getSession(crypto.randomUUID()));
}

async function loadHistory(session) {
  session.loading = true;
  session.loadError = "";
  if (session === active) renderConversation();
  try {
    const detail = await api(conversationPath(session.id));
    session.title = detail.title;
    session.turns = detail.turns;
    if (session.turns.some(turn => turn.id === session.request?.id)) session.request = null;
    if (session === active) rememberSelection();
  } catch (error) {
    if (error.status === 404 || error.status === 422) {
      sessions.delete(session.id);
      if (session === active) createDraft();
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
  if (session === active) {
    setBossPose("thinking");
    renderConversation();
  }
  let turn;
  try {
    if (!session.created) {
      await api("/api/conversations", jsonRequest("POST", { id: session.id }));
      session.created = true;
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
      setBossPose("waiting");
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
    reactToAnswer(turn.answer.emotion);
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
  details.querySelector("summary").focus({ preventScroll: true });
  details.scrollIntoView({ block: "nearest" });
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
