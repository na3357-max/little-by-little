// 純邏輯：容量、排程頻率、習慣狀態、統計、待辦提示。不碰 DOM、不碰儲存，方便單元測試。
import { isWeekend, weekdayISO, weekStart, addDays, diffDays } from './date.js';

export const ENERGY = { energetic: '有精神', normal: '普通', tired: '有點累' };
export const STATE_LABEL = {
  full: '完整完成', minimum: '最低版本', missed: '未完成', rest: '休息',
  unrecorded: '未記錄', off: '非排定日', future: '尚未到來', pending: '今天還沒記錄',
};

/** 建議容量 floor(T × (1 − 緩衝)) */
export function capacityOf(minutes, bufferRatio = 0.2) {
  if (!(minutes > 0)) return 0;
  return Math.floor(Math.round(minutes * (1 - bufferRatio) * 1000) / 1000);
}

/** 某天可用自由時間：當日覆寫 > 平日／假日預設 */
export function availableFor(date, settings, dayPlan) {
  if (dayPlan && Number.isFinite(dayPlan.availableMinutes)) return dayPlan.availableMinutes;
  return isWeekend(date) ? settings.weekendMinutes : settings.weekdayMinutes;
}

/** 某日生效的習慣版本（取 effectiveFrom ≤ date 的最後一版；過去紀錄因此不會被新版本改寫） */
export function habitVersionAt(habit, date) {
  const vs = habit.versions && habit.versions.length ? habit.versions : [habit];
  let pick = vs[0];
  for (const v of vs) if ((v.effectiveFrom || habit.startDate) <= date) pick = v;
  return pick;
}

export function habitActiveOn(habit, date) {
  if (!habit.startDate || date < habit.startDate) return false;
  if (habit.endDate && date > habit.endDate) return false;
  // 封存：endDate 是最後一個有效日（封存時設成前一天），之後不再出現；沒有 endDate 的封存視為全部停用
  if (habit.status === 'archived' && !habit.endDate) return false;
  // 暫停：從暫停那天起不出現；恢復後，暫停期間也不算該做的日子
  if (habit.status === 'paused' && date >= (habit.pausedFrom || '0000-00-00')) return false;
  if (habit.pauses && habit.pauses.some((p) => date >= p.from && date <= p.to)) return false;
  return true;
}

/** 'fixed'＝這天排定；'flex'＝每週 n 次但沒指定星期（不算失敗）；null＝非排定日 */
export function scheduleKind(schedule, date) {
  if (!schedule) return null;
  const wd = weekdayISO(date);
  if (schedule.type === 'daily') return 'fixed';
  if (schedule.type === 'weekdays') return (schedule.days || []).includes(wd) ? 'fixed' : null;
  if (schedule.type === 'weeklyTarget') {
    if (schedule.days && schedule.days.length) return schedule.days.includes(wd) ? 'fixed' : null;
    return 'flex';
  }
  return null;
}

export function habitEntry(habit, date) {
  if (!habitActiveOn(habit, date)) return null;
  const version = habitVersionAt(habit, date);
  const kind = scheduleKind(version.schedule, date);
  return kind ? { version, kind } : null;
}

export function scheduleText(s) {
  if (!s) return '';
  const names = (days) => days.map((d) => ['一', '二', '三', '四', '五', '六', '日'][d - 1]).join('、');
  if (s.type === 'daily') return '每天';
  if (s.type === 'weekdays') return '每週' + names(s.days || []);
  if (s.type === 'weeklyTarget') return `每週 ${s.timesPerWeek} 次` + (s.days && s.days.length ? `（${names(s.days)}）` : '');
  return '';
}

export const logKey = (habitId, date) => habitId + '|' + date;
export function indexLogs(logs) { const m = new Map(); for (const l of logs) m.set(logKey(l.habitId, l.date), l); return m; }

/** 單一習慣某天的顯示狀態 */
export function habitDayState(habit, date, log, today) {
  if (date > today) return 'future';
  const e = habitEntry(habit, date);
  if (log && log.state && log.state !== 'unrecorded') return log.state;
  if (!e || e.kind === 'flex') return 'off';
  return date === today ? 'pending' : 'unrecorded';
}

/** 本週（含 date 所在週）flex 習慣已執行次數 */
export function weekExecCount(habit, date, logIndex) {
  const s = weekStart(date); let n = 0;
  for (let i = 0; i < 7; i++) {
    const l = logIndex.get(logKey(habit.id, addDays(s, i)));
    if (l && (l.state === 'full' || l.state === 'minimum')) n++;
  }
  return n;
}

/**
 * 統計：完整率＝完整／已到期排定次數；有執行率＝(完整＋最低)／已到期排定次數。
 * - 事前計畫休息排除於分母；臨時休息留在分母並獨立計數。
 * - 今天尚未記錄不計入；未來日期不計。
 * - 每週 n 次且未指定星期：該週結束後分母才是 n（依區間天數比例），進行中的週只計已執行。
 */
export function habitStats(habits, dates, logIndex, today) {
  const c = { due: 0, full: 0, minimum: 0, missed: 0, restUnplanned: 0, restPlanned: 0, unrecorded: 0, short: 0, extra: 0 };
  const inRange = new Set(dates);
  for (const h of habits) {
    const flexWeeks = new Map();
    for (const date of dates) {
      if (date > today) continue;
      const log = logIndex.get(logKey(h.id, date));
      const st = log && log.state !== 'unrecorded' ? log.state : null;
      const e = habitEntry(h, date);
      if (e && e.kind === 'flex') {
        const ws = weekStart(date);
        if (!flexWeeks.has(ws)) flexWeeks.set(ws, { exec: 0, full: 0, minimum: 0, days: 0, n: e.version.schedule.timesPerWeek || 1 });
        const w = flexWeeks.get(ws);
        w.days++;
        if (st === 'full') { w.exec++; w.full++; }
        else if (st === 'minimum') { w.exec++; w.minimum++; }
        else if (st === 'rest') { log.restType === 'planned' ? c.restPlanned++ : c.restUnplanned++; }
        continue;
      }
      if (!e) { if (st === 'full' || st === 'minimum') c.extra++; continue; }
      if (date === today && !st) continue;
      if (st === 'rest' && log.restType === 'planned') { c.restPlanned++; continue; }
      c.due++;
      if (st === 'full') c.full++;
      else if (st === 'minimum') c.minimum++;
      else if (st === 'missed') c.missed++;
      else if (st === 'rest') c.restUnplanned++;
      else c.unrecorded++;
    }
    for (const [ws, w] of flexWeeks) {
      // 週內在區間且習慣生效的天數，用來處理月初、月底跨週
      let activeDays = 0;
      for (let i = 0; i < 7; i++) { const d = addDays(ws, i); if (inRange.has(d) && habitActiveOn(h, d)) activeDays++; }
      const ended = addDays(ws, 6) < today;
      const target = ended ? Math.max(1, Math.round(w.n * activeDays / 7)) : 0;
      const counted = Math.min(w.exec, Math.max(target, w.exec));
      const due = Math.max(target, counted);
      c.due += due;
      const fullC = Math.min(w.full, due);
      c.full += fullC;
      c.minimum += Math.min(w.minimum, due - fullC);
      c.short += Math.max(0, due - w.exec);
    }
  }
  const executed = c.full + c.minimum;
  return {
    ...c, executed,
    fullRate: c.due ? c.full / c.due : null,
    execRate: c.due ? executed / c.due : null,
  };
}

export const pct = (r) => (r == null ? '—' : Math.round(r * 100) + '%');

/** 待辦提示旗標 */
export function taskFlags(t, today) {
  const open = t.status !== 'done' && t.status !== 'archived';
  const dd = t.dueDate ? diffDays(today, t.dueDate) : null;
  return {
    open,
    overdue: open && dd != null && dd < 0,
    dueToday: open && dd === 0,
    dueSoon: open && dd != null && dd > 0 && dd <= 2,
    stale: open && !!t.scheduledDate && t.scheduledDate < today,
    today: open && t.scheduledDate === today,
  };
}

/**
 * 今日負荷：今天安排的事（含已完成）都算進「已安排」，完成後不會多出可安排時間。
 * 只有退回池、改日期、改成休息才會釋放時間。待估的另外計數，不當成 0。
 */
export function todayLoad(tasks, habitItems, cap, available = null) {
  let planned = 0; let unknown = 0;
  for (const t of tasks) {
    if (t.status === 'archived') continue;
    if (Number.isFinite(t.estimateMinutes)) planned += t.estimateMinutes; else unknown++;
  }
  for (const h of habitItems) {
    if (!h.counts || (h.log && h.log.state === 'rest')) continue;
    if (Number.isFinite(h.minutes)) planned += h.minutes; else unknown++;
  }
  const avail = available == null ? cap : available;
  return { planned, unknown, cap, available: avail, buffer: Math.max(0, avail - cap), remaining: Math.max(0, cap - planned), over: Math.max(0, planned - cap), isOver: planned > cap };
}

function urgency(t, today) {
  const f = taskFlags(t, today);
  if (f.overdue) return 0;
  if (f.dueToday) return 1;
  if (f.dueSoon) return 2;
  if (t.importance === 'high') return 3;
  if (t.dueDate) return 4;
  return 5;
}
export function sortByUrgency(list, today) {
  return [...list].sort((a, b) => urgency(a, today) - urgency(b, today)
    || (a.dueDate || '9999').localeCompare(b.dueDate || '9999')
    || (a.createdAt || '').localeCompare(b.createdAt || ''));
}

/** 待辦池順序：還沒排過的（新加的）放最上面、依緊急度；排過的依使用者拖曳的順序 */
export function poolOrder(list, today) {
  const urg = sortByUrgency(list, today);
  return [...urg.filter((t) => !Number.isFinite(t.order)), ...urg.filter((t) => Number.isFinite(t.order)).sort((a, b) => a.order - b.order)];
}

/** 剛選進今天的事排在今天其他事的後面，不擠掉原本決定先做的；其他事的位置不變 */
export function todayLast(open, today, ids) {
  const all = poolOrder(open, today); const add = new Set(ids);
  const inDay = all.filter((t) => t.scheduledDate === today);
  const next = [...inDay.filter((t) => !add.has(t.id)), ...inDay.filter((t) => add.has(t.id))];
  let k = 0;
  return all.map((t) => (t.scheduledDate === today ? next[k++] : t));
}

/** 這件待辦是不是「今天」做完的（沒有完成日的舊資料，看排定日） */
export function doneOn(t, today) {
  return t.status === 'done' && (t.completedDate || t.scheduledDate) === today;
}

/**
 * 每日最低件數：把今天還沒做的分成「先做這些」與「有餘力再做」。
 * open 要先排好順序；min 為 0 表示不設定，全部留在 focus。
 */
export function splitDaily(open, doneCount, min) {
  if (!(min > 0)) return { focus: [...open], extra: [], reached: false };
  const left = Math.max(0, min - doneCount);
  return { focus: open.slice(0, left), extra: open.slice(left), reached: left === 0 };
}

/** 某個習慣在 from～to 之間做了幾次（完整和最低版本都算，不分高低） */
export function countDone(logs, habitId, from, to) {
  return logs.filter((l) => l.habitId === habitId && l.date >= from && l.date <= to && (l.state === 'full' || l.state === 'minimum')).length;
}

/** 目標文字裡自己寫的天數（例：「至少 15 天」→ 15）；沒寫或超過當月天數就回傳 null */
export function targetDays(text, monthLen) {
  const m = /(?:至少|達到|滿|累積)\s*(\d+)\s*天/.exec(text || '');
  const n = m ? Number(m[1]) : 0;
  return n > 0 && n <= monthLen ? n : null;
}

/** 今日推薦：一件重要的事＋最多兩件「有餘力」（疲累時不推額外） */
export function suggestTasks(tasks, today, energy, remaining) {
  const pool = tasks.filter((t) => {
    const f = taskFlags(t, today);
    return f.open && (!t.scheduledDate || t.scheduledDate < today);
  });
  const sorted = sortByUrgency(pool, today);
  const important = sorted[0] || null;
  if (!important || energy === 'tired') return { important, extras: [] };
  let left = remaining - (Number.isFinite(important.estimateMinutes) ? important.estimateMinutes : 0);
  const extras = [];
  for (const t of sorted.slice(1)) {
    if (extras.length >= 2) break;
    if (Number.isFinite(t.estimateMinutes) && t.estimateMinutes <= left) { extras.push(t); left -= t.estimateMinutes; }
  }
  return { important, extras };
}
