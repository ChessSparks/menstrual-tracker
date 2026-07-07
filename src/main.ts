import './style.css';
import wreathUrl from './images/flower-wreath.png';
import { initBgScene, setBgPhaseColor } from './bgScene';

/* ---------------------------------------------------------------- */
/*  Types & storage                                                  */
/* ---------------------------------------------------------------- */

interface Settings { cycleLength: number; periodLength: number; }
interface SymptomEntry { flow: string | null; moods: string[]; symptoms: string[]; }
type SymptomMap = Record<string, SymptomEntry>;

const LS_SETTINGS = 'katka_settings';
const LS_PERIOD_DAYS = 'katka_periodDays';
const LS_SYMPTOMS = 'katka_symptoms';
const LS_PHOTO = 'katka_photo';

const defaultSettings: Settings = { cycleLength: 28, periodLength: 5 };

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_SETTINGS) || 'null');
    if (raw && typeof raw.cycleLength === 'number' && typeof raw.periodLength === 'number') return raw;
  } catch (e) { /* ignore corrupt data */ }
  return { ...defaultSettings };
}
function saveSettings(s: Settings) { localStorage.setItem(LS_SETTINGS, JSON.stringify(s)); }

function loadPeriodDays(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PERIOD_DAYS) || 'null');
    if (Array.isArray(raw)) return new Set(raw);
  } catch (e) { /* ignore corrupt data */ }
  return new Set();
}
function savePeriodDays(set: Set<string>) { localStorage.setItem(LS_PERIOD_DAYS, JSON.stringify([...set].sort())); }

function loadSymptoms(): SymptomMap {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_SYMPTOMS) || 'null');
    if (raw && typeof raw === 'object') return raw;
  } catch (e) { /* ignore corrupt data */ }
  return {};
}
function saveSymptoms(obj: SymptomMap) { localStorage.setItem(LS_SYMPTOMS, JSON.stringify(obj)); }

function loadPhoto(): string | null { return localStorage.getItem(LS_PHOTO); }
function savePhoto(dataUrl: string) { localStorage.setItem(LS_PHOTO, dataUrl); }
function removePhoto() { localStorage.removeItem(LS_PHOTO); }

let settings = loadSettings();
let periodDays = loadPeriodDays();
let symptoms = loadSymptoms();
let photo = loadPhoto();

/* ---------------------------------------------------------------- */
/*  Date helpers                                                     */
/* ---------------------------------------------------------------- */

function startOfDay(d: Date): Date { const n = new Date(d); n.setHours(0, 0, 0, 0); return n; }
function toKey(d: Date): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function fromKey(k: string): Date { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(d: Date, n: number): Date { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
function diffDays(a: Date, b: Date): number { return Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86400000); }
function fmtShort(d: Date): string { return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); }
function fmtMonthDay(d: Date): string { return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
function fmtRange(start: Date, end: Date): string { return isSameDay(start, end) ? fmtMonthDay(start) : `${fmtMonthDay(start)} – ${fmtMonthDay(end)}`; }
function isSameDay(a: Date, b: Date): boolean { return toKey(a) === toKey(b); }

const TODAY = startOfDay(new Date());
let selectedDate = new Date(TODAY);

/* ---------------------------------------------------------------- */
/*  Cycle computation                                                 */
/* ---------------------------------------------------------------- */

interface PeriodRun { start: Date; end: Date; length: number; }

type Phase = 'period' | 'ovulation' | 'fertile' | 'follicular' | 'luteal' | 'none';

interface CycleInfo {
  runs: PeriodRun[];
  lastPeriodStart: Date | null;
  cycleDay: number | null;
  phase: Phase;
  nextPeriod: Date | null;
  nextPeriodEnd: Date | null;
  fertileStartDate: Date | null;
  fertileEndDate: Date | null;
  ovulationDate: Date | null;
  cycleLength: number;
  periodLength: number;
  ovulationDay: number;
  fertileStart: number;
  fertileEnd: number;
}

function getPeriodRuns(): PeriodRun[] {
  const keys = [...periodDays].sort();
  const runs: PeriodRun[] = [];
  let cur: PeriodRun | null = null;
  for (const k of keys) {
    const d = fromKey(k);
    if (cur && diffDays(d, cur.end) === 1) {
      cur.end = d; cur.length++;
    } else {
      cur = { start: d, end: d, length: 1 };
      runs.push(cur);
    }
  }
  return runs;
}

function computeCycleInfo(): CycleInfo {
  const runs = getPeriodRuns();
  const lastRun = runs.length ? runs[runs.length - 1] : null;
  const cycleLength = settings.cycleLength;
  const periodLength = settings.periodLength;
  const ovulationDay = Math.max(periodLength + 1, cycleLength - 14);
  const fertileStart = Math.max(periodLength + 1, ovulationDay - 5);
  const fertileEnd = ovulationDay + 1;

  if (!lastRun) {
    return {
      runs, lastPeriodStart: null, cycleDay: null, phase: 'none', nextPeriod: null, nextPeriodEnd: null,
      fertileStartDate: null, fertileEndDate: null, ovulationDate: null,
      cycleLength, periodLength, ovulationDay, fertileStart, fertileEnd
    };
  }

  const lastPeriodStart = lastRun.start;
  const daysSince = diffDays(TODAY, lastPeriodStart);
  const cycleDay = ((daysSince % cycleLength) + cycleLength) % cycleLength + 1;

  let nextPeriod = new Date(lastPeriodStart);
  while (diffDays(nextPeriod, TODAY) <= 0) nextPeriod = addDays(nextPeriod, cycleLength);
  const nextPeriodEnd = addDays(nextPeriod, periodLength - 1);

  const cycleIndex = Math.floor(daysSince / cycleLength);
  const currentCycleStart = addDays(lastPeriodStart, cycleIndex * cycleLength);
  const fertileStartDate = addDays(currentCycleStart, fertileStart - 1);
  const fertileEndDate = addDays(currentCycleStart, fertileEnd - 1);
  const ovulationDate = addDays(currentCycleStart, ovulationDay - 1);

  let phase: Phase;
  if (cycleDay <= periodLength) phase = 'period';
  else if (cycleDay === ovulationDay) phase = 'ovulation';
  else if (cycleDay >= fertileStart && cycleDay <= fertileEnd) phase = 'fertile';
  else if (cycleDay < fertileStart) phase = 'follicular';
  else phase = 'luteal';

  return {
    runs, lastPeriodStart, cycleDay, phase, nextPeriod, nextPeriodEnd,
    fertileStartDate, fertileEndDate, ovulationDate,
    cycleLength, periodLength, ovulationDay, fertileStart, fertileEnd
  };
}

function phaseForDayIndex(dayIndex1: number, info: CycleInfo): Phase {
  const { periodLength, ovulationDay, fertileStart, fertileEnd } = info;
  if (dayIndex1 <= periodLength) return 'period';
  if (dayIndex1 === ovulationDay) return 'ovulation';
  if (dayIndex1 >= fertileStart && dayIndex1 <= fertileEnd) return 'fertile';
  if (dayIndex1 < fertileStart) return 'follicular';
  return 'luteal';
}

const PHASE_LABEL: Record<Phase, string> = {
  period: 'Period', ovulation: 'Ovulation day', fertile: 'Fertile window',
  follicular: 'Follicular phase', luteal: 'Luteal phase', none: 'Welcome'
};
const PHASE_SUB: Record<Phase, string> = {
  period: 'Take it easy today', ovulation: 'Peak fertility today', fertile: 'High chance of conception',
  follicular: 'Energy building up', luteal: 'Winding down before your period', none: 'Log your period to begin tracking'
};
const PHASE_COLOR: Record<Phase, string> = {
  period: '#ff1f49', fertile: '#fb627e', ovulation: '#bd3951',
  follicular: '#fcd4ca', luteal: '#fcd4ca', none: '#6d1b34'
};

const MOOD_DISPLAY: Record<string, string> = {
  happy: '😊 Happy', calm: '😌 Calm', sensitive: '🥺 Sensitive',
  sad: '😢 Sad', irritated: '😠 Irritated', anxious: '😰 Anxious'
};
const SYMPTOM_DISPLAY: Record<string, string> = {
  cramps: 'Cramps', headache: 'Headache', bloating: 'Bloating', fatigue: 'Fatigue', acne: 'Acne',
  backache: 'Backache', tender: 'Tender breasts', cravings: 'Cravings', nausea: 'Nausea', insomnia: 'Insomnia'
};

function computePeriodInsights(info: CycleInfo) {
  const moodTally: Record<string, number> = {};
  const symptomTally: Record<string, number> = {};
  for (const run of info.runs) {
    let d = new Date(run.start);
    while (diffDays(run.end, d) >= 0) {
      const entry = symptoms[toKey(d)];
      if (entry) {
        for (const m of entry.moods || []) moodTally[m] = (moodTally[m] || 0) + 1;
        for (const s of entry.symptoms || []) symptomTally[s] = (symptomTally[s] || 0) + 1;
      }
      d = addDays(d, 1);
    }
  }
  const avgLength = info.runs.length
    ? Math.round(info.runs.reduce((sum, r) => sum + r.length, 0) / info.runs.length)
    : settings.periodLength;
  return { moodTally, symptomTally, avgLength };
}

/* ---------------------------------------------------------------- */
/*  Ring rendering (flat SVG, no 3D)                                 */
/* ---------------------------------------------------------------- */

const RING_R = 130;
const CIRC = 2 * Math.PI * RING_R;

const wheelCenter = document.getElementById('wheelCenter') as HTMLDivElement;
const todayMarker = document.getElementById('todayMarker') as unknown as SVGCircleElement;
const selectedMarker = document.getElementById('selectedMarker') as unknown as SVGCircleElement;
const symptomDotsGroup = document.getElementById('symptomDots') as unknown as SVGGElement;
const wreathImg = document.getElementById('wreathImg') as HTMLImageElement;
const centerPhoto = document.getElementById('centerPhoto') as HTMLImageElement;

// The source PNG has an opaque white center/background rather than real
// alpha transparency, so flood-fill the white region starting from the
// center out to true transparency before using it as an overlay.
function makeWreathTransparent(url: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { data, width, height } = imageData;
      const isWhiteish = (idx: number) => data[idx] > 222 && data[idx + 1] > 222 && data[idx + 2] > 222;
      const visited = new Uint8Array(width * height);
      const stack: number[] = [(Math.floor(height / 2)) * width + Math.floor(width / 2)];
      while (stack.length) {
        const p = stack.pop()!;
        if (p < 0 || p >= width * height || visited[p]) continue;
        visited[p] = 1;
        const idx = p * 4;
        if (!isWhiteish(idx)) continue;
        data[idx + 3] = 0;
        const x = p % width;
        if (x > 0) stack.push(p - 1);
        if (x < width - 1) stack.push(p + 1);
        if (p >= width) stack.push(p - width);
        if (p < width * (height - 1)) stack.push(p + width);
      }
      ctx.putImageData(imageData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.src = url;
  });
}

makeWreathTransparent(wreathUrl).then((url) => { wreathImg.src = url; });

function setArc(id: string, startDay: number, endDay: number, cycleLength: number, color: string) {
  const el = document.getElementById(id) as unknown as SVGCircleElement;
  const len = endDay - startDay + 1;
  if (len <= 0) {
    el.style.stroke = 'transparent';
    el.style.strokeDasharray = `0 ${CIRC}`;
    return;
  }
  const gap = cycleLength > 1 ? 3 : 0;
  const arcLen = Math.max(0, (len / cycleLength) * CIRC - gap);
  el.style.stroke = color;
  el.style.strokeDasharray = `${arcLen} ${CIRC - arcLen}`;
  el.style.strokeDashoffset = `${-((startDay - 1) / cycleLength) * CIRC}`;
}

function pointOnRing(dayIndex0: number, cycleLength: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (dayIndex0 / cycleLength) * Math.PI * 2;
  return { x: 150 + RING_R * Math.cos(angle), y: 150 + RING_R * Math.sin(angle) };
}

function renderRing(info: CycleInfo) {
  const { cycleLength, periodLength, ovulationDay, fertileStart, fertileEnd, phase } = info;

  if (!info.lastPeriodStart) {
    ['segPeriod', 'segFollicular', 'segFertile', 'segOvulation', 'segLuteal'].forEach(id => {
      const el = document.getElementById(id) as unknown as SVGCircleElement;
      el.style.stroke = 'transparent';
      el.style.strokeDasharray = `0 ${CIRC}`;
    });
    todayMarker.style.display = 'none';
    selectedMarker.style.display = 'none';
    symptomDotsGroup.innerHTML = '';
  } else {
    setArc('segPeriod', 1, periodLength, cycleLength, PHASE_COLOR.period);
    setArc('segFollicular', periodLength + 1, fertileStart - 1, cycleLength, PHASE_COLOR.follicular);
    setArc('segFertile', fertileStart, fertileEnd, cycleLength, PHASE_COLOR.fertile);
    setArc('segLuteal', fertileEnd + 1, cycleLength, cycleLength, PHASE_COLOR.luteal);
    setArc('segOvulation', ovulationDay, ovulationDay, cycleLength, PHASE_COLOR.ovulation);

    const anchor = info.lastPeriodStart;
    const todayIdx = ((diffDays(TODAY, anchor) % cycleLength) + cycleLength) % cycleLength;
    const todayPt = pointOnRing(todayIdx, cycleLength);
    todayMarker.style.display = '';
    todayMarker.setAttribute('cx', String(todayPt.x));
    todayMarker.setAttribute('cy', String(todayPt.y));

    const selDiff = diffDays(selectedDate, anchor);
    const selectedInWindow = selDiff >= 0 && selDiff < cycleLength;
    if (selectedInWindow && !isSameDay(selectedDate, TODAY)) {
      const selPt = pointOnRing(selDiff, cycleLength);
      selectedMarker.style.display = '';
      selectedMarker.setAttribute('cx', String(selPt.x));
      selectedMarker.setAttribute('cy', String(selPt.y));
    } else {
      selectedMarker.style.display = 'none';
    }

    symptomDotsGroup.innerHTML = '';
    for (const key of Object.keys(symptoms)) {
      const d = fromKey(key);
      const diff = diffDays(d, anchor);
      if (diff < 0 || diff >= cycleLength) continue;
      const pt = pointOnRing(diff, cycleLength);
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', String(pt.x));
      dot.setAttribute('cy', String(pt.y));
      dot.setAttribute('r', '3.5');
      dot.setAttribute('class', 'symptom-dot');
      symptomDotsGroup.appendChild(dot);
    }
  }

  document.documentElement.style.setProperty('--phase-color', PHASE_COLOR[phase]);
  wheelCenter.setAttribute('data-phase', phase);
  setBgPhaseColor(PHASE_COLOR[phase]);
}

/* ---------------------------------------------------------------- */
/*  UI wiring                                                        */
/* ---------------------------------------------------------------- */

const centerPhase = document.getElementById('centerPhase') as HTMLDivElement;
const centerDay = document.getElementById('centerDay') as HTMLDivElement;
const centerSub = document.getElementById('centerSub') as HTMLDivElement;
const dayLabel = document.getElementById('dayLabel') as HTMLDivElement;
const cycleLenValue = document.getElementById('cycleLenValue') as HTMLDivElement;
const periodLenValue = document.getElementById('periodLenValue') as HTMLDivElement;
const predPeriodValue = document.getElementById('predPeriodValue') as HTMLDivElement;
const predFertileValue = document.getElementById('predFertileValue') as HTMLDivElement;
const predOvulationValue = document.getElementById('predOvulationValue') as HTMLDivElement;
const historyList = document.getElementById('historyList') as HTMLDivElement;
const historyCount = document.getElementById('historyCount') as HTMLSpanElement;
const periodBtnLabel = document.getElementById('periodBtnLabel') as HTMLSpanElement;
const logPeriodBtn = document.getElementById('logPeriodBtn') as HTMLButtonElement;

function refreshAll() {
  const info = computeCycleInfo();

  centerPhase.textContent = PHASE_LABEL[info.phase];
  centerDay.textContent = info.cycleDay ? `Day ${info.cycleDay}` : '–';
  centerSub.textContent = PHASE_SUB[info.phase];

  cycleLenValue.textContent = `${settings.cycleLength} days`;
  periodLenValue.textContent = `${settings.periodLength} days`;

  predPeriodValue.textContent = (info.nextPeriod && info.nextPeriodEnd) ? fmtRange(info.nextPeriod, info.nextPeriodEnd) : '–';
  predFertileValue.textContent = (info.fertileStartDate && info.fertileEndDate) ? fmtRange(info.fertileStartDate, info.fertileEndDate) : '–';
  predOvulationValue.textContent = info.ovulationDate ? fmtMonthDay(info.ovulationDate) : '–';

  const isToday = isSameDay(selectedDate, TODAY);
  dayLabel.textContent = isToday ? 'Today' : fmtShort(selectedDate);

  const loggedToday = periodDays.has(toKey(selectedDate));
  periodBtnLabel.textContent = loggedToday ? 'Unlog Period' : 'Log Period';
  logPeriodBtn.classList.toggle('logged', loggedToday);

  if (photo) { centerPhoto.src = photo; wheelCenter.classList.add('has-photo'); }
  else { centerPhoto.removeAttribute('src'); wheelCenter.classList.remove('has-photo'); }
  removePhotoBtn.style.display = photo ? '' : 'none';

  renderRing(info);
  renderHistory(info);
}

interface HistoryEntry {
  sortDate: Date;
  type: 'period' | 'symptom';
  label: string;
  detail: string;
  onDelete: () => void;
}

function renderHistory(info: CycleInfo) {
  const entries: HistoryEntry[] = [];

  for (const run of info.runs) {
    entries.push({
      type: 'period', sortDate: run.start,
      label: run.length > 1 ? `${fmtMonthDay(run.start)} – ${fmtMonthDay(run.end)}` : fmtMonthDay(run.start),
      detail: `Period · ${run.length} day${run.length > 1 ? 's' : ''}`,
      onDelete: () => {
        let d = new Date(run.start);
        while (diffDays(run.end, d) >= 0) { periodDays.delete(toKey(d)); d = addDays(d, 1); }
        savePeriodDays(periodDays);
        refreshAll();
      }
    });
  }

  for (const key of Object.keys(symptoms)) {
    const entry = symptoms[key];
    const parts: string[] = [];
    if (entry.flow) parts.push(entry.flow[0].toUpperCase() + entry.flow.slice(1) + ' flow');
    if (entry.moods?.length) parts.push(entry.moods.join(', '));
    if (entry.symptoms?.length) parts.push(entry.symptoms.join(', '));
    entries.push({
      type: 'symptom', sortDate: fromKey(key),
      label: fmtMonthDay(fromKey(key)),
      detail: parts.length ? parts.join(' • ') : 'Symptom log',
      onDelete: () => { delete symptoms[key]; saveSymptoms(symptoms); refreshAll(); }
    });
  }

  entries.sort((a, b) => b.sortDate.getTime() - a.sortDate.getTime());
  historyCount.textContent = `${entries.length} log${entries.length === 1 ? '' : 's'}`;

  historyList.innerHTML = '';
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'No entries yet — log your period or symptoms to see history here.';
    historyList.appendChild(empty);
    return;
  }

  for (const entry of entries.slice(0, 40)) {
    const el = document.createElement('div');
    el.className = 'history-item';
    el.innerHTML = `
      <span class="history-dot ${entry.type === 'period' ? 'period-dot' : 'symptom-dot'}"></span>
      <div class="history-main">
        <div class="history-date">${entry.label}</div>
        <div class="history-detail">${entry.detail}</div>
      </div>
      <button class="history-del" aria-label="Delete">✕</button>
    `;
    el.querySelector('.history-del')!.addEventListener('click', entry.onDelete);
    historyList.appendChild(el);
  }
}

document.getElementById('prevDay')!.addEventListener('click', () => { selectedDate = addDays(selectedDate, -1); refreshAll(); });
document.getElementById('nextDay')!.addEventListener('click', () => { selectedDate = addDays(selectedDate, 1); refreshAll(); });

/* ---- Date jump (calendar picker) ---- */
const dateJumpBtn = document.getElementById('dateJumpBtn') as HTMLButtonElement;
const dateInput = document.getElementById('dateInput') as HTMLInputElement;

dateJumpBtn.addEventListener('click', () => {
  dateInput.value = toKey(selectedDate);
  if (typeof (dateInput as any).showPicker === 'function') {
    (dateInput as any).showPicker();
  } else {
    dateInput.focus();
    dateInput.click();
  }
});
dateInput.addEventListener('change', () => {
  if (!dateInput.value) return;
  selectedDate = fromKey(dateInput.value);
  refreshAll();
});

function togglePeriodForSelected() {
  const key = toKey(selectedDate);
  if (periodDays.has(key)) periodDays.delete(key); else periodDays.add(key);
  savePeriodDays(periodDays);
  refreshAll();
  const dayName = isSameDay(selectedDate, TODAY) ? 'Today' : fmtShort(selectedDate);
  showToast(periodDays.has(key) ? `Period logged for ${dayName}` : `Period removed for ${dayName}`);
}

logPeriodBtn.addEventListener('click', togglePeriodForSelected);
wheelCenter.addEventListener('click', togglePeriodForSelected);
wheelCenter.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePeriodForSelected(); }
});

/* ---- Profile photo ---- */
const photoEditBtn = document.getElementById('photoEditBtn') as HTMLButtonElement;
const photoInput = document.getElementById('photoInput') as HTMLInputElement;
const removePhotoBtn = document.getElementById('removePhotoBtn') as HTMLButtonElement;

photoEditBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  photoInput.click();
});

photoInput.addEventListener('click', (e) => e.stopPropagation());

photoInput.addEventListener('change', () => {
  const file = photoInput.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const size = 480;
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      const scale = Math.max(size / img.width, size / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      photo = canvas.toDataURL('image/jpeg', 0.85);
      savePhoto(photo);
      refreshAll();
      showToast('Photo updated');
    };
    img.src = reader.result as string;
  };
  reader.readAsDataURL(file);
  photoInput.value = '';
});

/* ---- Symptom modal ---- */
const symptomModal = document.getElementById('symptomModal') as HTMLDivElement;
const symptomModalDate = document.getElementById('symptomModalDate') as HTMLDivElement;
let flowSel: string | null = null;
let moodSel = new Set<string>();
let symptomSel = new Set<string>();

function openSymptomModal() {
  const key = toKey(selectedDate);
  const existing = symptoms[key] || { flow: null, moods: [], symptoms: [] };
  flowSel = existing.flow || null;
  moodSel = new Set(existing.moods || []);
  symptomSel = new Set(existing.symptoms || []);
  syncChipUI('flowChips', v => v === flowSel);
  syncChipUI('moodChips', v => moodSel.has(v));
  syncChipUI('symptomChips', v => symptomSel.has(v));
  symptomModalDate.textContent = isSameDay(selectedDate, TODAY) ? 'Today' : fmtShort(selectedDate);
  symptomModal.classList.add('open');
}
function syncChipUI(containerId: string, isSelected: (v: string) => boolean) {
  document.querySelectorAll<HTMLButtonElement>(`#${containerId} .chip`).forEach(chip => {
    chip.classList.toggle('selected', isSelected(chip.dataset.value || ''));
  });
}

document.getElementById('logSymptomBtn')!.addEventListener('click', openSymptomModal);
document.getElementById('closeSymptomModal')!.addEventListener('click', () => symptomModal.classList.remove('open'));
symptomModal.addEventListener('click', (e) => { if (e.target === symptomModal) symptomModal.classList.remove('open'); });

document.getElementById('flowChips')!.addEventListener('click', (e) => {
  const chip = (e.target as HTMLElement).closest('.chip') as HTMLButtonElement | null; if (!chip) return;
  const v = chip.dataset.value!;
  flowSel = flowSel === v ? null : v;
  syncChipUI('flowChips', val => val === flowSel);
});
document.getElementById('moodChips')!.addEventListener('click', (e) => {
  const chip = (e.target as HTMLElement).closest('.chip') as HTMLButtonElement | null; if (!chip) return;
  const v = chip.dataset.value!;
  moodSel.has(v) ? moodSel.delete(v) : moodSel.add(v);
  syncChipUI('moodChips', val => moodSel.has(val));
});
document.getElementById('symptomChips')!.addEventListener('click', (e) => {
  const chip = (e.target as HTMLElement).closest('.chip') as HTMLButtonElement | null; if (!chip) return;
  const v = chip.dataset.value!;
  symptomSel.has(v) ? symptomSel.delete(v) : symptomSel.add(v);
  syncChipUI('symptomChips', val => symptomSel.has(val));
});

document.getElementById('saveSymptomBtn')!.addEventListener('click', () => {
  const key = toKey(selectedDate);
  if (!flowSel && moodSel.size === 0 && symptomSel.size === 0) {
    delete symptoms[key];
  } else {
    symptoms[key] = { flow: flowSel, moods: [...moodSel], symptoms: [...symptomSel] };
  }
  saveSymptoms(symptoms);
  symptomModal.classList.remove('open');
  refreshAll();
  showToast('Symptoms saved');
});

/* ---- Period info modal ---- */
const periodInfoModal = document.getElementById('periodInfoModal') as HTMLDivElement;
const infoNextPeriod = document.getElementById('infoNextPeriod') as HTMLDivElement;
const infoAvgLength = document.getElementById('infoAvgLength') as HTMLDivElement;

function renderTally(containerId: string, tally: Record<string, number>, display: Record<string, string>, emptyMsg: string) {
  const container = document.getElementById(containerId)!;
  const entries = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  container.innerHTML = '';
  if (!entries.length) {
    const span = document.createElement('span');
    span.className = 'tally-empty';
    span.textContent = emptyMsg;
    container.appendChild(span);
    return;
  }
  for (const [key, count] of entries) {
    const chip = document.createElement('span');
    chip.className = 'chip tally';
    chip.innerHTML = `${display[key] || key} <span class="tally-count">×${count}</span>`;
    container.appendChild(chip);
  }
}

document.getElementById('periodInfoBtn')!.addEventListener('click', () => {
  const info = computeCycleInfo();
  const insights = computePeriodInsights(info);
  infoNextPeriod.textContent = (info.nextPeriod && info.nextPeriodEnd) ? fmtRange(info.nextPeriod, info.nextPeriodEnd) : '–';
  infoAvgLength.textContent = `${insights.avgLength} day${insights.avgLength === 1 ? '' : 's'}`;
  renderTally('periodMoodTally', insights.moodTally, MOOD_DISPLAY, 'No moods logged during past periods yet.');
  renderTally('periodSymptomTally', insights.symptomTally, SYMPTOM_DISPLAY, 'No symptoms logged during past periods yet.');
  periodInfoModal.classList.add('open');
});
document.getElementById('closePeriodInfoModal')!.addEventListener('click', () => periodInfoModal.classList.remove('open'));
periodInfoModal.addEventListener('click', (e) => { if (e.target === periodInfoModal) periodInfoModal.classList.remove('open'); });

/* ---- Settings modal ---- */
const settingsModal = document.getElementById('settingsModal') as HTMLDivElement;
const cycleLenDisplay = document.getElementById('cycleLenDisplay') as HTMLSpanElement;
const periodLenDisplay = document.getElementById('periodLenDisplay') as HTMLSpanElement;
let tempSettings: Settings = { ...settings };

function openSettingsModal() {
  tempSettings = { ...settings };
  cycleLenDisplay.textContent = String(tempSettings.cycleLength);
  periodLenDisplay.textContent = String(tempSettings.periodLength);
  settingsModal.classList.add('open');
}
document.getElementById('settingsBtn')!.addEventListener('click', openSettingsModal);
document.getElementById('closeSettingsModal')!.addEventListener('click', () => settingsModal.classList.remove('open'));
settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) settingsModal.classList.remove('open'); });

document.getElementById('cycleLenMinus')!.addEventListener('click', () => {
  tempSettings.cycleLength = Math.max(15, tempSettings.cycleLength - 1);
  cycleLenDisplay.textContent = String(tempSettings.cycleLength);
});
document.getElementById('cycleLenPlus')!.addEventListener('click', () => {
  tempSettings.cycleLength = Math.min(45, tempSettings.cycleLength + 1);
  cycleLenDisplay.textContent = String(tempSettings.cycleLength);
});
document.getElementById('periodLenMinus')!.addEventListener('click', () => {
  tempSettings.periodLength = Math.max(1, tempSettings.periodLength - 1);
  periodLenDisplay.textContent = String(tempSettings.periodLength);
});
document.getElementById('periodLenPlus')!.addEventListener('click', () => {
  tempSettings.periodLength = Math.min(14, tempSettings.periodLength + 1);
  periodLenDisplay.textContent = String(tempSettings.periodLength);
});

document.getElementById('saveSettingsBtn')!.addEventListener('click', () => {
  settings = { ...tempSettings };
  saveSettings(settings);
  settingsModal.classList.remove('open');
  refreshAll();
  showToast('Settings saved');
});

removePhotoBtn.addEventListener('click', () => {
  removePhoto();
  photo = null;
  refreshAll();
  showToast('Profile photo removed');
});

document.getElementById('clearDataBtn')!.addEventListener('click', () => {
  if (!confirm('Erase all locally stored tracking data? This cannot be undone.')) return;
  localStorage.removeItem(LS_SETTINGS);
  localStorage.removeItem(LS_PERIOD_DAYS);
  localStorage.removeItem(LS_SYMPTOMS);
  localStorage.removeItem(LS_PHOTO);
  settings = { ...defaultSettings };
  periodDays = new Set();
  symptoms = {};
  photo = null;
  settingsModal.classList.remove('open');
  refreshAll();
  showToast('All data erased');
});

/* ---- Toast ---- */
const toastEl = document.getElementById('toast') as HTMLDivElement;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

initBgScene(document.getElementById('bgCanvas') as HTMLCanvasElement, PHASE_COLOR[computeCycleInfo().phase]);
refreshAll();
