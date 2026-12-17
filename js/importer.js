// 外部 AI 計畫 JSON 與備份檔的驗證、正規化、合併。只解析資料，不執行任何內容。
import { isKey, isMonth } from './date.js';

export const PLAN_SCHEMA_VERSION = 1;
export const BACKUP_APP = 'little-by-little';
export const MAX_GOALS = 2;
export const MAX_NEW_HABITS = 3;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const posNum = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** 把貼上的文字轉成物件；容許外面包著 ```json 區塊 */
export function parseJSONText(text) {
  let t = String(text || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  if (!t) return { ok: false, error: '內容是空的。' };
  try { return { ok: true, value: JSON.parse(t) }; }
  catch (e) { return { ok: false, error: 'JSON 格式錯誤：' + e.message + '（常見原因：少了逗號、引號或括號）' }; }
}

/**
 * 驗證計畫 JSON v1。
 * ctx: { month, activeGoalCount, newHabitCount, today }
 * 回傳 { ok, errors:[{path,msg}], warnings:[{path,msg}], plan }
 */
export function validatePlan(obj, ctx = {}) {
  const errors = []; const warnings = [];
  const E = (path, msg) => errors.push({ path, msg });
  const W = (path, msg) => warnings.push({ path, msg });
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    E('(根)', '最外層必須是 { } 物件。');
    return { ok: false, errors, warnings, plan: null };
  }
  if (obj.schemaVersion !== PLAN_SCHEMA_VERSION) E('schemaVersion', '必須是 1。');
  const month = str(obj.month);
  if (!isMonth(month)) E('month', '必須是 YYYY-MM，例如 2027-01。');
  else if (ctx.month && month !== ctx.month) W('month', `計畫月份是 ${month}，目前設定的是 ${ctx.month}；確認後會用 ${ctx.month}。`);

  const goals = Array.isArray(obj.goals) ? obj.goals : null;
  if (!goals) E('goals', '必須是陣列。');
  else if (goals.length < 1) E('goals', '至少要有 1 個目標。');
  else if (goals.length > MAX_GOALS) E('goals', `最多 ${MAX_GOALS} 個目標，目前有 ${goals.length} 個。`);
  const active = ctx.activeGoalCount || 0;
  if (goals && goals.length && active + goals.length > MAX_GOALS) {
    E('goals', `本月已經有 ${active} 個進行中的目標，再加 ${goals.length} 個會超過 ${MAX_GOALS} 個。`);
  }

  const plan = { schemaVersion: 1, month: isMonth(month) ? (ctx.month || month) : (ctx.month || ''), goals: [], rationale: str(obj.rationale) };
  let habitTotal = 0;
  (goals || []).slice(0, 5).forEach((g, gi) => {
    const p = `goals[${gi}]`;
    if (!g || typeof g !== 'object') { E(p, '必須是物件。'); return; }
    const goal = { title: str(g.title), why: str(g.why), outcome: str(g.outcome), habits: [] };
    if (!goal.title) E(p + '.title', '目標名稱不能空白。');
    if (goal.title.length > 60) E(p + '.title', '目標名稱請在 60 字以內。');
    if (!goal.outcome) E(p + '.outcome', '請寫一個可衡量的小成果，例如「本月實際閱讀至少 15 天」。');
    const hs = Array.isArray(g.habits) ? g.habits : null;
    if (!hs) E(p + '.habits', '必須是陣列。');
    else if (hs.length === 0) E(p + '.habits', '至少要有 1 個小習慣。');
    else if (hs.length > 1) W(p + '.habits', `建議每個目標 1 個新習慣，這裡有 ${hs.length} 個。`);
    (hs || []).slice(0, 5).forEach((h, hi) => {
      const hp = `${p}.habits[${hi}]`;
      habitTotal++;
      if (!h || typeof h !== 'object') { E(hp, '必須是物件。'); return; }
      const habit = {
        title: str(h.title), cue: str(h.cue),
        normal: { description: str(h.normal && h.normal.description), minutes: h.normal && h.normal.minutes },
        minimum: { description: str(h.minimum && h.minimum.description), minutes: h.minimum && h.minimum.minutes },
        schedule: null, startDate: str(h.startDate), trialDays: h.trialDays,
      };
      if (!habit.title) E(hp + '.title', '習慣名稱不能空白。');
      if (!habit.cue) E(hp + '.cue', '請寫觸發線索（在什麼之後做），例如「擦完乳液後」。');
      for (const k of ['normal', 'minimum']) {
        const label = k === 'normal' ? '正常版本' : '低門檻版本';
        if (!habit[k].description) E(`${hp}.${k}.description`, `${label}要寫做什麼。`);
        if (!posNum(habit[k].minutes)) E(`${hp}.${k}.minutes`, `${label}分鐘必須是大於 0 的數字。`);
        else if (habit[k].minutes > 600) E(`${hp}.${k}.minutes`, `${label}分鐘太大（上限 600）。`);
      }
      if (posNum(habit.normal.minutes) && posNum(habit.minimum.minutes) && habit.minimum.minutes > habit.normal.minutes) {
        W(hp + '.minimum.minutes', '低門檻版本比正常版本還久，請確認。');
      }
      const s = h.schedule;
      if (!s || typeof s !== 'object') E(hp + '.schedule', '缺少頻率 schedule。');
      else if (s.type === 'daily') habit.schedule = { type: 'daily' };
      else if (s.type === 'weekdays') {
        const days = normDays(s.days);
        if (!days) E(hp + '.schedule.days', 'weekdays 需要 days，例如 [1,3,5]（1＝週一，7＝週日）。');
        else habit.schedule = { type: 'weekdays', days };
      } else if (s.type === 'weeklyTarget') {
        const n = s.timesPerWeek;
        if (!(Number.isInteger(n) && n >= 1 && n <= 7)) E(hp + '.schedule.timesPerWeek', '每週次數必須是 1–7 的整數。');
        let days = null;
        if (s.days != null) {
          days = normDays(s.days);
          if (!days) E(hp + '.schedule.days', 'days 必須是 1–7 的整數陣列。');
          else if (Number.isInteger(n) && days.length !== n) W(hp + '.schedule.days', `指定了 ${days.length} 天，但每週次數是 ${n}。`);
        }
        if (Number.isInteger(n) && n >= 1 && n <= 7) habit.schedule = days ? { type: 'weeklyTarget', timesPerWeek: n, days } : { type: 'weeklyTarget', timesPerWeek: n };
      } else E(hp + '.schedule.type', 'type 只能是 daily、weekdays 或 weeklyTarget。');
      if (!isKey(habit.startDate)) E(hp + '.startDate', '起始日期必須是 YYYY-MM-DD。');
      else if (ctx.today && habit.startDate < ctx.today) W(hp + '.startDate', '起始日期在過去，確認時可以改成今天。');
      if (habit.trialDays == null) { habit.trialDays = 7; W(hp + '.trialDays', '沒有試行天數，先用 7 天。'); }
      else if (!(Number.isInteger(habit.trialDays) && habit.trialDays >= 1 && habit.trialDays <= 60)) E(hp + '.trialDays', '試行天數必須是 1–60 的整數。');
      goal.habits.push(habit);
    });
    plan.goals.push(goal);
  });
  const existing = ctx.newHabitCount || 0;
  if (habitTotal && existing + habitTotal > MAX_NEW_HABITS) {
    E('goals[].habits', `這個月同時培養的新習慣最多 ${MAX_NEW_HABITS} 個（已有 ${existing} 個，這份計畫有 ${habitTotal} 個）。`);
  }
  return { ok: errors.length === 0, errors, warnings, plan: errors.length === 0 ? plan : null };
}

function normDays(d) {
  if (!Array.isArray(d) || !d.length) return null;
  if (!d.every((x) => Number.isInteger(x) && x >= 1 && x <= 7)) return null;
  return [...new Set(d)].sort((a, b) => a - b);
}

/** 穩定的內容雜湊，用於重複匯入預警 */
export function planHash(plan) {
  const s = stableStringify({ goals: plan.goals });
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
export function stableStringify(v) {
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

/** 給外部 AI 的規劃指令（只帶入使用者在設定流程裡填寫、願意分享的內容） */
export function buildPlanPrompt(info) {
  const lines = [
    '你是溫和但有原則的規劃助手。只拆解使用者確認的 1–2 個目標，優先利用已有的生活觸發點，預設每個目標一個新習慣。',
    '明訂正常版本與疲累時的低門檻版本、所需分鐘及頻率，給一週試行與可測量成果。',
    '不得自動增加其他目標、醫療診斷，或替使用者擅改期限。理由與不確定之處簡短寫在 rationale。',
    '缺必要資訊請先詢問；不要編造完成紀錄。使用繁體中文，最後只輸出符合下列格式的 JSON（不要其他文字）。',
    '',
    '格式：',
    '{"schemaVersion":1,"month":"YYYY-MM","goals":[{"title":"","why":"","outcome":"可衡量的小成果","habits":[{"title":"","cue":"在什麼之後","normal":{"description":"","minutes":10},"minimum":{"description":"","minutes":2},"schedule":{"type":"daily"},"startDate":"YYYY-MM-DD","trialDays":7}]}],"rationale":""}',
    'schedule 可用：{"type":"daily"}、{"type":"weekdays","days":[1,3,5]}（1＝週一…7＝週日）、{"type":"weeklyTarget","timesPerWeek":3}（可加 days 指定星期）。',
    `每個目標 1 個新習慣為原則，整個月新習慣最多 ${MAX_NEW_HABITS} 個；目標最多 ${MAX_GOALS} 個。`,
    '',
    '使用者提供的資訊：',
    `- 月份：${info.month}`,
    `- 起始日期最早：${info.startDate}`,
    `- 可用自由時間：平日約 ${info.weekdayMinutes} 分、假日約 ${info.weekendMinutes} 分（已扣除工作、交通、吃飯與休息）`,
  ];
  if (info.existingHabits && info.existingHabits.length) lines.push(`- 已經在做的習慣（可當觸發點）：${info.existingHabits.join('、')}`);
  info.goals.forEach((g, i) => {
    lines.push(`- 目標 ${i + 1}：${g.title}`);
    if (g.outcome) lines.push(`  · 想看到的小成果：${g.outcome}`);
    if (g.why) lines.push(`  · 動機：${g.why}`);
    if (g.budget) lines.push(`  · 時間預算：${g.budget}`);
    if (g.anchors) lines.push(`  · 可利用的現有習慣：${g.anchors}`);
    if (g.obstacles) lines.push(`  · 可能阻礙：${g.obstacles}`);
    lines.push(`  · 試行天數：${g.trialDays || 7}`);
  });
  if (info.feedback && info.feedback.length) {
    lines.push('', '請依這些回饋調整上一版草稿：' + info.feedback.join('、'));
    if (info.feedbackNote) lines.push('補充：' + info.feedbackNote);
    if (info.previous) lines.push('上一版草稿：', JSON.stringify(info.previous));
  }
  return lines.join('\n');
}

/* ---------- 備份 ---------- */
export const COLLECTIONS = ['wishes', 'goals', 'habits', 'habitLogs', 'tasks', 'dayPlans', 'aiDrafts'];
export const COLLECTION_LABEL = { wishes: '願望', goals: '月目標', habits: '習慣', habitLogs: '習慣紀錄', tasks: '待辦', dayPlans: '每日設定', aiDrafts: '計畫草稿' };
const keyOf = (name, item) => (name === 'habitLogs' ? item.habitId + '|' + item.date : name === 'dayPlans' ? item.date : item.id);

export function validateBackup(obj, currentSchema = 1) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['不是有效的備份檔。'] };
  if (obj.app !== BACKUP_APP) errors.push('這不是「慢慢來」的備份檔（app 欄位不符）。');
  if (!Number.isInteger(obj.schemaVersion)) errors.push('缺少 schemaVersion。');
  else if (obj.schemaVersion > currentSchema) errors.push('備份檔版本比 App 新，請先更新 App。');
  const d = obj.data;
  if (!d || typeof d !== 'object') errors.push('缺少 data。');
  const counts = {};
  if (d && typeof d === 'object') {
    if (!d.settings || typeof d.settings !== 'object') errors.push('缺少 settings。');
    for (const c of COLLECTIONS) {
      if (!Array.isArray(d[c])) { errors.push(`${c} 必須是陣列。`); continue; }
      counts[c] = d[c].length;
      d[c].forEach((it, i) => {
        if (!it || typeof it !== 'object') errors.push(`${c}[${i}] 不是物件。`);
        else if (!keyOf(c, it) || (c === 'habitLogs' && (!it.habitId || !isKey(it.date))) || (c === 'dayPlans' && !isKey(it.date))) errors.push(`${c}[${i}] 缺少 id 或日期。`);
      });
      if (errors.length > 20) break;
    }
  }
  return { ok: errors.length === 0, errors: errors.slice(0, 20), counts };
}

/** 合併：以 id（紀錄為習慣＋日期）對齊，較新的 updatedAt 勝出；設定保留目前的，分類取聯集 */
export function mergeData(current, incoming) {
  const out = { ...current, settings: { ...current.settings } };
  for (const c of COLLECTIONS) {
    const m = new Map();
    for (const it of current[c] || []) m.set(keyOf(c, it), it);
    for (const it of incoming[c] || []) {
      const k = keyOf(c, it); const ex = m.get(k);
      if (!ex || (it.updatedAt || '') > (ex.updatedAt || '')) m.set(k, it);
    }
    out[c] = [...m.values()];
  }
  const cats = new Set([...(current.settings.categories || []), ...((incoming.settings && incoming.settings.categories) || [])]);
  out.settings.categories = [...cats];
  return out;
}
