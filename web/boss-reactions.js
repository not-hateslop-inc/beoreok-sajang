import { makeBoss } from "./boss.js";

const stage = document.querySelector("#stage");
const canvas = document.querySelector("#boss");
const still = document.querySelector("#boss-still");
const effects = document.querySelector("#effects");
const soundButton = document.querySelector("#sound");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const soundOffsets = { hearts: .32, growl: .29, roar: .57 };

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
let audioEnabled = true;
const soundPreferenceKey = "beoreok-sound-enabled";
try {
  audioEnabled = localStorage.getItem(soundPreferenceKey) !== "false";
} catch {
  // Use the default when browser storage is unavailable.
}
const voiceBuffers = {};
const playing = new Set();

function renderSoundSetting() {
  soundButton.setAttribute("aria-pressed", String(audioEnabled));
  soundButton.querySelector("b").textContent = audioEnabled ? "켬" : "끔";
}

async function activateAudio() {
  if (!audioEnabled) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  audio ||= new Audio();
  await audio.resume().catch(() => {});
}

renderSoundSetting();
document.addEventListener("pointerdown", activateAudio);
document.addEventListener("keydown", activateAudio);

soundButton.addEventListener("click", async () => {
  if (audioEnabled) {
    audioEnabled = false;
    stopAudio();
  } else {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) {
      soundButton.querySelector("b").textContent = "사용 불가";
      return;
    }
    audioEnabled = true;
    await activateAudio();
  }
  try {
    localStorage.setItem(soundPreferenceKey, String(audioEnabled));
  } catch {
    // The setting still applies to the current page.
  }
  renderSoundSetting();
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
  if (!audioEnabled || audio?.state !== "running" || offset === undefined) return;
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

const emotionPoses = {
  gentle_smile: "smile",
  neutral: "idle",
  hearts: "hearts",
  growl: "growl",
  roar: "roar",
  thinking: "thinking",
};
const stillPoses = { hearts: "smile", roar: "growl", thinking: "idle" };
let boss;
let pose = "idle";
let playReaction = false;

makeBoss(canvas, () => {
  playReaction = false;
  stage.dataset.reaction = "idle";
  effects.replaceChildren();
}).then(player => {
  boss = player;
  canvas.hidden = false;
  still.hidden = true;
  if (playReaction) stage.dataset.reaction = pose;
  boss.play(pose, { animate: playReaction });
}).catch(error => {
  console.error("캐릭터 모션을 불러오지 못했어요.", error);
});

export function setBossPose(emotion, { animate = false } = {}) {
  pose = Object.hasOwn(emotionPoses, emotion) ? emotionPoses[emotion] : "idle";
  playReaction = animate;
  stage.dataset.reaction = pose === "thinking" || (boss && animate) ? pose : "idle";
  effects.replaceChildren();
  stopAudio();
  if (boss) boss.play(pose, { animate });
  else still.src = new URL("./assets/upper-body/" + (stillPoses[pose] || pose) + ".webp", import.meta.url);

  if (animate) {
    if (boss) bursts(pose);
    playSound(pose, soundOffsets[pose]);
  }
}
