/* ===========================================
   PEDBOARD — app.js
   Web Audio API ile ses kayıt, çalma, sequencing
   =========================================== */

const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

// ---- Durum (state) ----
const NUM_PADS = 24;
const NUM_STEPS = 16;

let pads = Array.from({ length: NUM_PADS }, () => null); // her pad: {name, buffer, volume} ya da null
let sounds = {}; // id -> {name, buffer, isCustom, category}
let soundCounter = 0;

let sequencerTracks = []; // [{padIndex, steps: [bool x16]}]
let isPlaying = false;
let currentStep = 0;
let bpm = 100;
let schedulerTimer = null;

let mode = 'perform'; // 'perform' | 'sequence'

// recording state
let mediaRecorder = null;
let recordedChunks = [];
let isRecordingSound = false;

// mix recording (for exporting the beat itself)
let mixDestination = null;
let mixRecorder = null;
let mixChunks = [];

// ---- Timeline (zaman çizgisi) durumu ----
const PIXELS_PER_SECOND = 40; // ölçek: 40px = 1 saniye
const TIMELINE_TOTAL_SECONDS = 90;
let timelineTracks = []; // [{id, name, blocks: [...]}]
let timelineTrackCounter = 0;
let timelineBlockCounter = 0;
let isTimelinePlaying = false;
let timelineStartCtxTime = 0;
let timelinePlayheadRAF = null;
let draggedBlock = null; // sürüklenen blok bilgisi: { trackId, blockId, grabOffsetPx }

// ---- Hazır sesler (basit sentezle üretiliyor, dosya indirmeye gerek yok) ----
function generateKick(){
  const len = audioCtx.sampleRate * 0.4;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const freq = 150 * Math.exp(-t * 18) + 40;
    const env = Math.exp(-t * 10);
    data[i] = Math.sin(2 * Math.PI * freq * t) * env;
  }
  return buf;
}

function generateSnare(){
  const len = audioCtx.sampleRate * 0.25;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 22);
    const noise = (Math.random() * 2 - 1);
    const tone = Math.sin(2 * Math.PI * 180 * t) * 0.3;
    data[i] = (noise * 0.8 + tone) * env;
  }
  return buf;
}

function generateHihat(open){
  const len = audioCtx.sampleRate * (open ? 0.3 : 0.08);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * (open ? 8 : 35));
    data[i] = (Math.random() * 2 - 1) * env * 0.6;
  }
  return buf;
}

function generateClap(){
  const len = audioCtx.sampleRate * 0.3;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const burst = Math.floor(t * 60) % 4 === 0 ? 1 : 0.3;
    const env = Math.exp(-t * 14);
    data[i] = (Math.random() * 2 - 1) * env * burst;
  }
  return buf;
}

function generateTom(freqBase){
  const len = audioCtx.sampleRate * 0.35;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const freq = freqBase * Math.exp(-t * 6);
    const env = Math.exp(-t * 8);
    data[i] = Math.sin(2 * Math.PI * freq * t) * env;
  }
  return buf;
}

function generateBass(freq){
  const len = audioCtx.sampleRate * 0.5;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 5);
    data[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.8;
  }
  return buf;
}

function generatePerc(){
  const len = audioCtx.sampleRate * 0.15;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const freq = 600 * Math.exp(-t * 20);
    const env = Math.exp(-t * 25);
    data[i] = Math.sin(2 * Math.PI * freq * t) * env;
  }
  return buf;
}

function generateCowbell(){
  const len = audioCtx.sampleRate * 0.3;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 9);
    // iki yakın frekansı birleştirip metalik bir çan sesi taklit ediyoruz
    const tone = Math.sin(2 * Math.PI * 587 * t) + Math.sin(2 * Math.PI * 845 * t) * 0.6;
    data[i] = tone * env * 0.5;
  }
  return buf;
}

function generateRide(){
  const len = audioCtx.sampleRate * 0.9;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 3.2);
    const shimmer = Math.sin(2 * Math.PI * 3200 * t) * 0.3;
    data[i] = ((Math.random() * 2 - 1) * 0.7 + shimmer) * env * 0.5;
  }
  return buf;
}

function generateCrash(){
  const len = audioCtx.sampleRate * 1.3;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 2.2);
    data[i] = (Math.random() * 2 - 1) * env * 0.55;
  }
  return buf;
}

// basit bir "gitar" benzeri pluck tonu — Karplus-Strong tekniğinin sade bir versiyonu
function generateGuitarPluck(freq){
  const sr = audioCtx.sampleRate;
  const len = Math.floor(sr * 1.1);
  const buf = audioCtx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  const period = Math.round(sr / freq);
  const ring = new Float32Array(period);
  for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
  let prev = 0;
  for (let i = 0; i < len; i++){
    const idx = i % period;
    ring[idx] = (ring[idx] + prev) * 0.5 * 0.996; // alçak geçiren filtre + sönümleme
    prev = ring[idx];
    const env = Math.exp(-i / sr * 1.8);
    data[i] = ring[idx] * env * 1.4;
  }
  return buf;
}

// melodik synth notası — basit bir üçgen dalga + zarf
function generateSynthNote(freq){
  const len = audioCtx.sampleRate * 0.8;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 3.5);
    // üçgen dalga
    const phase = (freq * t) % 1;
    const tri = phase < 0.5 ? (phase * 4 - 1) : (3 - phase * 4);
    const sub = Math.sin(2 * Math.PI * freq * t) * 0.4;
    data[i] = (tri * 0.6 + sub) * env * 0.6;
  }
  return buf;
}

// piyano benzeri ton — birkaç harmonik + hızlı saldırı, orta sönümleme
function generatePianoNote(freq){
  const len = audioCtx.sampleRate * 1.4;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const env = Math.exp(-t * 2.2);
    const h1 = Math.sin(2 * Math.PI * freq * t);
    const h2 = Math.sin(2 * Math.PI * freq * 2 * t) * 0.35;
    const h3 = Math.sin(2 * Math.PI * freq * 3 * t) * 0.15;
    const attack = Math.min(1, t * 400); // çok hızlı saldırı
    data[i] = (h1 + h2 + h3) * env * attack * 0.55;
  }
  return buf;
}

// flüt/üflemeli benzeri ton — saf sinüs + hafif nefes gürültüsü, yumuşak giriş
function generateFluteNote(freq){
  const len = audioCtx.sampleRate * 1.0;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const attack = Math.min(1, t * 12);
    const release = Math.exp(-Math.max(0, t - 0.6) * 6);
    const env = attack * release;
    const breath = (Math.random() * 2 - 1) * 0.06;
    const vibrato = Math.sin(2 * Math.PI * 5 * t) * 0.004;
    const tone = Math.sin(2 * Math.PI * freq * (1 + vibrato) * t);
    data[i] = (tone * 0.8 + breath) * env * 0.5;
  }
  return buf;
}

// ambient pad synth — birkaç ayrık dalga, yavaş saldırı, uzun kuyruk
function generatePadNote(freq){
  const len = audioCtx.sampleRate * 2.4;
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++){
    const t = i / audioCtx.sampleRate;
    const attack = Math.min(1, t * 1.2);
    const release = Math.exp(-Math.max(0, t - 1.6) * 1.5);
    const env = attack * release;
    const v1 = Math.sin(2 * Math.PI * freq * t);
    const v2 = Math.sin(2 * Math.PI * freq * 1.005 * t); // hafif detune, dolgun ses
    const v3 = Math.sin(2 * Math.PI * freq * 2 * t) * 0.2;
    data[i] = (v1 * 0.5 + v2 * 0.5 + v3) * env * 0.35;
  }
  return buf;
}

const NOTE_FREQS = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23,
  G4: 392.00, A4: 440.00, B4: 493.88, C5: 523.25,
};
const NOTE_ORDER = ['C4','D4','E4','F4','G4','A4','B4','C5'];
const NOTE_LABELS = { C4:'Do', D4:'Re', E4:'Mi', F4:'Fa', G4:'Sol', A4:'La', B4:'Si', C5:'Do5' };

const PRESET_DRUMS = [
  { name: 'Kick', gen: generateKick },
  { name: 'Snare', gen: generateSnare },
  { name: 'Hi-Hat Kapalı', gen: () => generateHihat(false) },
  { name: 'Hi-Hat Açık', gen: () => generateHihat(true) },
  { name: 'Clap', gen: generateClap },
  { name: 'Tom Düşük', gen: () => generateTom(120) },
  { name: 'Tom Yüksek', gen: () => generateTom(220) },
  { name: 'Cowbell', gen: generateCowbell },
  { name: 'Ride', gen: generateRide },
  { name: 'Crash', gen: generateCrash },
  { name: 'Perc', gen: generatePerc },
];

const PRESET_BASS = [
  { name: 'Bas Notası', gen: () => generateBass(80) },
  { name: 'Bas Yüksek', gen: () => generateBass(110) },
];

// Her enstrüman için tam oktav üretiyoruz: "Gitar Do", "Gitar Re" ... gibi
function buildInstrumentOctave(label, genFn){
  return NOTE_ORDER.map(noteKey => ({
    name: `${label} ${NOTE_LABELS[noteKey]}`,
    gen: () => genFn(NOTE_FREQS[noteKey]),
  }));
}

const PRESET_GUITAR = buildInstrumentOctave('Gitar', generateGuitarPluck);
const PRESET_SYNTH = buildInstrumentOctave('Synth', generateSynthNote);
const PRESET_PIANO = buildInstrumentOctave('Piyano', generatePianoNote);
const PRESET_FLUTE = buildInstrumentOctave('Flüt', generateFluteNote);
const PRESET_PAD = buildInstrumentOctave('Pad', generatePadNote);

function buildPresetSounds(){
  const addAll = (list, category) => {
    list.forEach(def => {
      const id = 'preset_' + soundCounter++;
      sounds[id] = { id, name: def.name, buffer: def.gen(), isCustom: false, category };
    });
  };
  addAll(PRESET_DRUMS, 'drums');
  addAll(PRESET_BASS, 'melodic');
  addAll(PRESET_GUITAR, 'guitar');
  addAll(PRESET_SYNTH, 'synth');
  addAll(PRESET_PIANO, 'piano');
  addAll(PRESET_FLUTE, 'flute');
  addAll(PRESET_PAD, 'pad');
}

// ---- Ses çalma ----
function playBuffer(buffer, destination, volume){
  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  const gain = audioCtx.createGain();
  gain.gain.value = volume !== undefined ? volume : 0.9;
  src.connect(gain);
  gain.connect(audioCtx.destination);
  if (destination) gain.connect(destination);
  src.start();
  return src;
}

function playPad(padIndex, destination){
  const pad = pads[padIndex];
  if (!pad) return;
  playBuffer(pad.buffer, destination, pad.volume);
  flashPad(padIndex);
}

function flashPad(padIndex){
  const el = document.querySelector(`.pad[data-index="${padIndex}"]`);
  if (!el) return;
  el.classList.add('active');
  setTimeout(() => el.classList.remove('active'), 130);
}

// ---- UI: ses listeleri (katlanabilir enstrüman grupları) ----
const GROUP_DEFS = [
  { key: 'drums', label: 'Davul & Perküsyon', defaultOpen: true },
  { key: 'melodic', label: 'Bas', defaultOpen: false },
  { key: 'guitar', label: 'Gitar', defaultOpen: false },
  { key: 'piano', label: 'Piyano', defaultOpen: false },
  { key: 'synth', label: 'Synth', defaultOpen: false },
  { key: 'flute', label: 'Flüt', defaultOpen: false },
  { key: 'pad', label: 'Ambient Pad', defaultOpen: false },
];

let groupOpenState = {}; // key -> bool, ilk render'da defaultOpen ile dolduruluyor

function makeSoundChip(s){
  const chip = document.createElement('div');
  chip.className = 'sound-chip';
  chip.draggable = true;
  chip.dataset.soundId = s.id;

  chip.innerHTML = `
    <button class="chip-play" aria-label="Önizle">
      <svg viewBox="0 0 24 24" width="14" height="14"><polygon points="5,3 19,12 5,21" fill="currentColor"/></svg>
    </button>
    <span class="chip-name">${escapeHtml(s.name)}</span>
    ${s.isCustom ? '<button class="chip-del" aria-label="Sil">×</button>' : ''}
  `;

  chip.querySelector('.chip-play').addEventListener('click', (e) => {
    e.stopPropagation();
    playBuffer(s.buffer);
  });

  if (s.isCustom){
    chip.querySelector('.chip-del').addEventListener('click', (e) => {
      e.stopPropagation();
      delete sounds[s.id];
      renderSoundLists();
    });
  }

  chip.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', s.id);
    chip.classList.add('dragging');
  });
  chip.addEventListener('dragend', () => chip.classList.remove('dragging'));

  return chip;
}

function renderSoundLists(){
  const groupsContainer = document.getElementById('instrumentGroups');
  const customList = document.getElementById('customList');
  groupsContainer.innerHTML = '';
  customList.innerHTML = '';

  const soundsByCategory = {};
  Object.values(sounds).forEach(s => {
    if (s.isCustom) return;
    (soundsByCategory[s.category] = soundsByCategory[s.category] || []).push(s);
  });

  GROUP_DEFS.forEach(def => {
    if (groupOpenState[def.key] === undefined) groupOpenState[def.key] = def.defaultOpen;

    const group = document.createElement('div');
    group.className = 'instrument-group' + (groupOpenState[def.key] ? ' open' : '');

    const header = document.createElement('button');
    header.className = 'instrument-group-header';
    header.innerHTML = `<span>${escapeHtml(def.label)}</span><span class="chevron">›</span>`;
    header.addEventListener('click', () => {
      groupOpenState[def.key] = !groupOpenState[def.key];
      renderSoundLists();
    });

    const body = document.createElement('div');
    body.className = 'instrument-group-body';
    (soundsByCategory[def.key] || []).forEach(s => body.appendChild(makeSoundChip(s)));

    group.appendChild(header);
    group.appendChild(body);
    groupsContainer.appendChild(group);
  });

  let hasCustom = false;
  Object.values(sounds).forEach(s => {
    if (!s.isCustom) return;
    hasCustom = true;
    customList.appendChild(makeSoundChip(s));
  });

  if (!hasCustom){
    customList.innerHTML = '<p class="empty-hint">Henüz kayıt yok</p>';
  }
}

function escapeHtml(str){
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ---- UI: launchpad ızgarası ----
function renderLaunchGrid(){
  const grid = document.getElementById('launchGrid');
  grid.innerHTML = '';
  for (let i = 0; i < NUM_PADS; i++){
    const pad = document.createElement('div');
    pad.className = 'pad';
    pad.dataset.index = i;
    pad.tabIndex = 0;
    pad.setAttribute('role', 'button');

    const assigned = pads[i];
    if (assigned){
      pad.classList.add('loaded');
      pad.innerHTML = `
        <span class="pad-led"></span>
        <span class="pad-label">${escapeHtml(assigned.name)}</span>
        <input type="range" class="pad-vol" min="0" max="1" step="0.05" value="${assigned.volume}" aria-label="Ses seviyesi: ${escapeHtml(assigned.name)}">
      `;
      const volSlider = pad.querySelector('.pad-vol');
      volSlider.addEventListener('click', (e) => e.stopPropagation());
      volSlider.addEventListener('input', (e) => {
        pads[i].volume = parseFloat(e.target.value);
      });
    } else {
      pad.innerHTML = `<span class="pad-led"></span><span class="pad-empty-icon">+</span>`;
    }

    pad.addEventListener('click', () => {
      if (mode === 'perform'){
        playPad(i);
      }
    });
    pad.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && mode === 'perform'){
        e.preventDefault();
        playPad(i);
      }
    });

    pad.addEventListener('dragover', (e) => { e.preventDefault(); pad.classList.add('drag-over'); });
    pad.addEventListener('dragleave', () => pad.classList.remove('drag-over'));
    pad.addEventListener('drop', (e) => {
      e.preventDefault();
      pad.classList.remove('drag-over');
      const soundId = e.dataTransfer.getData('text/plain');
      const sound = sounds[soundId];
      if (!sound) return;
      pads[i] = { name: sound.name, buffer: sound.buffer, soundId, volume: 0.9 };
      renderLaunchGrid();
      renderSequencer();
      showToast(`"${sound.name}" → Pad ${i + 1}'e atandı`);
    });

    grid.appendChild(pad);
  }
}

// ---- UI: sequencer ----
function ensureTrackForPad(padIndex){
  let track = sequencerTracks.find(t => t.padIndex === padIndex);
  if (!track){
    track = { padIndex, steps: Array(NUM_STEPS).fill(false) };
    sequencerTracks.push(track);
  }
  return track;
}

function renderSequencer(){
  const container = document.getElementById('seqTracks');
  container.innerHTML = '';

  const loadedPadIndices = pads.map((p, i) => p ? i : null).filter(i => i !== null);

  if (loadedPadIndices.length === 0){
    container.innerHTML = '<p class="seq-empty-hint">Önce launchpad\'a bir ses ata, sonra burada ritim kurabilirsin.</p>';
    return;
  }

  loadedPadIndices.forEach(padIndex => {
    const track = ensureTrackForPad(padIndex);
    const row = document.createElement('div');
    row.className = 'seq-track';

    const label = document.createElement('div');
    label.className = 'seq-track-label';
    label.textContent = pads[padIndex].name;
    row.appendChild(label);

    const stepsWrap = document.createElement('div');
    stepsWrap.className = 'seq-steps';

    track.steps.forEach((on, stepIdx) => {
      const stepEl = document.createElement('div');
      stepEl.className = 'seq-step' + (on ? ' on' : '');
      stepEl.dataset.step = stepIdx;
      stepEl.addEventListener('click', () => {
        track.steps[stepIdx] = !track.steps[stepIdx];
        stepEl.classList.toggle('on');
      });
      stepsWrap.appendChild(stepEl);
    });

    row.appendChild(stepsWrap);
    container.appendChild(row);
  });

  // remove tracks whose pad got cleared (not currently possible via UI, but safe)
  sequencerTracks = sequencerTracks.filter(t => pads[t.padIndex]);
}

function highlightStep(step){
  document.querySelectorAll('.seq-step').forEach(el => el.classList.remove('playing'));
  document.querySelectorAll(`.seq-step[data-step="${step}"]`).forEach(el => el.classList.add('playing'));
}

// ---- Hazır ritim şablonları ----
// Desenler "Kick", "Snare" gibi pad adlarına göre eşleştirilir.
// Eğer kullanıcı o sesi bir pad'e atamamışsa, o satır boş geçilir.
const RHYTHM_PRESETS = {
  fourfloor: {
    'Kick':            [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0],
    'Hi-Hat Kapalı':   [0,0,1,0, 0,0,1,0, 0,0,1,0, 0,0,1,0],
    'Clap':            [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
    'Ride':            [0,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
  },
  hiphop: {
    'Kick':            [1,0,0,0, 0,0,1,0, 0,0,0,1, 0,0,0,0],
    'Snare':           [0,0,0,0, 1,0,0,0, 0,0,0,0, 1,0,0,0],
    'Hi-Hat Kapalı':   [1,0,1,0, 1,0,1,1, 1,0,1,0, 1,0,1,0],
    'Hi-Hat Açık':     [0,0,0,1, 0,0,0,0, 0,0,0,1, 0,0,0,0],
  },
  trap: {
    'Kick':            [1,0,0,0, 0,0,0,1, 0,0,1,0, 0,0,0,0],
    'Snare':           [0,0,0,0, 0,0,0,0, 0,0,0,0, 1,0,0,0],
    'Clap':            [0,0,0,0, 1,0,0,0, 0,0,0,0, 0,0,0,0],
    'Hi-Hat Kapalı':   [1,1,0,1, 1,1,0,1, 1,1,1,1, 0,1,1,0],
    'Hi-Hat Açık':     [0,0,1,0, 0,0,1,0, 0,0,0,0, 1,0,0,1],
  },
};

function applyRhythmPreset(presetKey){
  const pattern = RHYTHM_PRESETS[presetKey];
  if (!pattern) return;

  let matched = 0;
  pads.forEach((pad, padIndex) => {
    if (!pad) return;
    const steps = pattern[pad.name];
    if (!steps) return;
    const track = ensureTrackForPad(padIndex);
    track.steps = steps.map(v => !!v);
    matched++;
  });

  renderSequencer();

  if (matched === 0){
    showToast('Bu desen için önce ilgili sesleri (Kick, Snare, Hi-Hat...) bir pad\'e ata');
  } else {
    showToast(`Desen uygulandı — ${matched} ses eşleşti`);
  }
}

function clearSequencer(){
  sequencerTracks.forEach(t => t.steps.fill(false));
  renderSequencer();
  showToast('Sequencer temizlendi');
}

// =====================================================
// TIMELINE — basit çoklu track şarkı düzenleyici
// =====================================================

function createTimelineTrack(name){
  const track = { id: 'ttrack_' + timelineTrackCounter++, name, blocks: [] };
  timelineTracks.push(track);
  return track;
}

function findOrCreateTrackForSound(soundName){
  let track = timelineTracks.find(t => t.name === soundName);
  if (!track) track = createTimelineTrack(soundName);
  return track;
}

function addSoundBlockToTimeline(sound, trackId, startTime){
  const track = timelineTracks.find(t => t.id === trackId);
  if (!track) return;
  const duration = sound.buffer.duration;
  track.blocks.push({
    id: 'tblock_' + timelineBlockCounter++,
    kind: 'sound',
    soundId: sound.id,
    name: sound.name,
    buffer: sound.buffer,
    startTime: Math.max(0, startTime),
    duration,
  });
  renderTimeline();
}

function addLoopToTimeline(){
  if (sequencerTracks.length === 0 || sequencerTracks.every(t => t.steps.every(s => !s))){
    showToast('Önce sequencer\'da bir ritim kur');
    return;
  }

  // Loop'u tek bir "sanal track" olarak ekliyoruz; loop kendi içinde
  // birden fazla sesi (kick, snare, hi-hat...) barındırıyor.
  const stepDuration = 60 / bpm / 4; // saniye, 16'lık nota
  const loopDuration = stepDuration * NUM_STEPS;

  let loopTrack = timelineTracks.find(t => t.isLoopTrack);
  if (!loopTrack){
    loopTrack = createTimelineTrack('Loop / Ritim');
    loopTrack.isLoopTrack = true;
  }

  // yeni loop'u, o track'teki en son bloğun hemen ardına ekle
  const lastEnd = loopTrack.blocks.reduce((max, b) => Math.max(max, b.startTime + b.duration), 0);

  loopTrack.blocks.push({
    id: 'tblock_' + timelineBlockCounter++,
    kind: 'loop',
    name: `Loop (${bpm} BPM)`,
    startTime: lastEnd,
    duration: loopDuration,
    loopSteps: sequencerTracks.map(t => ({ padIndex: t.padIndex, steps: [...t.steps] })),
    loopBpm: bpm,
    loopStepDuration: stepDuration,
  });

  renderTimeline();
  showToast('Loop şarkıya eklendi');
}

function deleteTimelineBlock(trackId, blockId){
  const track = timelineTracks.find(t => t.id === trackId);
  if (!track) return;
  track.blocks = track.blocks.filter(b => b.id !== blockId);
  renderTimeline();
}

function deleteTimelineTrack(trackId){
  timelineTracks = timelineTracks.filter(t => t.id !== trackId);
  renderTimeline();
}

function buildRuler(){
  const ruler = document.getElementById('timelineRuler');
  ruler.innerHTML = '';
  const spacer = document.createElement('div');
  spacer.style.width = '110px';
  spacer.style.flexShrink = '0';
  spacer.style.position = 'sticky';
  spacer.style.left = '0';
  spacer.style.background = 'var(--ink)';
  spacer.style.zIndex = '3';
  ruler.appendChild(spacer);

  for (let s = 0; s < TIMELINE_TOTAL_SECONDS; s++){
    const tick = document.createElement('div');
    tick.className = 'ruler-tick';
    tick.style.width = PIXELS_PER_SECOND + 'px';
    if (s % 5 === 0) tick.textContent = s + 's';
    ruler.appendChild(tick);
  }
}

function renderTimeline(){
  const container = document.getElementById('timelineTracks');
  container.innerHTML = '';

  if (timelineTracks.length === 0){
    container.innerHTML = '<p class="timeline-empty-hint">Henüz şarkında bir şey yok. Sol panelden bir ses sürükle, ya da sequencer\'da bir loop kurup "Şarkıya Ekle" de.</p>';
    return;
  }

  timelineTracks.forEach(track => {
    const row = document.createElement('div');
    row.className = 'timeline-track';

    const label = document.createElement('div');
    label.className = 'timeline-track-label';
    label.innerHTML = `<span class="track-name">${escapeHtml(track.name)}</span><button class="timeline-track-del" aria-label="Track'i sil">×</button>`;
    label.querySelector('.timeline-track-del').addEventListener('click', () => deleteTimelineTrack(track.id));
    row.appendChild(label);

    const lane = document.createElement('div');
    lane.className = 'timeline-track-lane';
    lane.style.width = (TIMELINE_TOTAL_SECONDS * PIXELS_PER_SECOND) + 'px';
    lane.dataset.trackId = track.id;

    track.blocks.forEach(block => {
      const blockEl = document.createElement('div');
      blockEl.className = 'timeline-block' + (block.kind === 'loop' ? ' loop-block' : '');
      blockEl.style.left = (block.startTime * PIXELS_PER_SECOND) + 'px';
      blockEl.style.width = Math.max(20, block.duration * PIXELS_PER_SECOND) + 'px';
      blockEl.dataset.blockId = block.id;
      blockEl.draggable = true;
      blockEl.innerHTML = `<span class="block-name">${escapeHtml(block.name)}</span><button class="block-del" aria-label="Sil">×</button>`;

      blockEl.querySelector('.block-del').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteTimelineBlock(track.id, block.id);
      });

      blockEl.addEventListener('dragstart', (e) => {
        const rect = blockEl.getBoundingClientRect();
        draggedBlock = { trackId: track.id, blockId: block.id, grabOffsetPx: e.clientX - rect.left };
        e.dataTransfer.setData('text/plain', 'timeline-move'); // sadece dragstart'ı geçerli kılmak için
        blockEl.style.opacity = '0.4';
      });
      blockEl.addEventListener('dragend', () => {
        blockEl.style.opacity = '1';
        draggedBlock = null;
      });

      lane.appendChild(blockEl);
    });

    lane.addEventListener('dragover', (e) => {
      e.preventDefault();
      lane.classList.add('drag-over');
    });
    lane.addEventListener('dragleave', () => lane.classList.remove('drag-over'));
    lane.addEventListener('drop', (e) => {
      e.preventDefault();
      lane.classList.remove('drag-over');
      const laneRect = lane.getBoundingClientRect();

      if (draggedBlock){
        // mevcut bir bloğu taşıyoruz (aynı veya farklı track'e)
        const sourceTrack = timelineTracks.find(t => t.id === draggedBlock.trackId);
        const blockIdx = sourceTrack ? sourceTrack.blocks.findIndex(b => b.id === draggedBlock.blockId) : -1;
        if (blockIdx === -1) return;
        const block = sourceTrack.blocks[blockIdx];

        const dropX = e.clientX - laneRect.left - draggedBlock.grabOffsetPx;
        const newStart = Math.max(0, dropX / PIXELS_PER_SECOND);

        sourceTrack.blocks.splice(blockIdx, 1);
        block.startTime = newStart;
        track.blocks.push(block);

        draggedBlock = null;
        renderTimeline();
        return;
      }

      // sol panelden yeni bir ses sürükleniyor
      const soundId = e.dataTransfer.getData('text/plain');
      const sound = sounds[soundId];
      if (!sound) return;
      const dropX = e.clientX - laneRect.left;
      const startTime = Math.max(0, dropX / PIXELS_PER_SECOND);
      addSoundBlockToTimeline(sound, track.id, startTime);
      showToast(`"${sound.name}" şarkıya eklendi`);
    });

    row.appendChild(lane);
    container.appendChild(row);
  });
}

// "+ Yeni Track" — sol panelden gelecek herhangi bir ses için boş bir track açar
function addEmptyTimelineTrack(){
  createTimelineTrack('Yeni Track');
  renderTimeline();
}

function clearTimeline(){
  timelineTracks = [];
  renderTimeline();
  showToast('Şarkı temizlendi');
}

// Bütün timeline'ı baştan çalıyor: her bloğu kendi zamanında tetikler
function playTimeline(){
  if (isTimelinePlaying) return;
  if (timelineTracks.every(t => t.blocks.length === 0)){
    showToast('Şarkıda henüz bir blok yok');
    return;
  }

  isTimelinePlaying = true;
  timelineStartCtxTime = audioCtx.currentTime;
  const scheduledTimeouts = [];

  timelineTracks.forEach(track => {
    track.blocks.forEach(block => {
      if (block.kind === 'loop'){
        // loop içindeki her adımı kendi zamanına göre tetikle
        block.loopSteps.forEach(stepTrack => {
          const pad = pads[stepTrack.padIndex];
          if (!pad) return;
          stepTrack.steps.forEach((on, stepIdx) => {
            if (!on) return;
            const t = block.startTime + stepIdx * block.loopStepDuration;
            const timeoutId = setTimeout(() => {
              if (!isTimelinePlaying) return;
              playBuffer(pad.buffer, mixDestination, pad.volume);
            }, t * 1000);
            scheduledTimeouts.push(timeoutId);
          });
        });
      } else {
        const timeoutId = setTimeout(() => {
          if (!isTimelinePlaying) return;
          playBuffer(block.buffer, mixDestination, 0.9);
        }, block.startTime * 1000);
        scheduledTimeouts.push(timeoutId);
      }
    });
  });

  window._timelineScheduled = scheduledTimeouts;

  document.getElementById('playBtn').classList.add('playing');
  animateTimelinePlayhead();

  // şarkının en uzun bloğundan biraz fazla sürede otomatik dur
  const totalDuration = Math.max(4, ...timelineTracks.flatMap(t => t.blocks.map(b => b.startTime + b.duration)));
  setTimeout(() => { if (isTimelinePlaying) stopTimeline(); }, (totalDuration + 0.3) * 1000);
}

function stopTimeline(){
  isTimelinePlaying = false;
  if (window._timelineScheduled) window._timelineScheduled.forEach(id => clearTimeout(id));
  document.getElementById('playBtn').classList.remove('playing');
  cancelAnimationFrame(timelinePlayheadRAF);
  const playhead = document.getElementById('timelinePlayhead');
  playhead.style.height = '0px';
}

function animateTimelinePlayhead(){
  const playhead = document.getElementById('timelinePlayhead');
  const wrap = document.querySelector('.timeline-wrap');
  playhead.style.height = wrap.scrollHeight + 'px';

  function step(){
    if (!isTimelinePlaying) return;
    const elapsed = audioCtx.currentTime - timelineStartCtxTime;
    playhead.style.left = (134 + elapsed * PIXELS_PER_SECOND) + 'px';
    timelinePlayheadRAF = requestAnimationFrame(step);
  }
  step();
}

// ---- Sequencer çalma motoru ----
function startSequencer(){
  if (isPlaying) return;
  isPlaying = true;
  currentStep = 0;
  document.getElementById('previewLoopBtn').classList.add('playing');
  tick();
}

function tick(){
  if (!isPlaying) return;
  const stepDuration = (60 / bpm / 4) * 1000; // 16th notes

  sequencerTracks.forEach(track => {
    if (track.steps[currentStep]){
      playPad(track.padIndex, mixDestination);
    }
  });
  highlightStep(currentStep);

  currentStep = (currentStep + 1) % NUM_STEPS;
  schedulerTimer = setTimeout(tick, stepDuration);
}

function stopSequencer(){
  isPlaying = false;
  clearTimeout(schedulerTimer);
  document.getElementById('previewLoopBtn').classList.remove('playing');
  document.querySelectorAll('.seq-step').forEach(el => el.classList.remove('playing'));
}

// ---- Mikrofon kaydı (yeni ses eklemek için) ----
async function toggleSoundRecording(){
  const btn = document.getElementById('recordSoundBtn');

  if (!isRecordingSound){
    try{
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (e) => recordedChunks.push(e.data);
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(recordedChunks, { type: 'audio/webm' });
        const arrayBuffer = await blob.arrayBuffer();
        try{
          const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
          const id = 'custom_' + soundCounter++;
          const name = 'Kayıt ' + (Object.values(sounds).filter(s => s.isCustom).length + 1);
          sounds[id] = { id, name, buffer: audioBuffer, isCustom: true };
          renderSoundLists();
          showToast(`"${name}" kaydedildi — listeden bir pad'e sürükle`);
        } catch(err){
          showToast('Kayıt işlenemedi, tekrar dener misin?');
        }
      };
      mediaRecorder.start();
      isRecordingSound = true;
      btn.classList.add('recording');
      document.getElementById('recordSoundLabel').textContent = 'Kaydı Durdur (tıkla)';
    } catch(err){
      showToast('Mikrofon izni gerekiyor');
    }
  } else {
    mediaRecorder.stop();
    isRecordingSound = false;
    btn.classList.remove('recording');
    document.getElementById('recordSoundLabel').textContent = 'Yeni Ses Kaydet';
  }
}

// ---- Beat'i (mix'i) indirme ----
function setupMixRecording(){
  mixDestination = audioCtx.createMediaStreamDestination();
}

async function recordAndDownloadMix(){
  if (timelineTracks.every(t => t.blocks.length === 0)){
    showToast('Önce şarkıya bir şey ekle (loop veya ses sürükle)');
    return;
  }

  const totalDuration = Math.max(4, ...timelineTracks.flatMap(t => t.blocks.map(b => b.startTime + b.duration)));
  showToast(`Şarkı kaydediliyor (${Math.ceil(totalDuration)} sn)...`);

  mixChunks = [];
  mixRecorder = new MediaRecorder(mixDestination.stream);
  mixRecorder.ondataavailable = (e) => mixChunks.push(e.data);
  mixRecorder.onstop = () => {
    const blob = new Blob(mixChunks, { type: 'audio/webm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pedboard-sarki.webm';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Şarkı indirildi!');
  };

  mixRecorder.start();
  playTimeline();

  setTimeout(() => {
    mixRecorder.stop();
  }, (totalDuration + 0.5) * 1000);
}

// ---- Toast ----
let toastTimer = null;
function showToast(msg){
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

// ---- Mode switching ----
function setMode(newMode){
  mode = newMode;
  document.getElementById('modePerform').classList.toggle('active', mode === 'perform');
  document.getElementById('modeSequence').classList.toggle('active', mode === 'sequence');
}

// ---- Olay bağlama (event listeners) ----
function bindEvents(){
  document.getElementById('playBtn').addEventListener('click', () => {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    playTimeline();
  });
  document.getElementById('stopBtn').addEventListener('click', () => {
    stopTimeline();
    stopSequencer();
  });

  document.getElementById('bpm').addEventListener('input', (e) => {
    bpm = parseInt(e.target.value, 10);
    document.getElementById('bpmValue').textContent = bpm + ' BPM';
  });

  document.getElementById('recordSoundBtn').addEventListener('click', () => {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    toggleSoundRecording();
  });

  document.getElementById('recordMixBtn').addEventListener('click', () => {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    recordAndDownloadMix();
  });

  document.getElementById('modePerform').addEventListener('click', () => setMode('perform'));
  document.getElementById('modeSequence').addEventListener('click', () => setMode('sequence'));

  document.querySelectorAll('.preset-chip[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => applyRhythmPreset(btn.dataset.preset));
  });
  document.getElementById('seqClearBtn').addEventListener('click', clearSequencer);

  document.getElementById('addLoopBtn').addEventListener('click', () => {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    addLoopToTimeline();
  });
  document.getElementById('addTrackBtn').addEventListener('click', addEmptyTimelineTrack);
  document.getElementById('timelineClearBtn').addEventListener('click', clearTimeline);

  document.getElementById('previewLoopBtn').addEventListener('click', () => {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const btn = document.getElementById('previewLoopBtn');
    if (isPlaying){
      stopSequencer();
      btn.classList.remove('playing');
    } else {
      if (sequencerTracks.length === 0 || sequencerTracks.every(t => t.steps.every(s => !s))){
        showToast('Önce sequencer\'da bir ritim kur');
        return;
      }
      startSequencer();
      btn.classList.add('playing');
    }
  });
}

// ---- Başlangıç ----
function init(){
  buildPresetSounds();
  setupMixRecording();
  renderSoundLists();
  renderLaunchGrid();
  renderSequencer();
  buildRuler();
  renderTimeline();
  bindEvents();
}

init();
