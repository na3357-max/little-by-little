// 日期工具：一律使用「使用者時區（預設 Asia/Taipei）」的本地日期鍵 YYYY-MM-DD。
// 日期鍵之間的運算用 UTC 午夜，避免夏令時間或裝置時區影響。

export const DEFAULT_TZ = 'Asia/Taipei';
const fmtCache = new Map();

function dtf(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
  }
  return fmtCache.get(tz);
}

/** 今天的日期鍵（依時區） */
export function todayKey(tz = DEFAULT_TZ, now = new Date()) {
  let parts;
  try { parts = dtf(tz).formatToParts(now); } catch { parts = dtf(DEFAULT_TZ).formatToParts(now); }
  const g = (t) => parts.find((p) => p.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

/** 生活日：換日時間（預設凌晨 4 點）之前，仍算前一天。例：12/18 01:30 → 12/17 */
export function lifeDayKey(tz = DEFAULT_TZ, startHour = 4, now = new Date()) {
  const h = Number.isFinite(startHour) ? Math.min(Math.max(startHour, 0), 12) : 4;
  return todayKey(tz, new Date(now.getTime() - h * 3600000));
}

export function parseKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function fmtKey(d) { return d.toISOString().slice(0, 10); }

/** 是否為合法的 YYYY-MM-DD（含真實存在的日期） */
export function isKey(k) {
  return typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k) && fmtKey(parseKey(k)) === k;
}
export function isMonth(m) { return typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m); }

export function addDays(k, n) { const d = parseKey(k); d.setUTCDate(d.getUTCDate() + n); return fmtKey(d); }
/** b - a 的天數 */
export function diffDays(a, b) { return Math.round((parseKey(b) - parseKey(a)) / 86400000); }
/** 1=週一 … 7=週日 */
export function weekdayISO(k) { const w = parseKey(k).getUTCDay(); return w === 0 ? 7 : w; }
export function isWeekend(k) { return weekdayISO(k) >= 6; }
export function monthOf(k) { return k.slice(0, 7); }
export function daysInMonth(ym) { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
export function monthDays(ym) {
  return Array.from({ length: daysInMonth(ym) }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
}
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export function weekStart(k) { return addDays(k, 1 - weekdayISO(k)); }
export function weekDays(k) { const s = weekStart(k); return Array.from({ length: 7 }, (_, i) => addDays(s, i)); }
export function rangeKeys(a, b) { const out = []; for (let k = a; k <= b; k = addDays(k, 1)) out.push(k); return out; }

export const WD = ['一', '二', '三', '四', '五', '六', '日'];
export function wdLabel(k) { return '星期' + WD[weekdayISO(k) - 1]; }
export function labelLong(k) { const [, m, d] = k.split('-').map(Number); return `${m} 月 ${d} 日 · ${wdLabel(k)}`; }
export function labelMD(k) { const [, m, d] = k.split('-').map(Number); return `${m}/${d}`; }
export function labelMonth(ym) { const [y, m] = ym.split('-').map(Number); return `${y} 年 ${m} 月`; }
export function labelMonthShort(ym) { return `${Number(ym.slice(5, 7))} 月`; }

/** 相對日期描述：今天、明天、昨天、3 天後… */
export function relLabel(k, today) {
  const d = diffDays(today, k);
  if (d === 0) return '今天';
  if (d === 1) return '明天';
  if (d === 2) return '後天';
  if (d === -1) return '昨天';
  if (d < 0) return `${-d} 天前`;
  if (d < 7) return `${d} 天後`;
  return labelMD(k);
}
