// 本機儲存：IndexedDB（單一交易寫入整份狀態，失敗不會留下半套資料），不支援時退回 localStorage。
import { DEFAULT_TZ, addDays, todayKey, monthOf, weekdayISO } from './date.js';
import { BACKUP_APP, COLLECTIONS } from './importer.js';
import { APP_VERSION } from './version.js';

export const SCHEMA_VERSION = 2;
const DB_NAME = 'little-by-little';
const STORE = 'kv';
const KEY = 'state';
const LS_KEY = 'little-by-little:state';

export function nowISO() { return new Date().toISOString(); }
export function uid(prefix = '') {
  const r = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  return prefix + r;
}

export function defaultSettings() {
  return {
    timezone: DEFAULT_TZ, nickname: '',
    weekdayMinutes: 60, weekendMinutes: 120, bufferRatio: 0.2,
    reduceMotion: false, catEnabled: true, dayStartHour: 4,
    dailyMin: 2, // 每天至少完成幾件待辦（0＝不設定）
    joyLabel: '', // 純興趣按鈕的名稱（例：跳舞）；空白＝不顯示。只記有做，不設目標、不進統計
    categories: ['未分類', '正職', '商案', '拍攝', '社群', '生活'],
  };
}

export function emptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: defaultSettings(),
    wishes: [], goals: [], habits: [], habitLogs: [], tasks: [], dayPlans: [], aiDrafts: [],
    meta: { createdAt: nowISO(), firstRunDone: false, lastBackupAt: null, backupNudgeSnoozeUntil: null, monthSetupDismissed: {}, hasDemo: false },
  };
}

/**
 * 資料結構遷移表：MIGRATIONS[n] 把 schemaVersion n 的資料升到 n+1。
 * 之後改資料結構時：SCHEMA_VERSION +1，並在這裡加一個步驟（只新增、轉換欄位，不刪使用者資料）。
 * 例：MIGRATIONS[1] = (s) => { for (const t of s.tasks) t.tags = t.tags || []; return s; };
 */
export const MIGRATIONS = {
  // v1 → v2：加入生活日換日時間（預設 04:00）。升級時會先在這台裝置另存一份 v1 原始資料。
  1: (s) => { s.settings = s.settings || {}; if (!Number.isFinite(s.settings.dayStartHour)) s.settings.dayStartHour = 4; return s; },
};

/** 讀到的資料版本（沒有標記的視為 1） */
export function schemaOf(s) { return Number.isInteger(s && s.schemaVersion) && s.schemaVersion > 0 ? s.schemaVersion : 1; }

/** 舊版資料逐步遷移＋缺欄位補齊。比 App 新的資料不降版、保留所有未知欄位。 */
/** 從 from 版一步一步升到 to 版 */
export function runMigrations(data, from, to) {
  let cur = data;
  for (let v = from; v < to; v++) { const step = MIGRATIONS[v]; if (step) cur = step(cur) || cur; }
  return cur;
}

export function migrate(s) {
  const from = schemaOf(s);
  const cur = runMigrations(JSON.parse(JSON.stringify(s || {})), from, SCHEMA_VERSION);
  const base = emptyState();
  const out = { ...base, ...cur, settings: { ...base.settings, ...(cur.settings || {}) }, meta: { ...base.meta, ...(cur.meta || {}) } };
  for (const c of COLLECTIONS) if (!Array.isArray(out[c])) out[c] = [];
  out.schemaVersion = Math.max(from, SCHEMA_VERSION);
  return out;
}

/** 備份檔的 data 依它自己的版本遷移後再匯入 */
export function upgradeBackupData(data, fromVersion) {
  const st = migrate({ ...data, schemaVersion: fromVersion });
  const out = { settings: st.settings };
  for (const c of COLLECTIONS) out[c] = st[c];
  return out;
}

let dbp = null;
function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) { reject(new Error('no indexedDB')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('indexedDB blocked'));
  });
  return dbp;
}
async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbPut(entries) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    for (const [k, v] of entries) st.put(v, k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
}

export let backend = 'indexeddb';

/** 載入後的狀態：migrated＝這次有升級資料格式；newer＝資料比 App 新（請使用者更新 App） */
export const loadInfo = { migratedFrom: null, newer: false };

/** 升級資料格式前，先把原始資料另存一份（同一台裝置內，不會自動刪除） */
async function keepPreMigration(raw) {
  const k = 'before-schema-v' + SCHEMA_VERSION;
  try { if (backend === 'indexeddb') { await idbPut([[k, raw]]); return; } } catch { /* 改存 localStorage */ }
  try { localStorage.setItem(LS_KEY + ':' + k, JSON.stringify(raw)); } catch { /* 空間不足時略過，不影響主資料 */ }
}

async function finishLoad(raw) {
  if (!raw) return emptyState();
  const v = schemaOf(raw);
  loadInfo.newer = v > SCHEMA_VERSION;
  const s = migrate(raw);
  if (v < SCHEMA_VERSION) {
    loadInfo.migratedFrom = v;
    await keepPreMigration(raw);
    await saveState(s);
  }
  return s;
}

export async function loadState() {
  let raw = null;
  try {
    raw = await idbGet(KEY);
    if (!raw) { // 曾經退回 localStorage 的資料搬回 IndexedDB
      const ls = localStorage.getItem(LS_KEY);
      if (ls) raw = JSON.parse(ls);
    }
  } catch (e) {
    backend = 'localstorage';
    const ls = localStorage.getItem(LS_KEY);
    raw = ls ? JSON.parse(ls) : null;
  }
  return finishLoad(raw);
}

/** 等所有寫入完成（更新 App 重新載入前呼叫，避免最後一筆沒存到） */
export function flushSaves() { return chain.catch(() => {}); }

let chain = Promise.resolve();
/** 依序寫入；任何一次失敗都不會清掉記憶體裡的資料，會回報錯誤 */
export function saveState(state) {
  const snapshot = JSON.parse(JSON.stringify(state));
  chain = chain.then(async () => {
    if (backend === 'indexeddb') {
      try { await idbPut([[KEY, snapshot]]); return; } catch (e) { backend = 'localstorage'; }
    }
    localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
  });
  return chain;
}

/** 整份取代（匯入、清除）：先保存舊資料一份在 previous，再寫入新資料，同一交易完成 */
export async function replaceState(next) {
  const snapshot = JSON.parse(JSON.stringify(next));
  await chain.catch(() => {});
  if (backend === 'indexeddb') {
    try { const prev = await idbGet(KEY); await idbPut([[KEY, snapshot], ['previous', prev || null]]); return; } catch (e) { backend = 'localstorage'; }
  }
  localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
}

export async function requestPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch { /* ignore */ }
  return false;
}

export function exportBackup(state) {
  const data = { settings: state.settings };
  for (const c of COLLECTIONS) data[c] = state[c];
  return { app: BACKUP_APP, schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION, exportedAt: nowISO(), data };
}

/* ---------- 示範資料：只有使用者明確選擇「體驗示範」才建立，全部標記 demo:true，可一鍵清除 ---------- */
export function buildDemo(state) {
  const tz = state.settings.timezone;
  const today = todayKey(tz);
  const t = nowISO();
  const mk = (o) => ({ demo: true, createdAt: t, updatedAt: t, ...o });
  const goalId = uid('g_'); const h1 = uid('h_'); const h2 = uid('h_');
  const start = addDays(today, -13);
  const v = (id, o) => ({ versionId: id + '_v1', effectiveFrom: start, ...o });
  const habit1 = { title: '睡前閱讀', cue: '擦完乳液後', normal: { description: '閱讀 10 分鐘', minutes: 10 }, minimum: { description: '閱讀 2 頁', minutes: 2 }, schedule: { type: 'weeklyTarget', timesPerWeek: 5, days: [1, 2, 3, 4, 5] } };
  const habit2 = { title: '擦身體乳液', cue: '洗完澡後', normal: { description: '全身擦乳液', minutes: 5 }, minimum: { description: '只擦手腳', minutes: 1 }, schedule: { type: 'daily' } };
  state.goals.push(mk({ id: goalId, month: monthOf(today), title: '重新養成閱讀習慣', why: '想讓閱讀成為放鬆的方式', outcome: '本月實際閱讀至少 15 天', status: 'active', effectiveFrom: start, trialDays: 7, versions: [] }));
  state.habits.push(mk({ id: h1, goalId, ...habit1, startDate: start, endDate: null, trialDays: 7, status: 'active', versionId: h1 + '_v1', versions: [v(h1, habit1)] }));
  state.habits.push(mk({ id: h2, goalId: null, ...habit2, startDate: start, endDate: null, trialDays: 7, status: 'maintenance', versionId: h2 + '_v1', versions: [v(h2, habit2)] }));
  const pattern = ['full', 'full', 'minimum', 'full', 'rest', 'minimum', 'full', 'missed', 'full', 'minimum', 'full', 'rest', 'minimum'];
  pattern.forEach((st, i) => {
    const date = addDays(start, i);
    for (const hid of [h1, h2]) {
      if (hid === h2 && st === 'missed') continue;
      if (hid === h1 && weekdayISO(date) > 5) continue; // 閱讀只排平日
      if (hid === h2 && st === 'rest' && i % 2) continue;
      state.habitLogs.push(mk({ habitId: hid, date, habitVersionId: hid + '_v1', state: st, restType: st === 'rest' ? 'unplanned' : null, actualValue: null, note: null }));
    }
  });
  const task = (title, category, est, extra = {}) => mk({ id: uid('t_'), title, category, estimateMinutes: est, dueDate: null, scheduledDate: null, importance: 'normal', status: 'inbox', completedAt: null, ...extra });
  state.tasks.push(task('確認耳機拍攝安排', '商案', 20, { scheduledDate: today, status: 'scheduled', dueDate: today, importance: 'high' }));
  state.tasks.push(task('確認合作選圖', '商案', 15, { scheduledDate: today, status: 'scheduled' }));
  state.tasks.push(task('剪輯穿搭 Reels', '社群', 45, { dueDate: addDays(today, 3) }));
  state.tasks.push(task('整理拍攝器材', '生活', 15));
  state.tasks.push(task('回覆房東訊息', '生活', null));
  state.wishes.push(mk({ id: uid('w_'), text: '建立記帳習慣', status: 'active', linkedGoalIds: [] }));
  state.wishes.push(mk({ id: uid('w_'), text: '統一穿搭影片風格', status: 'active', linkedGoalIds: [] }));
  state.wishes.push(mk({ id: uid('w_'), text: '練習口語表達', status: 'active', linkedGoalIds: [] }));
  state.meta.hasDemo = true;
}

export function clearDemo(state) {
  const demoHabits = new Set(state.habits.filter((h) => h.demo).map((h) => h.id));
  for (const c of COLLECTIONS) state[c] = state[c].filter((x) => !x.demo && !(c === 'habitLogs' && demoHabits.has(x.habitId)));
  state.meta.hasDemo = false;
}
