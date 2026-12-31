// 底部面板（編輯、匯入、審核、設定）。表單值以 data-bind 綁在 sheet.args.form，重繪不會遺失輸入。
import {
  app, commit, openSheet, closeSheet, touch, dayPlanOf, availableOf, capOf, defaultMinutes, habitItemsFor, setHabitLog,
  saveHabit, setHabitStatus, archiveEnd, deleteTasks, cleanSchedule as cleanSched, updateTask, scheduleTasks, toggleTaskDone, archiveTasks, addTask, activeGoals, habitsOfGoal,
  newHabitCount, acceptDraft, monthNow, getLog, reviewOf, reviewWeek,
} from './core.js';
import { CHOICE } from './views/record.js';
import { hasMinimum, stampMark } from './views/today.js';
import { esc, toast, askConfirm, downloadFile, copyText, sticker, ARROW, ICON } from './ui.js';
import { addDays, labelLong, labelMD, relLabel, addMonths, labelMonth, labelMonthShort, weekdayISO, isKey, WD, monthOf } from './date.js';
import { taskFlags, todayLoad, scheduleText, habitEntry, habitVersionAt, ENERGY, countDone } from './logic.js';
import { parseJSONText, validatePlan, planHash, buildPlanPrompt, validateBackup, mergeData, COLLECTIONS, COLLECTION_LABEL, MAX_GOALS, MAX_NEW_HABITS } from './importer.js';
import { uid, nowISO, exportBackup, replaceState, buildDemo, clearDemo, emptyState, migrate, backend, SCHEMA_VERSION, upgradeBackupData } from './store.js';
import { APP_VERSION } from './version.js';

const ESTIMATES = [5, 10, 15, 30, 60];
const TZS = ['Asia/Taipei', 'Asia/Tokyo', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Singapore', 'Europe/London', 'America/Los_Angeles', 'America/New_York'];
/* 新增習慣的範本：都是每週一次，附最低版本 */
const HABIT_TPL = [
  { title: '打扮日', cue: '出門前', normal: { description: '化好妝，拍 3～5 段（前一晚先掛好衣服）', minutes: 10 }, minimum: { description: '擦口紅，拍一張全身照', minutes: 2 }, schedule: { type: 'weekdays', days: [3] }, skipWeeks: 0 },
  { title: '剪輯', cue: '洗完澡後', normal: { description: '剪 25 分鐘，時間到就停', minutes: 25 }, minimum: { description: '只選 3 段素材', minutes: 5 }, schedule: { type: 'weekdays', days: [4] }, skipWeeks: 1 },
];
const clone = (o) => JSON.parse(JSON.stringify(o));
const A = () => app.UI.sheet.args;
const F = () => app.UI.sheet.args.form;
const rerender = () => app.renderSheet();

/* ---------- 表單小元件 ---------- */
const field = (label, inner, hint = '') => `<label class="field"><span>${label}</span>${inner}${hint ? `<small>${hint}</small>` : ''}</label>`;
const input = (path, val, attrs = '') => `<input data-bind="${path}" value="${esc(val ?? '')}" ${attrs}>`;
const numInput = (path, val, attrs = '') => `<input data-bind="${path}" data-type="num" type="number" inputmode="numeric" min="1" value="${val ?? ''}" ${attrs}>`;
const area = (path, val, attrs = '') => `<textarea data-bind="${path}" ${attrs}>${esc(val ?? '')}</textarea>`;
const errorList = (errs) => (errs && errs.length ? `<div class="errors" role="alert"><strong>需要修正</strong><ul>${errs.map((e) => `<li>${e.path ? `<code>${esc(e.path)}</code> ` : ''}${esc(e.msg || e)}</li>`).join('')}</ul></div>` : '');
const warnList = (ws) => (ws && ws.length ? `<div class="warnings"><strong>請留意</strong><ul>${ws.map((e) => `<li>${e.path ? `<code>${esc(e.path)}</code> ` : ''}${esc(e.msg)}</li>`).join('')}</ul></div>` : '');

function scheduleEditor(path, s) {
  const days = s.days || [];
  return `<div class="field"><span>頻率</span>
    <select data-bind="${path}.type" data-rerender="1">
      <option value="daily" ${s.type === 'daily' ? 'selected' : ''}>每天</option>
      <option value="weekdays" ${s.type === 'weekdays' ? 'selected' : ''}>指定星期</option>
      <option value="weeklyTarget" ${s.type === 'weeklyTarget' ? 'selected' : ''}>每週 n 次</option>
    </select>
    ${s.type === 'weeklyTarget' ? `<div class="inline">每週 <input class="w4" data-bind="${path}.timesPerWeek" data-type="num" type="number" min="1" max="7" inputmode="numeric" value="${s.timesPerWeek || 3}"> 次</div>` : ''}
    ${s.type !== 'daily' ? `<div class="daypick" role="group" aria-label="星期">${WD.map((w, i) => `<button type="button" class="${days.includes(i + 1) ? 'active' : ''}" data-act="sch-day" data-path="${path}" data-d="${i + 1}" aria-pressed="${days.includes(i + 1)}">${w}</button>`).join('')}</div>
      ${s.type === 'weeklyTarget' ? '<small>不選星期＝這週自己安排，沒做的天不算失敗。</small>' : ''}` : ''}
  </div>`;
}

function habitFields(path, h, opts = {}) {
  return `${field('習慣名稱', input(path + '.title', h.title, 'placeholder="例如：睡前閱讀"'))}
    ${field('觸發線索（在什麼之後）', input(path + '.cue', h.cue, 'placeholder="例如：擦完乳液後"'), opts.anchors && opts.anchors.length ? `<span class="chips tight">${opts.anchors.map((a) => `<button type="button" class="chip" data-act="cue-pick" data-path="${path}.cue" data-v="${esc(a)}">${esc(a)}</button>`).join('')}</span>` : '')}
    <p class="ifthen preview"><span>${esc(h.cue || '…之後')}</span><span class="arrow">${ARROW}</span><span>${esc((h.normal && h.normal.description) || '做一件小事')}</span></p>
    <div class="grid2">${field('正常版本', input(path + '.normal.description', h.normal && h.normal.description, 'placeholder="閱讀 10 分鐘"'))}${field('分鐘', numInput(path + '.normal.minutes', h.normal && h.normal.minutes))}</div>
    <div class="grid2">${field('低門檻版本（疲累時）', input(path + '.minimum.description', h.minimum && h.minimum.description, 'placeholder="閱讀 2 頁"'))}${field('分鐘', numInput(path + '.minimum.minutes', h.minimum && h.minimum.minutes))}</div>
    ${scheduleEditor(path + '.schedule', h.schedule || { type: 'daily' })}`;
}

function anchorsList(excludeId) {
  return app.S.habits.filter((h) => h.status !== 'archived' && h.id !== excludeId).map((h) => h.title + '後').slice(0, 6);
}

/* ---------- 面板定義 ---------- */
export const SHEETS = {
  /* 可用時間 */
  avail: {
    title: () => '今天可用的自由時間',
    body() {
      const cur = availableOf(app.today); const def = defaultMinutes(app.today);
      return `<p class="muted">扣掉工作、交通、拍攝、吃飯、休息之後，真正能分配的時間。建議容量會再留 ${Math.round(app.S.settings.bufferRatio * 100)}% 緩衝。</p>
      <div class="chips">${[30, 60, 90, 120, 180, 240].map((m) => `<button class="chip ${cur === m ? 'active' : ''}" data-act="avail-set" data-v="${m}">${m} 分</button>`).join('')}</div>
      <form class="form" data-form="avail-custom"><input name="m" type="number" min="0" max="960" inputmode="numeric" placeholder="自訂分鐘" aria-label="自訂分鐘"><button type="submit" aria-label="套用">✓</button></form>
      <button class="btn secondary" style="margin-top:14px" data-act="avail-set" data-v="">回到預設（${def} 分）</button>`;
    },
  },

  /* 習慣狀態 */
  habitState: {
    title: () => '記錄狀態',
    body() {
      const { habitId, date } = A();
      const h = app.S.habits.find((x) => x.id === habitId);
      if (!h) return '<p>找不到這個習慣。</p>';
      const v = habitVersionAt(h, date);
      const log = getLog(habitId, date);
      const cur = log ? (log.state === 'rest' ? 'rest-' + (log.restType || 'unplanned') : log.state) : null;
      const plan = dayPlanOf(date);
      const chosen = (plan && plan.chosenHabitVersions && plan.chosenHabitVersions[habitId]) || ((plan && plan.energy) === 'tired' ? 'minimum' : 'normal');
      const opt = (k, st, label, sub) => `<button class="state-opt ${cur === k ? 'active' : ''}" data-act="state-set" data-st="${st}" data-k="${k}" aria-pressed="${cur === k}"><span class="stk-wrap">${st === 'missed' ? '<i class="stk-none"></i>' : stampMark(st, 28)}</span><span><strong>${label}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
      const notSched = !habitEntry(h, date);
      return `<p class="muted">${esc(v.title)} · ${labelLong(date)}${notSched ? ' · 非排定日' : ''}</p>
      <div class="state-list">
        ${opt('full', 'full', '完整完成', v.normal.description)}
        ${hasMinimum(v) || cur === 'minimum' ? opt('minimum', 'minimum', '最低版本', v.minimum.description) : ''}
        ${opt('rest-planned', 'rest', '計畫休息', '事前決定休息，不算進分母')}
        ${opt('rest-unplanned', 'rest', '臨時休息', '原本有排，臨時休息；仍留在分母')}
        ${opt('missed', 'missed', '未完成', '沒做也沒關係，誠實記下來就好')}
      </div>
      ${log ? '<button class="subbtn" data-act="state-clear">清除紀錄（改回未記錄）</button>' : ''}
      <button class="subbtn" data-act="habit-edit-from-state" data-id="${h.id}">編輯這個習慣</button>`;
    },
    actions: {
      'state-set'(el) {
        const { habitId, date } = A();
        setHabitLog(habitId, date, el.dataset.st, el.dataset.k === 'rest-planned' ? 'planned' : el.dataset.k === 'rest-unplanned' ? 'unplanned' : null);
        closeSheet();
      },
      'state-clear'() { const { habitId, date } = A(); setHabitLog(habitId, date, null); closeSheet(); },
      'state-version'(el) {
        const { habitId, date } = A();
        commit(() => { const p = dayPlanOf(date, true); p.chosenHabitVersions = { ...(p.chosenHabitVersions || {}), [habitId]: el.dataset.v }; touch(p); });
      },
      'habit-edit-from-state'(el) { openSheet('habitEdit', { id: el.dataset.id }); },
    },
  },

  /* 待辦編輯 */
  taskEdit: {
    title: () => '待辦內容',
    init(args) {
      const t = app.S.tasks.find((x) => x.id === args.id);
      args.form = t ? clone(t) : null;
      args.custom = t && Number.isFinite(t.estimateMinutes) && !ESTIMATES.includes(t.estimateMinutes);
    },
    body() {
      const f = F(); if (!f) return '<p>找不到這件事。</p>';
      const cats = app.S.settings.categories;
      const est = f.estimateMinutes;
      const fl = taskFlags(f, app.today);
      return `${fl.overdue ? `<div class="notice overflow">已經過了截止日（${labelMD(f.dueDate)}）。可以拆小一點、和相關的人協商，或調整安排；App 不會自動幫你改期限。</div>` : ''}
      ${field('事情', input('title', f.title, 'required'))}
      ${field('分類', `<select data-bind="category">${cats.map((c) => `<option ${c === f.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}${cats.includes(f.category) ? '' : `<option selected>${esc(f.category)}</option>`}</select>`)}
      <div class="field"><span>估時（選填）</span><div class="chips tight">${ESTIMATES.map((m) => `<button type="button" class="chip ${est === m && !A().custom ? 'active' : ''}" data-act="est" data-v="${m}">${m} 分</button>`).join('')}<button type="button" class="chip ${A().custom ? 'active' : ''}" data-act="est" data-v="custom">自訂</button><button type="button" class="chip ${est == null ? 'active' : ''}" data-act="est" data-v="">不填</button></div>
        ${A().custom ? `<div class="inline"><input class="w6" data-bind="estimateMinutes" data-type="num" type="number" min="1" inputmode="numeric" value="${est ?? ''}"> 分</div>` : ''}</div>
      <div class="field"><span>重要程度</span><div class="seg wide"><button type="button" class="${f.importance !== 'high' ? 'active' : ''}" data-act="imp" data-v="normal">一般</button><button type="button" class="${f.importance === 'high' ? 'active' : ''}" data-act="imp" data-v="high">★ 重要</button></div></div>
      <div class="grid2">${field('截止日', `<input type="date" data-bind="dueDate" value="${f.dueDate || ''}">`)}${field('預定處理日', `<input type="date" data-bind="scheduledDate" value="${f.scheduledDate || ''}">`)}</div>
      <div class="chips tight"><button type="button" class="chip" data-act="sched-quick" data-v="0">排今天</button><button type="button" class="chip" data-act="sched-quick" data-v="1">排明天</button><button type="button" class="chip" data-act="sched-quick" data-v="">不排（留在池裡）</button></div>
      <button class="btn" data-act="task-save" style="margin-top:14px">儲存</button>
      <div class="row-btns two" style="margin-top:8px"><button class="btn secondary" data-act="task-toggle-done">${f.status === 'done' ? '改回未完成' : '完成'}</button><button class="btn secondary" data-act="task-archive">${f.status === 'archived' ? '還原' : '封存'}</button></div>
      <button class="btn danger-outline" style="margin-top:8px" data-act="task-delete">刪除這件事</button>
      <div class="split"><span class="small-title">拆解成小步驟</span><form class="form" data-form="task-split"><input name="t" placeholder="先做的一小步，例如：列出要確認的三件事" aria-label="拆出小步驟" autocomplete="off"><button type="submit" aria-label="加入小步驟">＋</button></form></div>`;
    },
    actions: {
      est(el) { const v = el.dataset.v; A().custom = v === 'custom'; F().estimateMinutes = v === '' ? null : v === 'custom' ? F().estimateMinutes : Number(v); rerender(); },
      imp(el) { F().importance = el.dataset.v; rerender(); },
      'sched-quick'(el) { F().scheduledDate = el.dataset.v === '' ? null : addDays(app.today, Number(el.dataset.v)); rerender(); },
      async 'task-save'() {
        const f = F();
        if (!f.title || !f.title.trim()) { toast('事情名稱不能空白'); return; }
        const orig = app.S.tasks.find((x) => x.id === f.id);
        const fl = taskFlags(orig, app.today);
        if ((fl.dueToday || fl.overdue || fl.dueSoon) && f.dueDate === orig.dueDate && orig.scheduledDate && f.scheduledDate !== orig.scheduledDate && (!f.scheduledDate || f.scheduledDate > f.dueDate)) {
          if (!(await askConfirm(`這件的截止日是 ${labelMD(f.dueDate)}，確定要${f.scheduledDate ? '改到 ' + labelMD(f.scheduledDate) : '退回池裡'}？截止日不會被改動。`, { ok: '確定延後' }))) return;
        }
        if (f.estimateMinutes != null && !(f.estimateMinutes > 0)) f.estimateMinutes = null;
        updateTask(f.id, { title: f.title.trim(), category: f.category, estimateMinutes: f.estimateMinutes, importance: f.importance, dueDate: f.dueDate || null, scheduledDate: f.scheduledDate || null });
        closeSheet(); toast('已儲存');
      },
      'task-toggle-done'() { toggleTaskDone(F().id); closeSheet(); },
      async 'task-delete'() {
        const f = F();
        if (!(await askConfirm(`確定刪除「${f.title}」？`, { ok: '確認刪除', danger: true }))) return;
        deleteTasks([f.id]); closeSheet(); toast('已刪除');
      },
      'task-archive'() {
        const id = F().id;
        if (F().status === 'archived') { updateTask(id, { status: 'inbox' }); closeSheet(); return; }
        archiveTasks([id]); closeSheet();
        toast('已封存', { label: '復原', run: () => updateTask(id, { status: 'inbox' }) });
      },
    },
    forms: {
      'task-split'(form) {
        const v = form.t.value.trim(); if (!v) return;
        const f = F();
        addTask(v, { category: f.category, dueDate: f.dueDate || null });
        form.t.value = ''; toast('小步驟已放進待辦池');
      },
    },
  },

  /* 選日期（多選或單件） */
  datePick: {
    title: () => '安排到哪一天？',
    body() {
      const n = A().ids.length;
      const nextMon = addDays(app.today, 8 - weekdayISO(app.today));
      return `<p class="muted">${n} 件事情。只是預定處理日，不會改截止日。</p>
      <div class="chips"><button class="chip" data-act="dp-set" data-v="${app.today}">今天</button><button class="chip" data-act="dp-set" data-v="${addDays(app.today, 1)}">明天</button><button class="chip" data-act="dp-set" data-v="${addDays(app.today, 2)}">後天</button><button class="chip" data-act="dp-set" data-v="${nextMon}">下週一</button></div>
      <form class="form" data-form="dp-custom"><input type="date" name="d" min="${app.today}" aria-label="自訂日期"><button type="submit" aria-label="套用">✓</button></form>
      <button class="btn secondary" style="margin-top:14px" data-act="dp-set" data-v="">退回池裡（不排日期）</button>`;
    },
    actions: { 'dp-set'(el) { applyDatePick(el.dataset.v || null); } },
    forms: { 'dp-custom'(form) { if (isKey(form.d.value)) applyDatePick(form.d.value); } },
  },

  /* 超出容量時的調整 */
  adjust: {
    title: () => '調整今天的份量',
    body() {
      const mode = A().mode || 'later';
      const items = habitItemsFor(app.today);
      const todays = app.S.tasks.filter((t) => t.scheduledDate === app.today && t.status !== 'done' && t.status !== 'archived');
      const load = todayLoad(app.S.tasks.filter((t) => t.scheduledDate === app.today && t.status !== 'archived'), items, capOf(app.today), availableOf(app.today));
      const head = load.isOver ? `<div class="notice overflow">目前超出約 <b>${load.over} 分</b>（已安排 ${load.planned}／建議 ${load.cap}）。</div>` : '<div class="notice ok">已經在建議容量內了。</div>';
      const seg = `<div class="seg wide">${[['later', '延後'], ['less', '減量'], ['split', '拆解']].map(([k, v]) => `<button class="${mode === k ? 'active' : ''}" data-act="adj-mode" data-v="${k}">${v}</button>`).join('')}</div>`;
      const est = (t) => (Number.isFinite(t.estimateMinutes) ? t.estimateMinutes + ' 分' : '待估');
      let list = '';
      if (mode === 'later') {
        list = todays.map((t) => { const f = taskFlags(t, app.today); return `<div class="adj-row"><div><strong>${esc(t.title)}</strong><span class="small">${est(t)}${f.dueToday ? ' · <em class="warn">今天截止</em>' : f.overdue ? ' · <em class="warn">已逾期</em>' : ''}</span></div><div class="row-btns"><button class="subbtn" data-act="adj-pool" data-id="${t.id}">退回池</button><button class="subbtn" data-act="adj-tomorrow" data-id="${t.id}">明天</button></div></div>`; }).join('') || '<p class="empty">今天沒有可延後的待辦。</p>';
      } else if (mode === 'less') {
        list = items.filter((i) => !i.logged && i.chosen === 'normal').map((i) => `<div class="adj-row"><div><strong>${esc(i.version.normal.description)}</strong><span class="small">可改成：${esc(i.version.minimum.description)}（${i.version.minimum.minutes} 分）</span></div><button class="subbtn" data-act="adj-min" data-id="${i.habit.id}">用低門檻</button></div>`).join('')
          + todays.map((t) => `<div class="adj-row"><div><strong>${esc(t.title)}</strong><span class="small">${est(t)} · 可以縮小範圍再估時</span></div><button class="subbtn" data-act="adj-edit" data-id="${t.id}">改估時</button></div>`).join('') || '<p class="empty">沒有可以減量的項目。</p>';
      } else {
        list = todays.map((t) => `<div class="adj-row col"><div><strong>${esc(t.title)}</strong><span class="small">${est(t)}</span></div><form class="form tight" data-form="adj-split" data-id="${t.id}"><input name="t" placeholder="今天只做的一小步" aria-label="今天只做的一小步" autocomplete="off"><select name="m" aria-label="估時">${[5, 10, 15, 30].map((m) => `<option value="${m}" ${m === 15 ? 'selected' : ''}>${m} 分</option>`).join('')}</select><button type="submit" aria-label="拆出">＋</button></form></div>`).join('') || '<p class="empty">今天沒有可拆解的待辦。</p>';
        list += '<p class="tiny">拆出的一小步會排在今天，原本的事情退回待辦池，不會被刪掉。</p>';
      }
      return head + seg + `<div class="adj-list">${list}</div>`;
    },
    actions: {
      'adj-mode'(el) { A().mode = el.dataset.v; rerender(); },
      async 'adj-pool'(el) { if (await deadlineGuard(el.dataset.id, null)) scheduleTasks([el.dataset.id], null); },
      async 'adj-tomorrow'(el) { const d = addDays(app.today, 1); if (await deadlineGuard(el.dataset.id, d)) scheduleTasks([el.dataset.id], d); },
      'adj-min'(el) { commit(() => { const p = dayPlanOf(app.today, true); p.chosenHabitVersions = { ...(p.chosenHabitVersions || {}), [el.dataset.id]: 'minimum' }; touch(p); }); },
      'adj-edit'(el) { openSheet('taskEdit', { id: el.dataset.id }); },
    },
    forms: {
      'adj-split'(form) {
        const v = form.t.value.trim(); if (!v) return;
        const orig = app.S.tasks.find((x) => x.id === form.dataset.id);
        addTask(v, { category: orig.category, dueDate: orig.dueDate, scheduledDate: app.today, estimateMinutes: Number(form.m.value) });
        scheduleTasks([orig.id], null);
        toast('已拆出一小步，原本的事情回到待辦池');
      },
    },
  },

  /* 之前排了沒做的事 */
  stale: {
    title: () => '之前安排、還沒完成的事',
    body() {
      const list = app.S.tasks.filter((t) => taskFlags(t, app.today).stale);
      if (!list.length) return '<p class="empty">都處理好了。</p>';
      return `<p class="muted">不會自動堆到今天。每件選一個去處就好。</p>` + list.map((t) => {
        const f = taskFlags(t, app.today);
        return `<div class="adj-row col"><div><strong>${esc(t.title)}</strong><span class="small">原排 ${relLabel(t.scheduledDate, app.today)}${t.dueDate ? ` · 截止 ${relLabel(t.dueDate, app.today)}` : ''}${f.overdue ? ' · <em class="warn">已逾期</em>' : ''}</span></div>
          <div class="row-btns"><button class="subbtn" data-act="st-today" data-id="${t.id}">改今天</button><button class="subbtn" data-act="st-pool" data-id="${t.id}">退回池</button><button class="subbtn" data-act="st-date" data-id="${t.id}">選日期</button><button class="subbtn" data-act="st-done" data-id="${t.id}">其實做完了</button></div></div>`;
      }).join('');
    },
    actions: {
      'st-today'(el) { scheduleTasks([el.dataset.id], app.today); },
      'st-pool'(el) { scheduleTasks([el.dataset.id], null); },
      'st-date'(el) { openSheet('datePick', { ids: [el.dataset.id], back: 'stale' }); },
      'st-done'(el) { toggleTaskDone(el.dataset.id); },
    },
  },

  /* 月初設定 */
  monthSetup: {
    title: () => `${labelMonthShort(monthNow())}的小目標`,
    init(args) {
      const pre = [...(app.UI.wishSel || [])].map((id) => app.S.wishes.find((w) => w.id === id)).filter((w) => w && w.status !== 'archived');
      args.form = { step: args.continue ? 'continue' : 'pick', sel: args.fromWish ? pre.map(wishToSel) : (args.wishId ? [wishToSel(app.S.wishes.find((w) => w.id === args.wishId))] : []), newText: '' };
    },
    body() {
      const f = F(); const ym = monthNow();
      const free = MAX_GOALS - activeGoals(ym).length;
      if (free <= 0) return `<p>本月已經有 ${MAX_GOALS} 個目標。想換的話，先在目標上選「結束／延續」。</p>`;
      if (f.step === 'continue') {
        const prev = activeGoals(addMonths(ym, -1));
        return `<p class="muted">上個月的目標可以直接延續，習慣照常進行，紀錄都會保留。</p>${prev.map((g) => `<div class="adj-row"><div><strong>${esc(g.title)}</strong><span class="small">${esc(g.outcome)} · ${habitsOfGoal(g.id).length} 個習慣</span></div><button class="subbtn" data-act="ms-continue" data-id="${g.id}">延續</button></div>`).join('') || '<p class="empty">上個月沒有進行中的目標。</p>'}
          <button class="btn secondary" data-act="ms-step" data-v="pick" style="margin-top:14px">改成設定新目標</button>`;
      }
      if (f.step === 'pick') {
        const wishes = app.S.wishes.filter((w) => w.status !== 'archived');
        const picked = (id) => f.sel.some((s) => s.wishId === id);
        return `<p class="muted">選 1 個主目標，有餘力再加 1 個次目標（本月還可以選 ${free} 個）。</p>
        <div class="rows">${wishes.map((w) => `<div class="goalrow"><button class="check" data-act="ms-wish" data-id="${w.id}" aria-pressed="${picked(w.id)}" aria-label="選擇">${picked(w.id) ? '✓' : ''}</button><span>${esc(w.text)}</span></div>`).join('') || '<p class="empty">願望池是空的，可以直接輸入新的目標。</p>'}</div>
        ${f.sel.filter((s) => !s.wishId).map((s, i) => `<div class="goalrow"><button class="check" data-act="ms-unnew" data-i="${i}" aria-pressed="true" aria-label="取消">✓</button><span>${esc(s.title)}（新輸入）</span></div>`).join('')}
        <form class="form" data-form="ms-new"><input name="t" placeholder="或輸入新的目標" aria-label="新的目標" autocomplete="off"><button type="submit" aria-label="加入">＋</button></form>
        ${activeGoals(addMonths(ym, -1)).length ? '<button class="subbtn" data-act="ms-step" data-v="continue">改成延續上個月的目標</button>' : ''}
        <button class="btn" data-act="ms-step" data-v="detail" ${f.sel.length ? '' : 'disabled'} style="margin-top:14px">下一步（已選 ${f.sel.length}）</button>`;
      }
      if (f.step === 'detail') {
        return `<p class="muted">每個目標寫一個看得到的小成果。其他欄位選填，只會用在你要複製給 AI 的指令裡。</p>
        ${f.sel.map((s, i) => `<div class="sheet inner"><span class="tag">${i === 0 ? '主目標' : '次目標'}</span>
          ${field('目標', input(`sel.${i}.title`, s.title))}
          ${field('可衡量的小成果（必填）', input(`sel.${i}.outcome`, s.outcome, 'placeholder="例如：本月實際閱讀至少 15 天"'))}
          ${field('試行天數', numInput(`sel.${i}.trialDays`, s.trialDays || 7, 'max="60"'))}
          <details><summary>更多（選填）</summary>
          ${field('動機', input(`sel.${i}.why`, s.why))}
          ${field('時間預算', input(`sel.${i}.budget`, s.budget, 'placeholder="例如：每天 10 分鐘內"'))}
          ${field('可以接在哪個現有習慣後面', input(`sel.${i}.anchors`, s.anchors, 'placeholder="例如：擦乳液、通勤"'))}
          ${field('可能的阻礙', input(`sel.${i}.obstacles`, s.obstacles, 'placeholder="例如：拍攝日很晚回家"'))}</details></div>`).join('')}
        <div class="row-btns two"><button class="btn secondary" data-act="ms-step" data-v="pick">上一步</button><button class="btn" data-act="ms-step" data-v="method">下一步</button></div>`;
      }
      // method
      return `<p class="muted">接下來產生小習慣草稿。草稿要你確認後才會出現在「今天」。</p>
        <div class="method"><strong>A. 用外部 AI（ChatGPT／Claude）</strong><p class="tiny">複製指令 → 貼到 AI → 把 AI 回的 JSON 貼回來。App 不會自動連線或讀取你的聊天紀錄。</p>
          <div class="row-btns two"><button class="btn secondary" data-act="ms-copy">複製規劃指令</button><button class="btn secondary" data-act="ms-import">貼上 JSON</button></div></div>
        <div class="method"><strong>B. 自己手動建立</strong><p class="tiny">每個目標先放一個空白小習慣，在審核頁填寫。</p><button class="btn" data-act="ms-manual">手動建立草稿</button></div>
        <button class="subbtn" data-act="ms-step" data-v="detail">回上一步</button>`;
    },
    actions: {
      'ms-step'(el) {
        const f = F();
        if (el.dataset.v === 'method' && f.sel.some((s) => !s.title.trim() || !s.outcome.trim())) { toast('每個目標都要有名稱和小成果'); return; }
        f.step = el.dataset.v; rerender();
      },
      'ms-wish'(el) {
        const f = F(); const i = f.sel.findIndex((s) => s.wishId === el.dataset.id);
        if (i >= 0) f.sel.splice(i, 1);
        else {
          const free = MAX_GOALS - activeGoals(monthNow()).length;
          if (f.sel.length >= free) { toast(`最多 ${free} 個目標，第三個先留在願望池。`); return; }
          f.sel.push(wishToSel(app.S.wishes.find((w) => w.id === el.dataset.id)));
        }
        rerender();
      },
      'ms-unnew'(el) { const f = F(); const news = f.sel.filter((s) => !s.wishId); f.sel.splice(f.sel.indexOf(news[Number(el.dataset.i)]), 1); rerender(); },
      async 'ms-continue'(el) {
        const g = app.S.goals.find((x) => x.id === el.dataset.id);
        if (!(await askConfirm(`延續「${g.title}」到 ${labelMonthShort(monthNow())}？習慣照常進行。`, { ok: '延續' }))) return;
        commit((S) => {
          const ng = touch({ ...clone(g), id: uid('g_'), month: monthNow(), status: 'active', effectiveFrom: app.today, continuedFrom: g.id, createdAt: nowISO() });
          delete ng.demo;
          S.goals.push(ng);
          g.status = 'continued'; touch(g);
          for (const h of S.habits) if (h.goalId === g.id && h.status !== 'archived') { h.goalId = ng.id; touch(h); }
        });
        toast('已延續');
        if (MAX_GOALS - activeGoals(monthNow()).length <= 0) closeSheet();
      },
      async 'ms-copy'() {
        const ok = await copyText(promptFromSetup(F()));
        toast(ok ? '已複製規劃指令，貼到 AI 對話裡' : '無法自動複製，請改用「貼上 JSON」頁的指令文字');
      },
      'ms-import'() { openSheet('planImport', { setup: clone(F()) }); },
      'ms-manual'() {
        const f = F(); const ym = monthNow();
        const plan = { schemaVersion: 1, month: ym, rationale: '', goals: f.sel.map((s) => ({ title: s.title.trim(), why: s.why || '', outcome: s.outcome.trim(), wishId: s.wishId || null, habits: [blankHabit()] })) };
        const id = createDraft(plan, 'manual');
        openSheet('draftReview', { id });
      },
    },
    forms: {
      'ms-new'(form) {
        const v = form.t.value.trim(); if (!v) return;
        const f = F(); const free = MAX_GOALS - activeGoals(monthNow()).length;
        if (f.sel.length >= free) { toast(`最多 ${free} 個目標。`); return; }
        f.sel.push({ wishId: null, title: v, outcome: '', why: '', budget: '', anchors: '', obstacles: '', trialDays: 7 });
        rerender();
      },
    },
  },

  /* 匯入外部 AI JSON */
  planImport: {
    title: () => '匯入外部 AI 計畫',
    init(args) { args.form = { text: '' }; args.result = null; args.prompt = args.setup ? promptFromSetup(args.setup) : args.prompt || null; },
    body() {
      const a = A(); const r = a.result;
      return `<p class="muted">貼上 ChatGPT／Claude 回覆的 JSON，或選擇 .json 檔。App 只會讀取資料、檢查格式，存成草稿等你確認。</p>
      ${a.prompt ? `<details class="prompt"><summary>要給 AI 的規劃指令</summary><pre>${esc(a.prompt)}</pre><button class="btn secondary small" data-act="pi-copy">複製指令</button></details>` : ''}
      ${field('JSON', area('text', a.form.text, 'rows="8" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="{ &quot;schemaVersion&quot;: 1, ... }"'))}
      <div class="row-btns two"><label class="btn secondary filebtn">選擇檔案<input type="file" accept=".json,application/json,text/plain" data-file="pi-file" hidden></label><button class="btn" data-act="pi-check">檢查內容</button></div>
      ${r ? (r.parseError ? errorList([{ path: '', msg: r.parseError }]) : r.ok ? `${warnList(r.warnings)}${r.duplicate ? `<div class="warnings"><strong>可能重複匯入</strong><p>${esc(r.duplicate)}</p></div>` : ''}
        <div class="preview-box"><strong>預覽差異</strong><p class="tiny">確認後只會新增草稿；目前已確認的目標與習慣不會被修改。</p>
        ${r.plan.goals.map((g) => `<div class="pv-goal"><b>＋ 目標：${esc(g.title)}</b><span class="small">小成果：${esc(g.outcome)}</span>${g.habits.map((h) => `<span class="small">＋ 習慣：${esc(h.cue)} → ${esc(h.normal.description)}（疲累：${esc(h.minimum.description)}）· ${scheduleText(h.schedule)} · ${h.startDate} 起</span>`).join('')}</div>`).join('')}
        ${r.plan.rationale ? `<p class="tiny">AI 的理由：${esc(r.plan.rationale)}</p>` : ''}</div>
        <button class="btn" data-act="pi-save">存成草稿並審核</button>` : `${errorList(r.errors)}${warnList(r.warnings)}<p class="tiny">修改上面的 JSON 後再檢查一次，或請 AI 依錯誤重新產生。</p>`) : ''}`;
    },
    actions: {
      async 'pi-copy'() { toast((await copyText(A().prompt)) ? '已複製' : '無法自動複製，請長按選取文字'); },
      'pi-check'() { checkImport(); },
      'pi-save'() {
        const r = A().result; if (!r || !r.ok) return;
        const plan = clone(r.plan);
        const setup = A().setup;
        if (setup) plan.goals.forEach((g) => { const s = setup.sel.find((x) => x.title.trim() === g.title); if (s && s.wishId) g.wishId = s.wishId; });
        const id = createDraft(plan, 'import', A().raw);
        openSheet('draftReview', { id });
      },
    },
    files: { 'pi-file'(text) { F().text = text; checkImport(); } },
  },

  /* 草稿審核 */
  draftReview: {
    title: () => '審核計畫草稿',
    init(args) {
      const d = app.S.aiDrafts.find((x) => x.id === args.id);
      args.form = d ? clone(d.rawValidatedPlan) : null;
      args.feedback = []; args.note = ''; args.errors = null; args.warnings = null;
    },
    body() {
      const f = F(); const a = A();
      if (!f) return '<p>找不到這份草稿。</p>';
      const d = app.S.aiDrafts.find((x) => x.id === a.id);
      const anchors = anchorsList();
      return `<p class="muted">${d.source === 'import' ? '來自外部 AI 匯入' : '手動建立'}。所有欄位都可以修改；按「確認並開始」後，習慣才會依日期出現在「今天」。</p>
      ${f.rationale ? `<p class="notice">AI 的理由：${esc(f.rationale)}</p>` : ''}
      ${f.goals.map((g, gi) => `<div class="sheet inner"><div class="flex"><span class="tag">${gi === 0 ? '主目標' : '次目標'}</span>${f.goals.length > 1 ? `<button class="subbtn" data-act="dr-del-goal" data-gi="${gi}">移除此目標</button>` : ''}</div>
        ${field('目標', input(`goals.${gi}.title`, g.title))}
        ${field('可衡量的小成果', input(`goals.${gi}.outcome`, g.outcome))}
        ${field('動機（選填）', input(`goals.${gi}.why`, g.why))}
        ${g.habits.map((h, hi) => `<div class="habit-edit"><div class="flex"><strong class="small-title">小習慣 ${hi + 1}</strong>${g.habits.length > 1 ? `<button class="subbtn" data-act="dr-del-habit" data-gi="${gi}" data-hi="${hi}">移除</button>` : ''}</div>
          ${habitFields(`goals.${gi}.habits.${hi}`, h, { anchors })}
          <div class="grid2">${field('起始日期', `<input type="date" data-bind="goals.${gi}.habits.${hi}.startDate" value="${h.startDate || ''}">`)}${field('試行天數', numInput(`goals.${gi}.habits.${hi}.trialDays`, h.trialDays || 7, 'max="60"'))}</div></div>`).join('')}
        <button class="subbtn" data-act="dr-add-habit" data-gi="${gi}">＋ 再加一個習慣</button></div>`).join('')}
      ${errorList(a.errors)}${warnList(a.warnings)}
      <button class="btn" data-act="dr-accept">確認並開始</button>
      <div class="row-btns two" style="margin-top:8px"><button class="btn secondary" data-act="dr-save">儲存草稿</button><button class="btn secondary" data-act="dr-reject">放棄草稿</button></div>
      <div class="feedback"><span class="small-title">想請 AI 調整？</span>
        <div class="chips tight">${['太難', '太多', '時機不合', '頻率不合'].map((x) => `<button class="chip ${a.feedback.includes(x) ? 'active' : ''}" data-act="dr-fb" data-v="${x}" aria-pressed="${a.feedback.includes(x)}">${x}</button>`).join('')}</div>
        <input data-bind-args="note" value="${esc(a.note)}" placeholder="補充（選填）" aria-label="補充說明">
        <div class="row-btns two"><button class="btn secondary small" data-act="dr-copy" ${a.feedback.length || a.note ? '' : 'disabled'}>複製調整指令</button><button class="btn secondary small" data-act="dr-import">匯入新 JSON</button></div>
        <p class="tiny">新的 JSON 會成為另一份草稿，這份不會被覆蓋。</p></div>`;
    },
    actions: {
      'dr-add-habit'(el) { F().goals[Number(el.dataset.gi)].habits.push(blankHabit()); rerender(); },
      'dr-del-habit'(el) { F().goals[Number(el.dataset.gi)].habits.splice(Number(el.dataset.hi), 1); rerender(); },
      'dr-del-goal'(el) { F().goals.splice(Number(el.dataset.gi), 1); rerender(); },
      'dr-fb'(el) { const fb = A().feedback; const i = fb.indexOf(el.dataset.v); i >= 0 ? fb.splice(i, 1) : fb.push(el.dataset.v); rerender(); },
      'dr-save'() {
        commit((S) => { const d = S.aiDrafts.find((x) => x.id === A().id); d.rawValidatedPlan = clone(F()); touch(d); });
        toast('草稿已儲存，還沒生效');
      },
      async 'dr-reject'() {
        if (!(await askConfirm('放棄這份草稿？已確認的計畫不受影響。', { ok: '放棄草稿' }))) return;
        commit((S) => { const d = S.aiDrafts.find((x) => x.id === A().id); d.status = 'rejected'; touch(d); });
        closeSheet(); toast('已放棄草稿');
      },
      async 'dr-copy'() {
        const f = F(); const a = A();
        const text = buildPlanPrompt({ ...promptBase(), goals: f.goals.map((g) => ({ title: g.title, outcome: g.outcome, why: g.why, trialDays: g.habits[0] && g.habits[0].trialDays })), feedback: a.feedback, feedbackNote: a.note, previous: { schemaVersion: 1, month: f.month, goals: f.goals.map(stripWish) } });
        toast((await copyText(text)) ? '已複製調整指令' : '無法自動複製');
      },
      'dr-import'() {
        const f = F();
        openSheet('planImport', { prompt: buildPlanPrompt({ ...promptBase(), goals: f.goals.map((g) => ({ title: g.title, outcome: g.outcome, why: g.why })), feedback: A().feedback, feedbackNote: A().note, previous: { schemaVersion: 1, month: f.month, goals: f.goals.map(stripWish) } }) });
      },
      async 'dr-accept'() {
        const f = F(); const a = A(); const ym = monthNow();
        f.goals.forEach((g) => g.habits.forEach((h) => { for (const k of ['normal', 'minimum']) if (h[k] && typeof h[k].minutes === 'string') h[k].minutes = Number(h[k].minutes); if (typeof h.trialDays === 'string') h.trialDays = Number(h.trialDays); if (h.schedule && typeof h.schedule.timesPerWeek === 'string') h.schedule.timesPerWeek = Number(h.schedule.timesPerWeek); }));
        const v = validatePlan({ ...f, schemaVersion: 1, month: ym }, { month: ym, activeGoalCount: activeGoals(ym).length, newHabitCount: newHabitCount(ym), today: app.today });
        a.errors = v.errors; a.warnings = v.warnings.filter((w) => !w.path.endsWith('.month'));
        if (!v.ok) { rerender(); toast('還有欄位需要修正'); return; }
        const past = v.plan.goals.some((g) => g.habits.some((h) => h.startDate < app.today));
        if (past && !(await askConfirm('有習慣的起始日期在過去，要改成從今天開始嗎？（過去的日子不會被算成未完成）', { ok: '改成今天', cancel: '保持原日期' }))) { /* keep */ }
        else if (past) v.plan.goals.forEach((g) => g.habits.forEach((h) => { if (h.startDate < app.today) h.startDate = app.today; }));
        v.plan.goals.forEach((g, i) => { g.wishId = f.goals[i].wishId || null; });
        acceptDraft(a.id, v.plan);
        app.UI.wishSel && app.UI.wishSel.clear();
        closeSheet(); toast('計畫已生效，會依日期出現在「今天」');
      },
    },
  },

  /* 習慣新增／編輯（習慣堆疊） */
  habitEdit: {
    title: () => (A().id ? '編輯習慣' : '新增習慣'),
    init(args) {
      const h = args.id ? app.S.habits.find((x) => x.id === args.id) : null;
      args.form = h ? { id: h.id, goalId: h.goalId, title: h.title, cue: h.cue, normal: { ...h.normal }, minimum: { ...h.minimum }, schedule: clone(h.schedule) }
        : { title: '', cue: '', normal: { description: '', minutes: null }, minimum: { description: '', minutes: null }, schedule: { type: 'daily' }, goalId: args.goalId || null, status: args.status || 'active' };
      if (h && h.minimum.description === h.normal.description && h.minimum.minutes === h.normal.minutes) args.form.minimum = { description: '', minutes: null };
      args.eff = 'today'; args.effDate = app.today; args.more = !!h;
    },
    body() {
      const f = F(); const a = A();
      const h = a.id ? app.S.habits.find((x) => x.id === a.id) : null;
      const est = f.normal.minutes;
      const more = `
        ${scheduleEditor('schedule', f.schedule || { type: 'daily' })}
        <div class="field"><span>預估時間（選填）</span><div class="chips tight">${[2, 5, 10, 15, 30].map((m) => `<button type="button" class="chip ${est === m ? 'active' : ''}" data-act="he-min" data-v="${m}">${m} 分</button>`).join('')}<button type="button" class="chip ${est == null ? 'active' : ''}" data-act="he-min" data-v="">不填</button></div>
          <div class="inline">或 <input class="w6" data-bind="normal.minutes" data-type="num" type="number" min="1" inputmode="numeric" value="${est ?? ''}" aria-label="自訂分鐘"> 分</div></div>
        ${field('習慣堆疊：接在什麼之後（選填）', input('cue', f.cue, 'placeholder="例如：擦完乳液後"'), anchorsList(a.id).length ? `<span class="chips tight">${anchorsList(a.id).map((x) => `<button type="button" class="chip" data-act="cue-pick" data-path="cue" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</span>` : '')}
        ${f.cue ? `<p class="ifthen preview"><span>${esc(f.cue)}</span><span class="arrow" aria-hidden="true">${ARROW}</span><span>${esc(f.normal.description || f.title || '做這件事')}</span></p>` : ''}
        ${field('具體做法（選填）', input('normal.description', f.normal.description, `placeholder="${esc(f.title || '例如：閱讀 10 分鐘')}"`))}
        <div class="grid2">${field('最低執行版本（累的時候）', input('minimum.description', f.minimum.description, 'placeholder="例如：只讀 2 頁"'))}${field('分鐘', numInput('minimum.minutes', f.minimum.minutes))}</div>
        <small class="tiny">沒填最低版本的話，蓋章選單不會出現「最低版本」。</small>
        ${h ? `<div class="field"><span>從哪天開始套用</span><div class="seg wide"><button class="${a.eff === 'today' ? 'active' : ''}" data-act="he-eff" data-v="today">今天</button><button class="${a.eff === 'tomorrow' ? 'active' : ''}" data-act="he-eff" data-v="tomorrow">明天</button><button class="${a.eff === 'custom' ? 'active' : ''}" data-act="he-eff" data-v="custom">自訂</button></div>
          ${a.eff === 'custom' ? `<input type="date" data-bind-args="effDate" min="${h.startDate}" value="${a.effDate}">` : ''}<small>之前的紀錄維持原本的版本，不會被改寫。</small></div>`
          : field('開始日期', `<input type="date" data-bind-args="effDate" value="${a.effDate}">`)}`;
      const trial = h && h.trialDays && h.startDate && h.startDate <= app.today ? Math.floor((Date.parse(app.today) - Date.parse(h.startDate)) / 86400000) : null;
      return `${h ? '' : `<div class="field"><span>從範本帶入（可以再改）</span><div class="chips tight">${HABIT_TPL.map((t, i) => `<button type="button" class="chip ${a.tpl === i ? 'active' : ''}" data-act="he-tpl" data-v="${i}">${t.title}</button>`).join('')}</div></div>`}${h && trial != null && trial < h.trialDays ? `<p class="muted">試行第 ${trial + 1}／${h.trialDays} 天 · ${h.startDate.slice(5).replace('-', '/')} 開始</p>` : h && h.startDate ? `<p class="muted">${h.startDate.slice(5).replace('-', '/')} 開始</p>` : ''}
      ${field('習慣名稱', input('title', f.title, 'placeholder="例如：睡前閱讀" autocomplete="off" enterkeyhint="done"'))}
      ${h ? more : `<button type="button" class="disclosure" data-act="he-more" aria-expanded="${a.more}">${a.more ? '收起設定' : '更多設定：頻率、時間、習慣堆疊、最低版本'}</button>${a.more ? more : `<p class="tiny">預設：每天、從今天開始。</p>`}`}
      <button class="btn" data-act="he-save">${h ? '儲存' : '新增習慣'}</button>
      ${h && h.status === 'archived' ? `<div class="row-btns" style="margin-top:8px"><button class="btn secondary" data-act="he-status" data-v="active">重新開始（從今天起出現）</button></div>` : ''}
      ${h && h.status !== 'archived' ? `<div class="row-btns two" style="margin-top:8px">${h.status === 'paused' ? '<button class="btn secondary" data-act="he-status" data-v="active">恢復，回到今天</button>' : '<button class="btn secondary" data-act="he-status" data-v="paused">先暫停</button>'}${h.status === 'maintenance' ? '<button class="btn secondary" data-act="he-status" data-v="active">改回培養中</button>' : '<button class="btn secondary" data-act="he-status" data-v="maintenance">已經自然了，畢業</button>'}</div>
      <div class="row-btns" style="margin-top:8px"><button class="btn secondary" data-act="he-status" data-v="archived">封存（停止，紀錄保留）</button></div>` : ''}`;
    },
    actions: {
      'he-tpl'(el) {
        const a = A(); const { skipWeeks, ...t } = clone(HABIT_TPL[Number(el.dataset.v)]);
        Object.assign(a.form, t); a.tpl = Number(el.dataset.v); a.more = true;
        // 從下一個排定的星期開始；第二個習慣再晚一週，不要同一週開始兩件事
        let d = addDays(app.today, 1); while (weekdayISO(d) !== t.schedule.days[0]) d = addDays(d, 1);
        a.effDate = addDays(d, 7 * skipWeeks); rerender();
      },
      'he-more'() { A().more = !A().more; rerender(); },
      'he-min'(el) { F().normal.minutes = el.dataset.v === '' ? null : Number(el.dataset.v); rerender(); },
      'he-eff'(el) { const a = A(); a.eff = el.dataset.v; if (a.eff === 'today') a.effDate = app.today; if (a.eff === 'tomorrow') a.effDate = addDays(app.today, 1); rerender(); },
      'he-save'() {
        const f = F(); const a = A();
        const errs = habitErrors(f);
        if (errs.length) { toast(errs[0]); return; }
        if (!isKey(a.effDate)) { toast('日期格式不正確'); return; }
        saveHabit(f, a.effDate);
        closeSheet(); toast(a.id ? `已更新，${a.effDate === app.today ? '今天' : labelMD(a.effDate)}起生效` : `已新增，${scheduleText(cleanSched(f.schedule))}會自動出現在「今天」`);
      },
      async 'he-status'(el) {
        const v = el.dataset.v; const id = A().id;
        if (v === 'archived' && !(await askConfirm('封存後不再出現在今天，過去紀錄會保留。', { ok: '封存' }))) return;
        setHabitStatus(id, v); closeSheet();
        toast({ paused: '已暫停，今天起不會出現', active: '已恢復，會照頻率出現在今天', maintenance: '已畢業，轉為維持', archived: '已封存，過去紀錄都還在' }[v] || '已更新');
      },
    },
  },

  /* 目標編輯 */
  goalEdit: {
    title: () => '編輯目標',
    init(args) { const g = app.S.goals.find((x) => x.id === args.id); args.form = { title: g.title, outcome: g.outcome, why: g.why || '' }; },
    body() {
      const f = F();
      return `${field('目標', input('title', f.title))}${field('可衡量的小成果', input('outcome', f.outcome))}${field('動機', input('why', f.why))}
      <p class="tiny">修改從今天生效，過去紀錄不變。</p>
      <button class="btn" data-act="ge-save">儲存</button>`;
    },
    actions: {
      'ge-save'() {
        const f = F();
        if (!f.title.trim() || !f.outcome.trim()) { toast('目標和小成果不能空白'); return; }
        commit((S) => {
          const g = S.goals.find((x) => x.id === A().id);
          g.versions = [...(g.versions || []), { effectiveFrom: g.effectiveFrom, title: g.title, outcome: g.outcome, why: g.why, replacedAt: app.today }];
          Object.assign(g, { title: f.title.trim(), outcome: f.outcome.trim(), why: f.why.trim(), effectiveFrom: app.today });
          touch(g);
        });
        closeSheet(); toast('已更新');
      },
    },
  },

  /* 目標結束／延續 */
  goalClose: {
    title: () => '結束或延續目標',
    body() {
      const g = app.S.goals.find((x) => x.id === A().id);
      const hs = habitsOfGoal(g.id);
      return `<p><strong>${esc(g.title)}</strong></p><p class="muted">相關習慣：${hs.map((h) => esc(h.title)).join('、') || '無'}。所有紀錄都會保留。</p>
      <div class="state-list">
        <button class="state-opt" data-act="gc" data-v="maintain"><span><strong>完成，習慣轉為維持</strong><small>覺得已經變自然了，繼續保持但不再當新目標</small></span></button>
        <button class="state-opt" data-act="gc" data-v="complete"><span><strong>完成，並停止這些習慣</strong><small>成果已達成，習慣也一起封存</small></span></button>
        <button class="state-opt" data-act="gc" data-v="archive"><span><strong>封存目標</strong><small>這個月先不追了，習慣一起封存</small></span></button>
      </div>
      <p class="tiny">想延續到下個月：什麼都不用做，下個月的月初設定會出現「延續上個月的目標」。</p>`;
    },
    actions: {
      async gc(el) {
        const v = el.dataset.v; const id = A().id;
        if (v !== 'maintain' && !(await askConfirm('相關習慣會從明天起不再出現，紀錄會保留。', { ok: '確定' }))) return;
        commit((S) => {
          const g = S.goals.find((x) => x.id === id);
          g.status = v === 'archive' ? 'archived' : 'completed'; touch(g);
          for (const h of S.habits) {
            if (h.goalId !== id || h.status === 'archived') continue;
            if (v === 'maintain') { h.status = 'maintenance'; h.goalId = null; h.formerGoalId = id; } else { h.status = 'archived'; h.endDate = archiveEnd(h); }
            touch(h);
          }
        });
        closeSheet(); toast('已更新目標');
      },
    },
  },

  /* 願望 */
  wishEdit: {
    title: () => '願望',
    init(args) { const w = app.S.wishes.find((x) => x.id === args.id); args.form = { text: w.text }; },
    body() {
      const w = app.S.wishes.find((x) => x.id === A().id);
      return `${field('想慢慢改善的自己', area('text', F().text, 'rows="2"'))}
      <button class="btn" data-act="we-save">儲存</button>
      <div class="row-btns two" style="margin-top:8px">${w.status === 'archived' ? '<button class="btn secondary" data-act="we-arch" data-v="active">還原到願望池</button>' : `<button class="btn secondary" data-act="we-goal">轉成本月目標</button><button class="btn secondary" data-act="we-arch" data-v="archived">封存</button>`}</div>`;
    },
    actions: {
      'we-save'() { const v = F().text.trim(); if (!v) return; commit((S) => { const w = S.wishes.find((x) => x.id === A().id); w.text = v; touch(w); }); closeSheet(); },
      'we-arch'(el) { commit((S) => { const w = S.wishes.find((x) => x.id === A().id); w.status = el.dataset.v; touch(w); }); app.UI.wishSel.delete(A().id); closeSheet(); },
      'we-goal'() { openSheet('monthSetup', { wishId: A().id }); },
    },
  },

  /* 首次使用：只問稱呼（選填），接著是可以跳過的短教學 */
  onboarding: {
    title: () => '歡迎來到慢慢來',
    dismissable: false,
    init(args) { args.form = { nickname: app.S.settings.nickname }; },
    body() {
      const f = F();
      return `${field('怎麼稱呼你？（選填）', input('nickname', f.nickname, 'maxlength="20" autocomplete="nickname"'))}
      <p class="tiny">資料只存在這台裝置，不用登入。</p>
      <button class="btn" data-act="ob-start">開始使用</button>
      <button class="btn secondary" style="margin-top:8px" data-act="ob-demo">先看看示範資料</button>`;
    },
    actions: {
      'ob-start'() { finishOnboarding(false); },
      'ob-demo'() { finishOnboarding(true); },
    },
  },

  /* 使用教學：一步一張，可以跳過、可以往回；設定裡可以再看 */
  tour: {
    title: () => '怎麼用',
    init(args) { args.i = 0; },
    body() {
      const i = A().i; const [h, scene] = TOUR[i]; const end = i === TOUR.length - 1;
      return `<div class="tour"><span class="tour-n">${i + 1}／${TOUR.length}</span><h3>${h}</h3><div class="ts">${scene()}</div></div>
      <div class="row-btns two">${i ? '<button class="btn secondary" data-act="tour-back">上一張</button>' : '<button class="btn secondary" data-act="tour-skip">跳過</button>'}<button class="btn" data-act="tour-next">${end ? '開始使用' : '下一張'}</button></div>`;
    },
    actions: {
      'tour-next'() { const a = A(); if (a.i >= TOUR.length - 1) { closeSheet(); return; } a.i++; rerender(); },
      'tour-back'() { const a = A(); if (a.i > 0) a.i--; rerender(); },
      'tour-skip'() { closeSheet(); },
    },
  },
  /* 蓋章狀態選單：完整完成／最低版本（有設定才出現）／休息／復原 */
  stampMenu: {
    title: () => '這個章',
    body() {
      const h = app.S.habits.find((x) => x.id === A().habitId);
      if (!h) return '<p>找不到這個習慣。</p>';
      const v = habitVersionAt(h, app.today);
      const log = getLog(h.id, app.today);
      const cur = log ? log.state : null;
      const b = (st, label, sub) => `<button class="state-opt ${cur === st ? 'active' : ''}" data-act="sm-set" data-st="${st}" aria-pressed="${cur === st}"><span class="stk-wrap">${stampMark(st, 28)}</span><span><strong>${label}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
      return `<p class="muted">${esc(v.title || h.title)}</p>
      <div class="state-list">
        ${b('full', '完整完成', v.normal && v.normal.description !== (v.title || h.title) ? v.normal.description : '')}
        ${hasMinimum(v) ? b('minimum', '最低版本', v.minimum.description) : ''}
        ${b('rest', '休息', '')}
      </div>
      ${log ? '<button class="btn secondary" style="margin-top:10px" data-act="sm-clear">復原（改回沒蓋章）</button>' : ''}
      <button class="subbtn" data-act="habit-state" data-id="${h.id}">其他狀態與補記</button>`;
    },
    actions: {
      'sm-set'(el) {
        const id = A().habitId; const st = el.dataset.st;
        closeSheet();
        if (app.stampFx) app.stampFx(id);
        setHabitLog(id, app.today, st, st === 'rest' ? 'unplanned' : null);
      },
      'sm-clear'() { const id = A().habitId; closeSheet(); setHabitLog(id, app.today, null); },
      'habit-state'() { openSheet('habitState', { habitId: A().habitId, date: app.today }); },
    },
  },

  /* 每週回顧：三題都可以空白；第三題一次只改一個習慣 */
  weekReview: {
    title: () => '每週回顧',
    init(args) {
      args.week = reviewWeek();
      args.form = { good: '', stuck: '', habitId: null, choice: null, ...(reviewOf(args.week) || {}) };
    },
    body() {
      const f = F(); const wk = A().week;
      const live = app.S.habits.filter((h) => ['active', 'maintenance'].includes(h.status) && h.startDate <= app.today || h.id === f.habitId);
      const from = addDays(app.today, -27);
      return `<p class="muted">${labelMD(wk)}～${labelMD(addDays(wk, 6))}</p>
      <label class="rv-q"><span>哪件事做完後感覺比較好？</span><textarea data-bind="good" rows="2">${esc(f.good)}</textarea></label>
      <label class="rv-q"><span>哪件事一直不想開始？卡在哪一步？</span><textarea data-bind="stuck" rows="2">${esc(f.stuck)}</textarea></label>
      <div class="rv-q"><span>下週只改一個習慣，要改哪個？</span>
        ${live.length ? `<div class="chips tight">${live.map((h) => `<button type="button" class="chip ${f.habitId === h.id ? 'active' : ''}" data-act="rv-habit" data-v="${h.id}" aria-pressed="${f.habitId === h.id}">${esc(h.title)}</button>`).join('')}</div>` : '<p class="tiny">還沒有開始的習慣，這題可以跳過。</p>'}
        ${f.habitId ? `<p class="rv-n">最近四週做了 <b>${countDone(app.S.habitLogs, f.habitId, from, app.today)}</b> 次</p>
        <div class="seg wide">${Object.entries(CHOICE).map(([k, v]) => `<button type="button" class="${f.choice === k ? 'active' : ''}" data-act="rv-choice" data-v="${k}" aria-pressed="${f.choice === k}">${v}</button>`).join('')}</div>
        <p class="tiny">每週一次的習慣可以這樣看：3 次以上保留，1～2 次縮小或換時間，0 次刪掉。剛開始不到四週，先不用急著決定。</p>` : ''}</div>
      <button class="btn" data-act="rv-save">存起來</button>`;
    },
    actions: {
      'rv-habit'(el) { const f = F(); const same = f.habitId === el.dataset.v; f.habitId = same ? null : el.dataset.v; f.choice = null; rerender(); },
      'rv-choice'(el) { F().choice = el.dataset.v; rerender(); },
      async 'rv-save'() {
        const f = F(); const wk = A().week;
        if (f.habitId && !f.choice) { toast('選一下：保留、縮小，還是刪掉'); return; }
        const h = app.S.habits.find((x) => x.id === f.habitId);
        const before = reviewOf(wk); const changed = !before || before.habitId !== f.habitId || before.choice !== f.choice;
        commit((S) => {
          const p = dayPlanOf(wk, true);
          p.review = { good: f.good.trim(), stuck: f.stuck.trim(), habitId: h ? h.id : null, habitTitle: h ? h.title : '', choice: h ? f.choice : null };
          touch(p);
        });
        if (h && changed && f.choice === 'shrink') { openSheet('habitEdit', { id: h.id }); toast('已存。把做法改小一點，或換個時間'); return; }
        closeSheet();
        if (h && changed && f.choice === 'drop' && h.status !== 'archived' && await askConfirm(`封存「${h.title}」？之後不再出現，過去紀錄會保留。`, { ok: '封存' })) setHabitStatus(h.id, 'archived');
        toast('回顧存好了');
      },
    },
  },

  /* 目標的「更多」：編輯、結束／延續 */
  goalMore: {
    title: () => '目標',
    body() {
      const g = app.S.goals.find((x) => x.id === A().id);
      if (!g) return '<p>找不到這個目標。</p>';
      return `<p class="muted">${esc(g.title)}</p>
      <div class="state-list">
        <button class="state-opt" data-act="gm-edit"><span><strong>編輯目標</strong><small>名稱、小成果、動機</small></span></button>
        <button class="state-opt" data-act="gm-habit"><span><strong>加一個小習慣</strong><small>接在這個目標底下</small></span></button>
        <button class="state-opt" data-act="gm-close"><span><strong>結束或延續</strong><small>紀錄都會保留</small></span></button>
      </div>`;
    },
    actions: {
      'gm-edit'() { openSheet('goalEdit', { id: A().id }); },
      'gm-habit'() { openSheet('habitEdit', { goalId: A().id, status: 'active' }); },
      'gm-close'() { openSheet('goalClose', { id: A().id }); },
    },
  },
  /* 設定 */
  settings: {
    title: () => '設定',
    init(args) {
      args.form = clone(app.S.settings); args.form.bufferPct = Math.round(args.form.bufferRatio * 100); args.persist = null;
      try {
        if (navigator.storage && navigator.storage.persisted) {
          navigator.storage.persisted().then((v) => { args.persist = v; if (app.UI.sheet && app.UI.sheet.args === args) rerender(); });
        }
      } catch { /* ignore */ }
    },
    body() {
      const f = F(); const S = app.S;
      const last = S.meta.lastBackupAt ? S.meta.lastBackupAt.slice(0, 10) : '尚未備份';
      return `<section><h3>基本</h3>
        ${field('稱呼', input('nickname', f.nickname, 'maxlength="20"'))}
        ${field('純興趣（選填）', input('joyLabel', f.joyLabel, 'maxlength="10" placeholder="例如：跳舞"'), '填了，今天頁會多一個「今天有跳舞」按鈕。只記有做，沒有目標，也不進統計。')}
        ${field('一天從幾點開始', `<select data-bind="dayStartHour" data-type="num">${[0, 1, 2, 3, 4, 5, 6].map((h) => `<option value="${h}" ${Number(f.dayStartHour ?? 4) === h ? 'selected' : ''}>凌晨 ${String(h).padStart(2, '0')}:00${h === 0 ? '（午夜）' : ''}</option>`).join('')}</select>`, '這個時間之前做的事，算前一天。例如 04:00 時，凌晨 1:30 讀完書仍算昨天。改了只影響之後，不會重新分配過去的紀錄。')}
        ${field('時區', `<select data-bind="timezone">${TZS.map((z) => `<option ${z === f.timezone ? 'selected' : ''}>${z}</option>`).join('')}</select>`)}
        <button class="btn" data-act="set-save">儲存設定</button></section>
      <section><h3>分類</h3><div class="chips tight">${f.categories.map((c, i) => `<span class="chip static">${esc(c)}${c === '未分類' ? '' : ` <button class="x" data-act="cat-del" data-i="${i}" aria-label="刪除分類 ${esc(c)}">×</button>`}</span>`).join('')}</div>
        <form class="form" data-form="cat-add"><input name="c" placeholder="新增分類" aria-label="新增分類" maxlength="12" autocomplete="off"><button type="submit" aria-label="新增">＋</button></form><p class="tiny">刪除分類不會影響已有的待辦。</p></section>
      <section><h3>黑貓與動畫</h3>
        <label class="toggle"><input type="checkbox" data-bind="catEnabled" ${f.catEnabled ? 'checked' : ''}><span>顯示黑貓</span></label>
        <label class="toggle"><input type="checkbox" data-bind="reduceMotion" ${f.reduceMotion ? 'checked' : ''}><span>減少動態（關閉點擊動畫）</span></label>
        <p class="tiny">改完按上方「儲存設定」。</p></section>
      <section><h3>使用說明</h3><button class="btn secondary" data-act="open-tour">再看一次使用教學</button></section>
      <section><h3>備份與資料</h3>
        <p class="muted">資料只存在這台裝置的瀏覽器裡。換手機、刪除 App 或清除網站資料前，請先匯出備份。上次備份：${last}</p>
        <div class="row-btns two"><button class="btn secondary" data-act="backup-now">匯出備份</button><label class="btn secondary filebtn">匯入備份<input type="file" accept=".json,application/json" data-file="backup-file" hidden></label></div>
        <p class="tiny">儲存方式：${backend === 'indexeddb' ? 'IndexedDB' : 'localStorage（備用）'}${A().persist != null ? (A().persist ? ' · 已要求長期保存' : ' · 瀏覽器可能在空間不足時清除') : ''}</p>
        ${S.meta.hasDemo ? '<button class="btn secondary" data-act="demo-clear">清除示範資料</button>' : '<button class="btn secondary" data-act="demo-load">體驗示範資料</button>'}
        <button class="btn danger-outline" style="margin-top:8px" data-act="wipe">刪除全部資料</button></section>
      <section><h3>加入 iPhone 主畫面</h3>
        <ol class="howto"><li>用 <b>Safari</b> 打開這個網址（其他瀏覽器無法加入主畫面）。</li><li>點下方工具列的「分享」按鈕（方框加向上箭頭）。</li><li>往下滑，選「加入主畫面」，再按「新增」。</li><li>之後從主畫面的黑貓圖示打開，就能離線使用。</li></ol>
        <p class="tiny">主畫面版本和 Safari 分頁的資料是分開存的，請固定從主畫面圖示開啟。</p></section>
      <section><h3>App 版本</h3>
        <div class="pd-row"><span>目前版本</span><b>v${APP_VERSION}</b></div>
        <div class="pd-row"><span>資料格式</span><span>v${S.schemaVersion}</span></div>
        <button class="btn secondary" style="margin-top:12px" data-act="check-update">${A().upd === 'checking' ? '檢查中…' : A().upd === 'ready' ? '有新版本，點這裡更新' : A().upd === 'latest' ? '已經是最新版本' : '檢查更新'}</button>
</section>
      <section><h3>關於</h3>
        <p class="tiny">慢慢來<br>AI：未串接。只支援手動複製指令與匯入 JSON。<br>沒有帳號、廣告、追蹤或外部分析；不會傳送任何資料。<br>通知與背景提醒：未提供（iOS 網頁 App 無法保證定時通知）。</p></section>`;
    },
    actions: {
      'open-tour'() { openSheet('tour'); },
      async 'check-update'() {
        const a = A();
        if (a.upd === 'ready') { app.applyUpdate(); return; }
        a.upd = 'checking'; rerender();
        const r = await app.checkUpdate();
        if (app.UI.sheet && app.UI.sheet.args === a) { a.upd = r; rerender(); }
        if (r === 'offline') toast('目前離線，連上網路再試一次');
      },
      'set-save'() {
        const f = F();
        const dh = Number(f.dayStartHour); const dayStartHour = dh >= 0 && dh <= 6 ? dh : 4;
        commit((S) => { Object.assign(S.settings, { nickname: (f.nickname || '').trim(), joyLabel: (f.joyLabel || '').trim(), dayStartHour, timezone: f.timezone, catEnabled: !!f.catEnabled, reduceMotion: !!f.reduceMotion, categories: f.categories }); });
        app.applyPrefs(); app.onDayCheck(true);
        toast('設定已儲存');
      },
      'cat-del'(el) { const f = F(); f.categories.splice(Number(el.dataset.i), 1); commit((S) => { S.settings.categories = [...f.categories]; }); },
      'demo-load'() { commit((S) => buildDemo(S)); toast('已載入示範資料（都標記為示範）'); },
      async 'demo-clear'() { if (await askConfirm('清除所有示範資料？你自己新增的資料不受影響。', { ok: '清除' })) { commit((S) => clearDemo(S)); toast('示範資料已清除'); } },
      async wipe() {
        if (!(await askConfirm('刪除這台裝置上的全部資料？無法復原，建議先匯出備份。', { ok: '刪除全部', danger: true, typeToConfirm: '刪除' }))) return;
        const fresh = emptyState(); fresh.meta.firstRunDone = true;
        await replaceState(fresh); app.S = fresh; app.applyPrefs(); closeSheet(); app.render(); toast('已刪除全部資料');
      },
    },
    forms: {
      'cat-add'(form) {
        const v = form.c.value.trim(); if (!v) return;
        const f = F(); if (f.categories.includes(v)) { toast('已經有這個分類'); return; }
        f.categories.push(v); commit((S) => { S.settings.categories = [...f.categories]; });
      },
    },
    files: { 'backup-file'(text) { openSheet('backupImport', { text }); } },
  },

  /* 匯入備份 */
  backupImport: {
    title: () => '匯入備份',
    init(args) {
      const p = parseJSONText(args.text);
      args.parseError = p.ok ? null : p.error;
      args.check = p.ok ? validateBackup(p.value, SCHEMA_VERSION) : null;
      args.data = p.ok ? p.value : null;
    },
    body() {
      const a = A();
      if (a.parseError) return errorList([{ path: '', msg: a.parseError }]) + '<p class="tiny">目前的資料沒有任何改動。</p>';
      if (!a.check.ok) return errorList(a.check.errors.map((m) => ({ path: '', msg: m }))) + '<p class="tiny">這個檔案無法匯入，目前的資料沒有任何改動。</p>';
      const c = a.check.counts;
      return `<p class="muted">備份時間：${esc((a.data.exportedAt || '').slice(0, 16).replace('T', ' '))}</p>
      <ul class="counts">${COLLECTIONS.map((k) => `<li>${COLLECTION_LABEL[k]} <b>${c[k]}</b> <span class="tiny">（目前 ${app.S[k].length}）</span></li>`).join('')}</ul>
      <p class="tiny">建議先匯出目前的資料，以防萬一。</p>
      <button class="btn secondary" data-act="backup-now">先匯出目前資料</button>
      <div class="state-list" style="margin-top:12px">
        <button class="state-opt" data-act="bi-merge"><span><strong>合併</strong><small>保留現有資料，同一筆以較新的版本為準</small></span></button>
        <button class="state-opt" data-act="bi-replace"><span><strong>取代</strong><small>用備份完全取代目前資料</small></span></button>
      </div>`;
    },
    actions: {
      async 'bi-merge'() {
        if (!(await askConfirm('合併備份到目前資料？', { ok: '合併' }))) return;
        const cur = { settings: app.S.settings }; for (const k of COLLECTIONS) cur[k] = app.S[k];
        const merged = mergeData(cur, upgradeBackupData(A().data.data, A().data.schemaVersion));
        const next = migrate({ ...app.S, ...merged, meta: app.S.meta });
        await applyImported(next, '已合併備份');
      },
      async 'bi-replace'() {
        if (!(await askConfirm('用備份取代目前全部資料？目前的資料會被覆蓋。', { ok: '取代', danger: true }))) return;
        const d = upgradeBackupData(A().data.data, A().data.schemaVersion);
        const next = migrate({ ...emptyState(), ...d, settings: d.settings, meta: { ...emptyState().meta, firstRunDone: true, lastBackupAt: app.S.meta.lastBackupAt, hasDemo: COLLECTIONS.some((k) => (d[k] || []).some((x) => x.demo)) } });
        await applyImported(next, '已從備份還原');
      },
    },
  },
};

/* ---------- 輔助 ---------- */
function wishToSel(w) { return { wishId: w.id, title: w.text, outcome: '', why: '', budget: '', anchors: '', obstacles: '', trialDays: 7 }; }
function blankHabit() { return { title: '', cue: '', normal: { description: '', minutes: 10 }, minimum: { description: '', minutes: 2 }, schedule: { type: 'daily' }, startDate: app.today, trialDays: 7 }; }
function stripWish(g) { const { wishId, ...rest } = g; return rest; }
function promptBase() {
  const s = app.S.settings;
  return { month: monthNow(), startDate: app.today, weekdayMinutes: s.weekdayMinutes, weekendMinutes: s.weekendMinutes, existingHabits: app.S.habits.filter((h) => h.status !== 'archived').map((h) => h.title) };
}
function promptFromSetup(f) { return buildPlanPrompt({ ...promptBase(), goals: f.sel.map((s) => ({ ...s, title: s.title.trim() })) }); }

function habitErrors(h) {
  const e = [];
  if (!h.title.trim()) e.push('請填習慣名稱');
  const bad = (v) => v != null && v !== '' && !(Number(v) > 0 && Number(v) <= 600);
  if (bad(h.normal.minutes) || bad(h.minimum.minutes)) e.push('分鐘請填 1–600，或留白（待估）');
  if (h.schedule.type === 'weekdays' && !(h.schedule.days || []).length) e.push('請選至少一個星期');
  if (h.schedule.type === 'weeklyTarget' && !(Number(h.schedule.timesPerWeek) >= 1 && Number(h.schedule.timesPerWeek) <= 7)) e.push('每週次數請填 1–7');
  return e;
}

function createDraft(plan, source, raw) {
  return commit((S) => {
    const id = uid('d_');
    const ym = plan.month;
    S.aiDrafts.unshift(touch({ id, source, rawValidatedPlan: plan, raw: raw || null, planHash: planHash(plan), status: 'draft', proposedDiff: { addGoals: plan.goals.length, addHabits: plan.goals.reduce((n, g) => n + g.habits.length, 0), month: ym } }));
    return id;
  });
}

function checkImport() {
  const a = A(); const ym = monthNow();
  const p = parseJSONText(a.form.text);
  if (!p.ok) { a.result = { parseError: p.error }; rerender(); return; }
  const v = validatePlan(p.value, { month: ym, activeGoalCount: activeGoals(ym).length, newHabitCount: newHabitCount(ym), today: app.today });
  if (v.ok) {
    const h = planHash(v.plan);
    const dup = app.S.aiDrafts.find((d) => d.planHash === h && d.status !== 'rejected');
    v.duplicate = dup ? (dup.status === 'accepted' ? '這份計畫已經確認過了。再匯入會建立另一份草稿，不會覆蓋已生效的內容。' : '已經有一份相同內容的草稿。可以直接去審核那一份。') : null;
  }
  a.raw = a.form.text;
  a.result = v; rerender();
}

async function deadlineGuard(id, toDate) {
  const t = app.S.tasks.find((x) => x.id === id);
  const f = taskFlags(t, app.today);
  if (!(f.dueToday || f.overdue)) return true;
  return askConfirm(`「${t.title}」${f.overdue ? '已經逾期' : '今天截止'}。延後不會改截止日，建議先和相關的人確認。確定${toDate ? '改到明天' : '退回池裡'}？`, { ok: '確定延後' });
}

function applyDatePick(date) {
  const a = A();
  scheduleTasks(a.ids, date);
  toast(date ? `已排到${relLabel(date, app.today)}` : '已退回池裡');
  if (a.after === 'endMulti') { app.UI.poolMulti = false; app.UI.poolSel.clear(); }
  if (a.back) openSheet(a.back); else closeSheet();
  app.render();
}

function finishOnboarding(demo) {
  const f = F();
  commit((S) => {
    S.settings.nickname = (f.nickname || '').trim();
    S.meta.firstRunDone = true;
    if (demo) buildDemo(S);
  });
  openSheet('tour');
  if (demo) toast('已載入示範資料，可在設定裡清除');
}

async function applyImported(next, msg) {
  try {
    await replaceState(next);
    app.S = next; app.applyPrefs(); app.onDayCheck(true);
    closeSheet(); app.render(); toast(msg);
  } catch (e) {
    console.error(e); toast('匯入失敗，原本的資料沒有改動');
  }
}

export function exportNow() {
  const data = exportBackup(app.S);
  downloadFile(`little-by-little-backup-${app.today}.json`, JSON.stringify(data, null, 2));
  commit((S) => { S.meta.lastBackupAt = nowISO(); });
  toast('備份檔已下載，請存到「檔案」或雲端硬碟');
}

/** 通用動作（任何面板都可用） */
export const commonActions = {
  'sch-day'(el) {
    const path = el.dataset.path; const d = Number(el.dataset.d);
    const s = path ? path.split('.').reduce((o, k) => o[k], F()) : F().schedule;
    const days = new Set(s.days || []); days.has(d) ? days.delete(d) : days.add(d);
    s.days = [...days].sort((x, y) => x - y); rerender();
  },
  'cue-pick'(el) {
    const ks = el.dataset.path.split('.').filter(Boolean); let o = F();
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    o[ks[ks.length - 1]] = el.dataset.v; rerender();
  },
  'backup-now'() { exportNow(); },
};

/* ---------- 使用教學的示意圖 ----------
   用真的畫面元件縮小畫成，手指圖示標出要按哪裡。改了操作方式時記得一起改 */
const tHand = (cls) => `<svg class="ts-hand ${cls}" viewBox="0 0 24 24"><path d="M9 11.5V4.6a1.6 1.6 0 0 1 3.2 0v5.9l4.7 1a2.3 2.3 0 0 1 1.8 2.6l-.7 4.4a3.2 3.2 0 0 1-3.1 2.7h-3a3.4 3.4 0 0 1-2.6-1.2l-4.4-5.2a1.5 1.5 0 0 1 2.1-2.1z"/></svg>`;
const tRow = (name, right = '', done = false, inner = '') => `<div class="ts-row ${done ? 'done' : ''}"><i class="ts-c">${done ? '✓' : ''}</i><span>${name}</span>${right}${inner}</div>`;
const tRing = (inner = '') => `<span class="ts-ring"><svg viewBox="0 0 80 80"><use href="#dash"/></svg>${inner}</span>`;
const tGrip = `<b class="ts-grip">${ICON.grip}</b>`;
const tSun = '<b class="ts-sun"><svg class="ic" viewBox="0 0 24 24"><use href="#i-sun"/></svg>＋今天</b>';
const tFig = (pic, cap) => `<figure class="ts-fig"><div aria-hidden="true">${pic}</div><figcaption>${cap}</figcaption></figure>`;
const TOUR = [
  ['想到什麼，先寫下來', () => tFig(`<div class="ts-write"><span>買牛奶</span><b>＋${tHand('tap')}</b></div>`, '打字，按「＋」')
    + tFig(`<div class="ts-card">${tRow('買牛奶', tGrip, false, tHand('drag'))}</div>`, '按住 ≡ 上下拖，排順序')
    + tFig(`<div class="ts-card ts-del"><em>刪除</em><div class="ts-slide">${tRow('買牛奶', '', false, tHand('still'))}</div></div>`, '往左滑，刪除')],
  ['挑今天要做的', () => tFig(`<div class="ts-card">${tRow('買牛奶', tSun, false, tHand('tap sun'))}${tRow('洗衣服', tSun)}</div>`, '在待辦池按「＋今天」')
    + '<span class="ts-arrow" aria-hidden="true">↓</span>'
    + tFig(`<div class="ts-card"><div class="ts-title">今日待辦 <small>1</small></div>${tRow('買牛奶')}</div>`, '就會出現在「今天」頁')],
  ['做到綠線，就達標', () => tFig(`<div class="ts-card"><div class="ts-title"><small>每天至少</small> 2 件 ⌄</div>${tRow('買牛奶', '', true)}${tRow('回訊息', '', false, tHand('tap circle'))}<div class="ts-line"><span>做到這裡就達標</span></div>${tRow('洗衣服')}</div>`, '做完，點圓圈')
    + '<p class="ts-note">綠線下面的沒做完，也不算失敗。</p>'],
  ['養成一個小習慣', () => tFig('<div class="ts-goal"><div><strong>養成閱讀習慣</strong><small>7／15 天</small></div><i><u></u></i></div>', '在「月計畫」設一個目標')
    + '<span class="ts-arrow" aria-hidden="true">↓</span>'
    + tFig(`<div class="ts-card"><div class="ts-title">我的習慣 <b class="ts-add">＋ 新增${tHand('tap')}</b></div><div class="ts-row"><span>睡前看 10 分鐘書</span></div></div>`, '加一個很小的動作')],
  ['每天蓋個章', () => `<div class="ts-cols">${tFig(`<div class="ts-peach">${tRing(tHand('tap'))}<b>→</b>${stampMark('full', 46, -6)}</div>`, '點一下＝做到了')}${tFig(`<div class="ts-peach">${tRing(tHand('hold'))}<b>→</b>${stampMark('rest', 46, 4)}</div>`, '按住不放＝選休息')}</div>`
    + tFig(`<div class="ts-card ts-week">${['一', '二', '三', '四', '五'].map((d, k) => `<span><small>${d}</small>${k === 2 ? stampMark('rest', 34, 3) : k === 4 ? '' : stampMark('full', 34, k * 5 - 6)}</span>`).join('')}</div>`, '蓋過的章，都在「成長手帳」')],
  ['今天先做這三步', () => `<div class="ts-steps">${[['<svg class="ic" viewBox="0 0 24 24"><use href="#i-plus"/></svg>', '寫下 3 件事'], ['<svg class="ic" viewBox="0 0 24 24"><use href="#i-sun"/></svg>', '挑 1～2 件'], ['✓', '做完打勾']].map(([ic, c], k) => `<div><i class="s${k}" aria-hidden="true">${ic}</i><span>${c}</span></div>`).join('')}</div><span class="cat happy ts-cat" aria-hidden="true"><span class="cat-img"></span></span><p class="ts-note">其他的，慢慢來就好。</p>`],
];
