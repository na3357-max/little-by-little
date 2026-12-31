// App 狀態容器與資料操作（所有寫入都經過 commit → 儲存 → 重繪）。
import { lifeDayKey, monthOf, addDays, isWeekend, weekStart, weekdayISO } from './date.js';
import { saveState, nowISO, uid } from './store.js';
import { toast } from './ui.js';
import { habitEntry, indexLogs, logKey, availableFor, capacityOf, weekExecCount, poolOrder, todayLast } from './logic.js';

export const app = {
  S: null,
  today: '',
  UI: {
    tab: 'today', poolFilter: 'all', poolSearch: '', poolSearchOpen: false, poolMulti: false, poolSel: new Set(), poolShowClosed: false,
    recordMonth: null, recordHabit: 'all', selectedDay: null, reviewRange: 'week', showDenominator: false,
    wishSearch: '', showArchivedWishes: false,
    catPose: null, catMsg: 0, sheet: null,
  },
  render: () => {},
  renderSheet: () => {},
};

export function refreshToday() { app.today = lifeDayKey(app.S.settings.timezone, app.S.settings.dayStartHour); return app.today; }
export const touch = (o) => { o.updatedAt = nowISO(); if (!o.createdAt) o.createdAt = o.updatedAt; return o; };

/** 修改狀態 → 儲存 → 重繪 */
export function commit(fn, opts = {}) {
  const r = fn(app.S);
  saveState(app.S).catch((e) => { console.error(e); toast('儲存失敗，請先匯出備份。'); });
  if (opts.render !== false) { app.render(); if (opts.sheet !== false) app.renderSheet(); }
  return r;
}

export function openSheet(name, args = {}) { app.UI.sheet = { name, args }; app.renderSheet(); }
export function closeSheet() { app.UI.sheet = null; app.renderSheet(); }

/* ---------- 每日 ---------- */
export function dayPlanOf(date, create = false) {
  let p = app.S.dayPlans.find((d) => d.date === date);
  if (!p && create) { p = touch({ date, energy: 'normal', energySet: false, availableMinutes: null, chosenHabitVersions: {} }); app.S.dayPlans.push(p); }
  return p || null;
}
export function energyOf(date) { const p = dayPlanOf(date); return (p && p.energy) || 'normal'; }
export function availableOf(date) { return availableFor(date, app.S.settings, dayPlanOf(date)); }
export function capOf(date) { return capacityOf(availableOf(date), app.S.settings.bufferRatio); }
export function defaultMinutes(date) { return isWeekend(date) ? app.S.settings.weekendMinutes : app.S.settings.weekdayMinutes; }

/* ---------- 每週回顧（存在那一週週一的 dayPlan，備份會一起帶走） ---------- */
export function reviewOf(monday) { const p = dayPlanOf(monday); return (p && p.review) || null; }
/** 現在該寫哪一週：週一、週二還沒寫上週的，就先寫上週；其他時候寫這週 */
export function reviewWeek() {
  const cur = weekStart(app.today); const last = addDays(cur, -7);
  return weekdayISO(app.today) <= 2 && !reviewOf(last) && !reviewOf(cur) && app.S.habitLogs.some((l) => l.date >= last && l.date < cur) ? last : cur;
}
export function lastReview() {
  return app.S.dayPlans.filter((p) => p.review).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}

/* ---------- 習慣 ---------- */
export const logIndex = () => indexLogs(app.S.habitLogs);
export function getLog(habitId, date) { return app.S.habitLogs.find((l) => l.habitId === habitId && l.date === date) || null; }

/** 今天要顯示的習慣與版本（疲累時預設低門檻；可手動改當日版本，不改原計畫） */
export function habitItemsFor(date) {
  const idx = logIndex();
  const energy = energyOf(date);
  const plan = dayPlanOf(date);
  const out = [];
  for (const h of app.S.habits) {
    const e = habitEntry(h, date);
    if (!e) continue;
    const chosen = (plan && plan.chosenHabitVersions && plan.chosenHabitVersions[h.id]) || 'normal'; // 不再依電量自動改成最低版本
    const log = idx.get(logKey(h.id, date)) || null;
    const logged = !!(log && log.state !== 'unrecorded');
    let weekly = null; let counts = true;
    if (e.kind === 'flex') {
      const done = weekExecCount(h, date, idx);
      weekly = { done, target: e.version.schedule.timesPerWeek };
      // 用「今天之前」的次數判斷是否算進今日安排，今天做完不會突然釋放時間
      const todayExec = log && (log.state === 'full' || log.state === 'minimum') ? 1 : 0;
      counts = done - todayExec < weekly.target;
    }
    const v = e.version;
    const ver = v[chosen] || v.normal || {};
    out.push({ habit: h, version: v, kind: e.kind, chosen, log, logged, weekly, counts, minutes: Number.isFinite(ver.minutes) ? ver.minutes : null, description: ver.description || v.title });
  }
  return out;
}

export function setHabitLog(habitId, date, state, restType = null) {
  commit((S) => {
    const h = S.habits.find((x) => x.id === habitId);
    const i = S.habitLogs.findIndex((l) => l.habitId === habitId && l.date === date);
    if (state == null) { if (i >= 0) S.habitLogs.splice(i, 1); return; }
    const e = h ? habitEntry(h, date) : null;
    const versionId = e ? (e.version.versionId || h.versionId) : (h && h.versionId) || null;
    const rec = i >= 0 ? S.habitLogs[i] : { habitId, date, actualValue: null, note: null };
    // date＝所屬生活日；doneAt＝實際按下的時間（凌晨補記也看得出來）
    Object.assign(rec, { habitVersionId: versionId, state, restType: state === 'rest' ? (restType || 'unplanned') : null, doneAt: nowISO() });
    touch(rec);
    if (i < 0) S.habitLogs.push(rec);
  });
}

/** 新增或編輯習慣：新版本從 effectiveFrom 起生效，舊紀錄保留原版本 */
export function saveHabit(form, effectiveFrom) {
  return commit((S) => {
    // 只有名稱必填：沒寫做法就用名稱；沒設最低版本就沿用正常版本；沒填時間＝待估
    const mins = (v) => (v === '' || v == null || !(Number(v) > 0) ? null : Number(v));
    const title = form.title.trim();
    const nDesc = (form.normal.description || '').trim() || title;
    const nMin = mins(form.normal.minutes);
    const mDesc = (form.minimum.description || '').trim();
    const fields = {
      title, cue: (form.cue || '').trim(),
      normal: { description: nDesc, minutes: nMin },
      minimum: mDesc ? { description: mDesc, minutes: mins(form.minimum.minutes) ?? nMin } : { description: nDesc, minutes: nMin },
      schedule: cleanSchedule(form.schedule),
    };
    if (form.id) {
      const h = S.habits.find((x) => x.id === form.id);
      const versionId = uid('v_');
      h.versions = (h.versions || []).filter((v) => v.effectiveFrom < effectiveFrom);
      h.versions.push({ versionId, effectiveFrom, ...fields });
      Object.assign(h, fields, { versionId, goalId: form.goalId ?? h.goalId });
      if (effectiveFrom < h.startDate) h.startDate = effectiveFrom;
      touch(h);
      return h;
    }
    const id = uid('h_'); const versionId = uid('v_');
    const h = touch({ id, goalId: form.goalId || null, ...fields, startDate: effectiveFrom, endDate: null, trialDays: Number(form.trialDays) || 7, status: form.status || 'active', versionId, versions: [{ versionId, effectiveFrom, ...fields }] });
    S.habits.push(h);
    return h;
  });
}
export function cleanSchedule(s) {
  if (s.type === 'daily') return { type: 'daily' };
  if (s.type === 'weekdays') return { type: 'weekdays', days: [...new Set(s.days || [])].sort() };
  const out = { type: 'weeklyTarget', timesPerWeek: Number(s.timesPerWeek) || 1 };
  if (s.days && s.days.length) out.days = [...new Set(s.days)].sort();
  return out;
}

export function archiveEnd(h) {
  const y = addDays(app.today, -1);
  return y < h.startDate ? addDays(h.startDate, -1) : y;
}

export function setHabitStatus(habitId, status) {
  commit((S) => {
    const h = S.habits.find((x) => x.id === habitId);
    const prev = h.status;
    // 從暫停恢復：把暫停期間記下來，統計時不算未完成
    if (prev === 'paused' && status !== 'paused' && h.pausedFrom) {
      const to = addDays(app.today, -1);
      if (to >= h.pausedFrom) (h.pauses = h.pauses || []).push({ from: h.pausedFrom, to });
      delete h.pausedFrom;
    }
    // 從封存拿回來：封存期間記成暫停（不算沒做到），從今天起重新出現
    if (prev === 'archived' && status !== 'archived') {
      const from = h.endDate ? addDays(h.endDate, 1) : h.startDate; const to = addDays(app.today, -1);
      if (from <= to) (h.pauses = h.pauses || []).push({ from, to });
    }
    if (status === 'paused' && prev !== 'paused') h.pausedFrom = app.today;
    h.status = status;
    // 封存當天起就不出現：最後有效日＝昨天（還沒開始的習慣則是開始日前一天，等於從沒排過）
    h.endDate = status === 'archived' ? archiveEnd(h) : null;
    touch(h);
  });
}

/* ---------- 待辦 ---------- */
export function addTask(title, extra = {}) {
  return commit((S) => {
    const t = touch({ id: uid('t_'), title: title.trim(), category: '未分類', estimateMinutes: null, dueDate: null, scheduledDate: null, importance: 'normal', status: 'inbox', completedAt: null, ...extra });
    if (t.scheduledDate) t.status = 'scheduled';
    S.tasks.unshift(t);
    if (t.scheduledDate === app.today) putLast(S, [t.id]);
    return t;
  });
}
export function updateTask(id, patch) {
  commit((S) => {
    const t = S.tasks.find((x) => x.id === id);
    if (!t) return;
    const joins = patch.scheduledDate === app.today && t.scheduledDate !== app.today;
    Object.assign(t, patch);
    if (t.status !== 'done' && t.status !== 'archived') t.status = t.scheduledDate ? 'scheduled' : 'inbox';
    touch(t);
    if (joins) putLast(S, [id]);
  });
}
/** 把剛選進今天的事接到今天最後面 */
function putLast(S, ids) {
  if (!ids.length) return;
  const open = S.tasks.filter((t) => t.status !== 'done' && t.status !== 'archived');
  todayLast(open, app.today, ids).forEach((t, i) => { if (t.order !== i) { t.order = i; touch(t); } });
}
export function scheduleTasks(ids, date, { keepOrder = false } = {}) {
  commit((S) => {
    const added = [];
    for (const id of ids) {
      const t = S.tasks.find((x) => x.id === id);
      if (!t || t.status === 'done' || t.status === 'archived') continue;
      if (date === app.today && t.scheduledDate !== date) added.push(id);
      t.scheduledDate = date || null; t.status = date ? 'scheduled' : 'inbox'; touch(t);
    }
    if (!keepOrder) putLast(S, added);
  });
}
export function toggleTaskDone(id) {
  commit((S) => {
    const t = S.tasks.find((x) => x.id === id);
    if (t.status === 'done') { t.status = t.scheduledDate ? 'scheduled' : 'inbox'; t.completedAt = null; }
    else { t.status = 'done'; t.completedAt = nowISO(); t.completedDate = app.today; }
    touch(t);
  });
}
export function archiveTasks(ids) {
  commit((S) => { for (const id of ids) { const t = S.tasks.find((x) => x.id === id); if (t) { t.statusBeforeArchive = t.status; t.status = 'archived'; touch(t); } } });
}
/** 刪除待辦（從資料移除）；回傳被刪的項目與原位置，供「復原」放回 */
export function deleteTasks(ids) {
  const set = new Set(ids);
  return commit((S) => {
    const removed = [];
    S.tasks.forEach((t, i) => { if (set.has(t.id)) removed.push({ t, i }); });
    S.tasks = S.tasks.filter((t) => !set.has(t.id));
    return removed;
  });
}
/** 待辦池拖曳排序：ids 是目前畫面上（可能有篩選）的新順序；沒顯示的事情維持原本位置 */
export function reorderTasks(ids) {
  commit((S) => {
    const open = poolOrder(S.tasks.filter((t) => t.status !== 'done' && t.status !== 'archived'), app.today);
    const vis = new Set(ids); const byId = new Map(open.map((t) => [t.id, t]));
    let k = 0;
    open.map((t) => (vis.has(t.id) ? byId.get(ids[k++]) : t)).forEach((t, i) => { if (t && t.order !== i) { t.order = i; touch(t); } });
  });
}
export function undeleteTasks(removed) {
  commit((S) => { for (const { t, i } of removed) if (!S.tasks.some((x) => x.id === t.id)) S.tasks.splice(Math.min(i, S.tasks.length), 0, t); });
}
export function restoreTask(id) {
  commit((S) => { const t = S.tasks.find((x) => x.id === id); t.status = t.scheduledDate ? 'scheduled' : 'inbox'; t.completedAt = null; touch(t); });
}

/* ---------- 月目標 ---------- */
export const goalsOfMonth = (ym) => app.S.goals.filter((g) => g.month === ym && g.status !== 'archived' && g.status !== 'draft');
export const activeGoals = (ym) => app.S.goals.filter((g) => g.month === ym && g.status === 'active');
export const habitsOfGoal = (gid) => app.S.habits.filter((h) => h.goalId === gid && h.status !== 'archived');
/** 本月新培養的習慣數（屬於本月目標且未封存） */
export function newHabitCount(ym) {
  const ids = new Set(activeGoals(ym).map((g) => g.id));
  return app.S.habits.filter((h) => ids.has(h.goalId) && h.status === 'active' && h.startDate >= ym + '-01').length;
}

/** 草稿確認：建立正式目標與習慣；不覆蓋任何已確認的 ID */
export function acceptDraft(draftId, plan) {
  return commit((S) => {
    const d = S.aiDrafts.find((x) => x.id === draftId);
    const created = [];
    plan.goals.forEach((g, gi) => {
      const gid = uid('g_');
      const start = g.habits.reduce((m, h) => (h.startDate < m ? h.startDate : m), g.habits[0] ? g.habits[0].startDate : app.today);
      const goal = touch({ id: gid, month: plan.month, title: g.title, why: g.why || '', outcome: g.outcome, status: 'active', effectiveFrom: start, trialDays: (g.habits[0] && g.habits[0].trialDays) || 7, versions: [], sourceDraftId: draftId, sourceWishId: g.wishId || null, continuedFrom: g.continuedFrom || null });
      S.goals.push(goal);
      created.push(goal);
      if (g.wishId) { const w = S.wishes.find((x) => x.id === g.wishId); if (w) { w.status = 'selected'; w.linkedGoalIds = [...new Set([...(w.linkedGoalIds || []), gid])]; touch(w); } }
      if (g.continuedFrom) { const old = S.goals.find((x) => x.id === g.continuedFrom); if (old) { old.status = 'continued'; touch(old); for (const h of S.habits) if (h.goalId === old.id && h.status !== 'archived') { h.goalId = gid; touch(h); } } }
      for (const h of g.habits) {
        const id = uid('h_'); const versionId = uid('v_');
        const fields = { title: h.title, cue: h.cue, normal: { ...h.normal }, minimum: { ...h.minimum }, schedule: { ...h.schedule } };
        S.habits.push(touch({ id, goalId: gid, ...fields, startDate: h.startDate, endDate: null, trialDays: h.trialDays || 7, status: 'active', versionId, versions: [{ versionId, effectiveFrom: h.startDate, ...fields }] }));
      }
    });
    if (d) { d.status = 'accepted'; d.acceptedAt = nowISO(); d.rawValidatedPlan = plan; touch(d); }
    return created;
  });
}

export function monthNow() { return monthOf(app.today); }
