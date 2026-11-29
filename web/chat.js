import { makeBoss } from "./boss.js";

const stage = document.querySelector("#stage");
const canvas = document.querySelector("#boss");
const status = document.querySelector("#stage-status");
const effects = document.querySelector("#effects");
const messages = document.querySelector("#messages");
const form = document.querySelector("#report");
const field = document.querySelector("#report-text");
const sendButton = document.querySelector("#send");
const examples = [...document.querySelectorAll("[data-report]")];
const soundButton = document.querySelector("#sound");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const notice = document.querySelector("#chat-notice");
const errorText = document.querySelector("#chat-error");
const retry = document.querySelector("#retry");
const soundOffsets = { hearts: .32, growl: .29, roar: .57 };
const conversationId = crypto.randomUUID();

function indicate(reaction, label) {
  stage.dataset.reaction = reaction;
  status.textContent = label;
}

function appendMessage(who, text, extra, emotion) {
  const article = document.createElement("article");
  article.className = "message is-"+who;
  if (extra) article.classList.add(extra);
  const author = document.createElement("span");
  author.className = "author";
  author.textContent = who === "user" ? "나" : ["버럭사장", emotion].filter(Boolean).join(" · ");
  const body = document.createElement("p");
  body.textContent = text;
  article.append(author, body);
  messages.append(article);
  messages.scrollTop = messages.scrollHeight;
  return article;
}

function enableInput(enabled) {
  for (const button of [...examples, sendButton]) button.disabled = !enabled;
  field.readOnly = !enabled;
}

function bursts(reaction) {
  effects.replaceChildren();
  if (reducedMotion.matches) return;
  const hearts = reaction==="hearts";
  const points = hearts
    ? [[18,38,-23,300],[77,32,17,350],[14,52,-11,510],[84,48,14,570],[28,26,-18,660],[69,22,12,705]]
    : reaction==="roar"
      ? [[15,35,195,570],[19,27,217,575],[27,18,235,580],[85,35,-12,570],[81,26,-38,575],[74,18,-58,580]]
      : reaction==="growl" ? [[21,38,194,285],[28,27,220,290],[79,38,-14,285],[73,27,-40,290]] : [];
  for (const [x,y,angle,delay] of points) {
    const mark = document.createElement("span");
    mark.className = hearts ? "fx-heart" : "fx-stroke";
    mark.textContent = hearts ? "♥" : "";
    mark.style.setProperty("--x", x+"%");
    mark.style.setProperty("--y", y+"%");
    mark.style.setProperty("--angle", angle+"deg");
    mark.style.setProperty("--delay", delay+"ms");
    effects.append(mark);
  }
}

let audio;
let audioEnabled = false;
const voiceBuffers = {};
const playing = new Set();

soundButton.addEventListener("click", async () => {
  if (audioEnabled) {
    audioEnabled = false;
    stopAudio();
  } else {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) {
      soundButton.querySelector("b").textContent = "효과음 사용 불가";
      return;
    }
    audio ||= new Audio();
    await audio.resume().catch(() => {});
    audioEnabled = audio.state === "running";
  }
  soundButton.setAttribute("aria-pressed", String(audioEnabled));
  soundButton.querySelector("b").textContent = audioEnabled ? "효과음 켬" : "효과음 끔";
});

function stopAudio() {
  for (const source of playing) source.stop();
  playing.clear();
}

function schedule(source, time, end) {
  playing.add(source);
  source.onended = () => {
    playing.delete(source);
    source.disconnect();
  };
  source.start(time);
  if (end) source.stop(end);
}

function makeRasp(roar) {
  const seconds = roar ? 1.12 : .75;
  const buffer = audio.createBuffer(1, Math.round(audio.sampleRate*seconds), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  let phase = 0;
  let noiseLow = 0;
  let smoothed = 0;
  for (let i=0; i<samples.length; i++) {
    const t = i/audio.sampleRate;
    const n = t/seconds;
    const noise = Math.random()*2-1;
    noiseLow += (noise-noiseLow)*(roar ? .19 : .11);
    const pitch = (roar ? 81-41*n+13*Math.sin(n*5) : 49-13*n) + noiseLow*11 + 2.6*Math.sin(t*45);
    phase += Math.PI*2*pitch/audio.sampleRate;
    const pulse = Math.tanh(2.6*(Math.sin(phase)+.4*Math.sin(phase*2.02)+.23*Math.sin(phase*3)));
    const shape = Math.min(1,n*(roar ? 14 : 8))*Math.pow(1-n,roar ? .86 : 1.3);
    const rasp = pulse*.36+noiseLow*(roar ? 1.15 : .75)+noise*.06;
    smoothed += (rasp-smoothed)*.37;
    samples[i] = smoothed*shape*(.79+.16*Math.sin(t*89)+.055*Math.sin(t*170));
  }
  return buffer;
}

function playSound(reaction, offset) {
  if (!audioEnabled || offset === undefined) return;
  const time = audio.currentTime + offset;
  if (reaction === "hearts") {
    for (const [i,hz] of [660, 880, 1108].entries()) {
      const at = time+i*.062;
      const note = audio.createOscillator();
      const gain = audio.createGain();
      note.frequency.value = hz;
      gain.gain.setValueAtTime(.0001,at);
      gain.gain.exponentialRampToValueAtTime(.068,at+.014);
      gain.gain.exponentialRampToValueAtTime(.0001,at+.20);
      note.connect(gain).connect(audio.destination);
      schedule(note,at,at+.21);
    }
    return;
  }
  const roaring = reaction === "roar";
  const source = audio.createBufferSource();
  source.buffer = voiceBuffers[reaction] ||= makeRasp(roaring);
  const formant = audio.createBiquadFilter();
  formant.type = "peaking";
  formant.frequency.value = roaring ? 710 : 420;
  formant.Q.value = .88;
  formant.gain.value = 9;
  const gain = audio.createGain();
  gain.gain.value = roaring ? .65 : .43;
  source.connect(formant).connect(gain).connect(audio.destination);
  schedule(source,time);
}

let boss;
let config;
let pending = false;
let failed;

function sourceHeading(source) {
  let url;
  try {
    url = new URL(source.url);
  } catch {
    // Some indexed records only have a title.
  }
  const hasLink = url && (url.protocol === "https:" || url.protocol === "http:");
  const heading = document.createElement(hasLink ? "a" : "strong");
  heading.textContent = source.title;
  if (hasLink) {
    heading.href = url.href;
    heading.target = "_blank";
    heading.rel = "noopener noreferrer";
  }
  return heading;
}

function findingDetails(finding, sources) {
  const details = document.createElement("details");
  details.className = "sources";
  const summary = document.createElement("summary");
  summary.textContent = "근거 보기";
  details.append(summary);
  const groups = new Map();
  for (const id of new Set(finding.chunk_ids)) {
    const excerpt = sources[id];
    if (!groups.has(excerpt.source_id)) groups.set(excerpt.source_id, []);
    groups.get(excerpt.source_id).push(excerpt);
  }
  for (const excerpts of groups.values()) {
    const section = document.createElement("div");
    section.className = "source";
    section.append(sourceHeading(excerpts[0]));
    for (const excerpt of excerpts) {
      const location = document.createElement("small");
      location.textContent = [excerpt.department, excerpt.locator, excerpt.section].filter(Boolean).join(" · ");
      const quote = document.createElement("blockquote");
      quote.textContent = excerpt.text;
      section.append(location, quote);
    }
    details.append(section);
  }
  return details;
}

function appendAnswer({ answer, sources }) {
  const emotion = config.emotions[answer.emotion];
  const article = appendMessage("boss", answer.reply, null, emotion);
  for (const finding of answer.findings) {
    const text = document.createElement("p");
    text.textContent = finding.text;
    article.append(text, findingDetails(finding, sources));
  }
  for (const question of answer.follow_up_questions) {
    const text = document.createElement("p");
    text.textContent = question;
    article.append(text);
  }

  const top = article.getBoundingClientRect().top - messages.getBoundingClientRect().top;
  messages.scrollTop = Math.min(messages.scrollTop + top - 12, messages.scrollHeight - messages.clientHeight);
  if (!boss) return;
  const reaction = answer.emotion === "gentle_smile" ? "smile" : answer.emotion;
  indicate(reaction, emotion);
  boss.play(reaction === "neutral" ? "idle" : reaction);
  bursts(reaction);
  playSound(reaction, soundOffsets[reaction]);
}

function showError(message) {
  errorText.textContent = message;
  notice.hidden = false;
}

async function requestTurn(turn) {
  pending = true;
  notice.hidden = true;
  failed = undefined;
  enableInput(false);
  form.setAttribute("aria-busy", "true");
  effects.replaceChildren();
  stopAudio();
  const loading = appendMessage("boss", "보고를 검토하는 중…", "is-pending");
  if (boss) {
    indicate("thinking", "검토 중");
    boss.play("thinking");
  }

  let answer;
  try {
    const response = await fetch("./api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: conversationId, turn_id: turn.id, message: turn.message }),
    });
    if (!response.ok) {
      throw Error(response.status === 422
        ? "보고 내용을 확인해 주세요."
        : "사장님의 답변을 가져오지 못했어요.");
    }
    answer = await response.json();
  } catch (error) {
    failed = turn;
    showError(error instanceof TypeError
      ? "채팅 서버에 연결할 수 없어요."
      : error.message);
    if (boss) {
      indicate("idle", "대기 중");
      boss.play("waiting");
    }
  } finally {
    loading.remove();
    pending = false;
    form.removeAttribute("aria-busy");
    enableInput(true);
  }
  if (answer) appendAnswer(answer);
}

function send(message) {
  const cleaned = message.trim();
  if (!config || pending || !cleaned) return;
  if ([...cleaned].length > config.max_message_length) {
    field.reportValidity();
    return;
  }
  failed?.bubble.remove();
  field.value = "";
  const bubble = appendMessage("user", cleaned);
  requestTurn({ id: crypto.randomUUID(), message: cleaned, bubble });
}

async function loadConfig() {
  try {
    const response = await fetch("./api/chat/config");
    if (!response.ok) throw Error("Settings are unavailable.");
    config = await response.json();
    appendMessage("boss", config.greeting);
    field.maxLength = config.max_message_length;
    field.disabled = false;
    notice.hidden = true;
    enableInput(true);
  } catch {
    showError("채팅을 연결하지 못했어요.");
  }
}

retry.addEventListener("click", () => {
  if (pending) return;
  if (failed) requestTurn(failed);
  else if (!config) loadConfig();
});
form.addEventListener("submit", event => {
  event.preventDefault();
  send(field.value);
});
for (const button of examples) {
  button.addEventListener("click", () => send(button.dataset.report));
}

loadConfig();
makeBoss(canvas, () => {
  indicate("idle", "대기 중");
  effects.replaceChildren();
}).then(player => {
  boss = player;
  indicate(pending ? "thinking" : "idle", pending ? "검토 중" : "대기 중");
  if (pending) boss.play("thinking");
}).catch(error => {
  console.error(error);
  canvas.hidden = true;
  document.querySelector("#boss-still").hidden = false;
  status.textContent = "캐릭터 정지";
});
