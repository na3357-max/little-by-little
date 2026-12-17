import { app, commit, openSheet, dayPlanOf, energyOf, availableOf, capOf, habitItemsFor, setHabitLog, addTask, toggleTaskDone, scheduleTasks, touch, activeGoals, monthNow, defaultMinutes } from '../core.js';
import { esc, ICON, toast } from '../ui.js';
import { labelLong, labelMonthShort, relLabel, diffDays } from '../date.js';
import { todayLoad, taskFlags, suggestTasks, sortByUrgency, ENERGY } from '../logic.js';

const MSGS = ['今天慢慢來。', '喵？', '幹嘛啦。', '好啦，去做一件小事。'];

/** 今天是否全部記錄完（習慣都有紀錄、待辦都完成） */
function allDoneOf(items, todays) {
  const all = items.length + todays.length;
  const done = items.filter((i) => i.logged).length + todays.filter((t) => t.status === 'done').length;
  return all > 0 && done === all;
}

/**
 * 黑貓姿勢：互動（戳、剛完成）優先，其次看當日狀態。
 * idle 站著｜poke 被戳扭一下｜happy 剛完成舉手｜read 全部記錄好在看書｜sleep 累了趴睡｜lean 超出上限被壓彎
 */
export function catPose(items, todays, load) {
  if (app.UI.catPose) return app.UI.catPose;
  if (allDoneOf(items, todays)) return 'read';
  if (energyOf(app.today) === 'tired') return 'sleep';
  if (load && load.isOver) return 'lean';
  return 'idle';
}

let poseTimer = null;
/** 短暫切換姿勢後回到當日狀態 */
function flashPose(pose, ms) {
  if (!app.S.settings.catEnabled) return;
  app.UI.catPose = pose;
  clearTimeout(poseTimer);
  poseTimer = setTimeout(() => { app.UI.catPose = null; if (app.UI.tab === 'today') app.render(); }, ms);
}

export function taskRow(t, opts = {}) {
  const f = taskFlags(t, app.today);
  const done = t.status === 'done';
  const meta = [esc(t.category || '未分類')];
  if (f.overdue) meta.push(`<em class="warn">逾期 ${-diffDays(app.today, t.dueDate)} 天</em>`);
  else if (f.dueToday) meta.push('<em class="warn">今天截止</em>');
  else if (t.dueDate && t.status !== 'done') meta.push('截止 ' + relLabel(t.dueDate, app.today));
  if (opts.showSched && t.scheduledDate) meta.push(t.scheduledDate === app.today ? '已排今天' : (t.scheduledDate < app.today ? `原排 ${relLabel(t.scheduledDate, app.today)}` : '排在 ' + relLabel(t.scheduledDate, app.today)));
  const checkAct = opts.pool ? (app.UI.poolMulti ? 'pool-sel' : 'pool-today') : 'task-done';
  const checked = opts.pool ? (app.UI.poolMulti ? app.UI.poolSel.has(t.id) : t.scheduledDate === app.today) : done;
  const label = opts.pool ? (app.UI.poolMulti ? '選取' : (checked ? '取消今天' : '安排到今天')) : (done ? '取消完成' : '完成事項');
  return `<div class="task ${done ? 'done' : ''} ${opts.pool && app.UI.poolMulti ? 'multi' : ''}">
    <button class="check ${opts.pool && !app.UI.poolMulti ? 'plan' : ''}" data-act="${checkAct}" data-id="${t.id}" aria-label="${label}" aria-pressed="${checked}">${checked ? '✓' : ''}</button>
    <button class="text" data-act="task-edit" data-id="${t.id}"><strong>${t.importance === 'high' ? '<span class="imp" aria-label="重要">★</span>' : ''}${esc(t.title)}</strong><span class="small">${meta.join(' · ')}</span></button>
    <span class="minute">${Number.isFinite(t.estimateMinutes) ? t.estimateMinutes + ' 分' : '待估'}</span>
    ${opts.drag ? `<button class="drag-handle" data-drag="${t.id}" aria-label="調整順序：${esc(t.title)}（可拖曳，或用上下鍵）">${ICON.grip}</button>` : ''}
  </div>`;
}

/** 習慣今天的狀態：full／minimum／rest／missed／none（未記錄） */
function habitState(it) {
  const st = it.log && it.log.state;
  return st === 'full' || st === 'minimum' || st === 'rest' || st === 'missed' ? st : 'none';
}
const CHECK_MARK = { full: '✓', minimum: '✓', rest: '休', missed: '×', none: '' };

function habitRow(it) {
  const h = it.habit; const v = it.version; const st = habitState(it);
  const name = v.title || h.title;
  const normal = (v.normal && v.normal.description) || name;
  const minimum = (v.minimum && v.minimum.description) || normal;
  const restLabel = it.log && it.log.restType === 'planned' ? '計畫休息' : '臨時休息';
  // 名稱固定不變；第二行說明今天的建議或已記錄的狀態
  let detail;
  if (st === 'full') detail = `<span class="st st-full">完整完成</span>${esc(normal)}`;
  else if (st === 'minimum') detail = `<span class="st st-min">最低版本</span>${esc(minimum)}`;
  else if (st === 'rest') detail = `<span class="st st-rest">${restLabel}</span>不算完成`;
  else if (st === 'missed') detail = '<span class="st st-miss">未完成</span>';
  else detail = it.chosen === 'minimum' ? `最低版本：${esc(minimum)}` : `今日建議：${esc(normal)}`;
  const lead = [v.cue ? esc(v.cue) : '', it.weekly ? `本週 ${it.weekly.done}/${it.weekly.target} 次` : ''].filter(Boolean).join(' · ');
  const quickMin = st === 'none' && it.chosen === 'normal' && minimum !== normal;
  const label = st === 'none' ? `記錄完成：${esc(name)}` : `清除今天的紀錄：${esc(name)}`;
  return `<div class="task habit is-${st}">
    <button class="check hcheck ${st}" data-act="habit-check" data-id="${h.id}" aria-label="${label}" aria-pressed="${st === 'full' || st === 'minimum'}">${CHECK_MARK[st]}</button>
    <button class="text" data-act="habit-state" data-id="${h.id}"><strong>${esc(name)}</strong><span class="small">${lead ? lead + '<i class="sep">｜</i>' : ''}${detail}</span></button>
    ${quickMin ? `<button class="subbtn" data-act="habit-min" data-id="${h.id}">最低版本</button>` : ''}
    <button class="iconbtn" data-act="habit-state" data-id="${h.id}" aria-label="其他狀態">${ICON.more}</button>
  </div>`;
}

export function render() {
  const S = app.S; const today = app.today;
  const energy = energyOf(today);
  const items = habitItemsFor(today);
  const todays = sortByUrgency(S.tasks.filter((t) => t.scheduledDate === today && t.status !== 'archived'), today).sort((a, b) => (a.status === 'done') - (b.status === 'done'));
  const avail = availableOf(today); const cap = capOf(today);
  const load = todayLoad(todays, items, cap, avail);
  const overridden = !!(dayPlanOf(today) && Number.isFinite(dayPlanOf(today).availableMinutes));
  const pose = catPose(items, todays, load);
  const allDone = allDoneOf(items, todays);
  const name = S.settings.nickname ? `嗨，${esc(S.settings.nickname)}。` : '嗨。';
  // 習慣計數：只有完整／最低版本算「已執行」；休息、未完成不算
  const cnt = { full: 0, minimum: 0, rest: 0, missed: 0, none: 0 };
  for (const it of items) cnt[habitState(it)]++;
  const execHabits = cnt.full + cnt.minimum;
  const openTasks = todays.filter((t) => t.status !== 'done').length;
  const status = items.length + todays.length === 0 ? '今天還沒有安排，可以從待辦池挑一件。'
    : allDone ? '今天都記錄好了，可以安心休息。'
      : `還有 ${cnt.none} 個小習慣、${openTasks} 件待辦。`;
  const msg = app.UI.catPose ? MSGS[app.UI.catMsg % MSGS.length]
    : allDone ? '今天就到這裡，去休息吧。' : energy === 'tired' ? '累了就做最小的一步。' : MSGS[app.UI.catMsg % MSGS.length];
  const stale = S.tasks.filter((t) => taskFlags(t, today).stale);
  const overdueOther = S.tasks.filter((t) => { const f = taskFlags(t, today); return f.overdue && t.scheduledDate !== today && !f.stale; });
  const ym = monthNow();
  const showSetup = activeGoals(ym).length === 0 && !S.meta.monthSetupDismissed[ym];
  // 進度條：已安排 ÷ 建議上限，超過以珊瑚色表示
  const fillPct = cap > 0 ? Math.min(100, (load.planned / cap) * 100) : (load.planned > 0 ? 100 : 0);
  const unknownTask = todays.find((t) => t.status !== 'archived' && !Number.isFinite(t.estimateMinutes));
  const open = !!app.UI.planOpen;
  const bufferPct = Math.round(S.settings.bufferRatio * 100);

  let suggest = '';
  if (todays.length === 0) {
    const sg = suggestTasks(S.tasks, today, energy, load.remaining);
    if (sg.important) {
      const list = [sg.important, ...sg.extras];
      suggest = `<div class="suggest"><p class="tiny">建議：先挑一件重要的${sg.extras.length ? '，有餘力再做其他' : ''}。不會自動加入。</p>
        ${list.map((t, i) => `<div class="task"><span class="badge">${i === 0 ? '重要' : '有餘力'}</span><div class="text"><strong>${esc(t.title)}</strong><span class="small">${esc(t.category)}${t.dueDate ? ' · 截止 ' + relLabel(t.dueDate, today) : ''}</span></div><span class="minute">${Number.isFinite(t.estimateMinutes) ? t.estimateMinutes + ' 分' : '待估'}</span><button class="subbtn" data-act="add-today" data-id="${t.id}">加入</button></div>`).join('')}
      </div>`;
    }
  }

  const cat = S.settings.catEnabled;
  return `<section class="hello ${cat ? '' : 'nocat'}">
    <div class="hello-copy">
      <div class="date">${labelLong(today)}</div>
      <h1>${name}</h1>
      <p class="hello-msg">${esc(cat ? msg : '今天慢慢來。')}</p>
      <p class="hello-status">${esc(status)}</p>
    </div>
    ${cat ? `<button class="cat ${pose} ${app.UI.catPose === 'poke' ? 'poking' : ''} ${app.UI.catPose === 'happy' ? 'hop' : ''}" data-act="cat" aria-label="戳戳黑貓"><span class="cat-img" aria-hidden="true"></span></button>` : ''}
  </section>
  ${showSetup ? `<div class="setup-card"><div><strong>${labelMonthShort(ym)}的小目標還沒設定</strong><span class="tiny">不設定也可以照常使用。</span></div><div class="row-btns"><button class="subbtn" data-act="month-dismiss">這個月先不用</button><button class="btn small" data-act="month-setup">開始設定</button></div></div>` : ''}
  <section class="plan-block" aria-labelledby="plan-h">
    <div class="section-head"><h2 id="plan-h">今日安排</h2>
      <label class="energy-select"><span>電量</span><select data-change="energy-select" aria-label="今天的電量（預設普通）">${Object.entries(ENERGY).map(([k, v]) => `<option value="${k}" ${energy === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <p class="cap-line"><span class="cap-num">已安排 <b>${load.planned}</b>／${cap} 分鐘</span>${load.isOver ? `<span class="cap-over">超過 ${load.over} 分</span>` : ''}</p>
    <div class="capbar" role="img" aria-label="已安排 ${load.planned} 分，建議上限 ${cap} 分"><span class="cb-fill ${load.isOver ? 'over' : ''}" style="width:${fillPct}%"></span></div>
    ${load.unknown ? `<p class="cap-unknown">${ICON.clock}<span>有 ${load.unknown} 項還沒估時間，<b>沒有算進上面的分鐘數</b>。</span>${unknownTask ? `<button class="subbtn" data-act="task-edit" data-id="${unknownTask.id}">補上時間</button>` : ''}</p>` : ''}
    <button class="disclosure plan-toggle" data-act="plan-toggle" aria-expanded="${open}">${open ? '收合時間設定' : '調整今天的時間'}</button>
    ${open ? `<div class="plan-detail">
      <div class="pd-row"><span>今日可用空檔</span><label class="inline-num"><input type="number" inputmode="numeric" min="0" max="960" value="${avail}" data-change="avail-input" aria-label="今日可用空檔（分鐘）">分</label></div>
      <div class="pd-row"><span>預留緩衝</span><span>${bufferPct}%（${load.buffer} 分）</span></div>
      <div class="pd-row"><span>建議上限</span><span>${cap} 分</span></div>
      <p class="tiny">建議上限＝可用空檔扣掉緩衝，是「最多排到這裡」，不是一定要排滿。預設平日 ${S.settings.weekdayMinutes} 分、假日 ${S.settings.weekendMinutes} 分，緩衝比例可在設定裡改。</p>
      ${overridden ? `<button class="subbtn" data-act="avail-reset">今天改回預設 ${defaultMinutes(today)} 分</button>` : ''}
    </div>` : ''}
    ${load.isOver ? `<div class="notice overflow"><p>今天排得比建議多，選一種方式減輕：</p><div class="row-btns three"><button class="chip" data-act="adjust" data-mode="later">延後</button><button class="chip" data-act="adjust" data-mode="less">減量</button><button class="chip" data-act="adjust" data-mode="split">拆解</button></div></div>` : ''}
  </section>
  ${stale.length ? `<div class="notice"><p>之前安排、還沒完成的有 ${stale.length} 件，沒有自動搬到今天。</p><div class="row-btns"><button class="subbtn" data-act="stale-review">看看要怎麼安排</button></div></div>` : ''}
  ${overdueOther.length ? `<div class="notice overflow"><p>有 ${overdueOther.length} 件已經過了截止日，還在待辦池裡。</p><div class="row-btns"><button class="subbtn" data-act="goto" data-tab="pool">去待辦池看看</button></div></div>` : ''}
  <div class="section-head"><h2>今天的小習慣</h2><div class="head-right">${items.length ? `<button class="count-btn" data-act="habit-count" aria-expanded="${!!app.UI.habitCountOpen}" aria-label="已執行 ${execHabits} 個，共 ${items.length} 個，查看細項"><span>已執行 <b>${execHabits}</b>／${items.length}</span></button>` : ''}<button class="add-btn" data-act="habit-add"><span>＋ 新增習慣</span></button></div></div>
  ${items.length && app.UI.habitCountOpen ? `<p class="count-detail"><span><i class="dot full"></i>完整 ${cnt.full}</span><span><i class="dot min"></i>最低版本 ${cnt.minimum}</span><span><i class="dot rest"></i>休息 ${cnt.rest}</span><span><i class="dot miss"></i>未完成 ${cnt.missed}</span><span><i class="dot none"></i>未記錄 ${cnt.none}</span></p>` : ''}
  <div class="rows">${items.length ? items.map(habitRow).join('') : `<p class="empty">今天沒有排定的習慣。${S.habits.length ? '' : '按「＋ 新增習慣」寫一個名稱，就會照頻率每天自動出現。'}</p>`}</div>
  <div class="section-head"><h2>今日待辦</h2><button class="subbtn" data-act="goto" data-tab="pool">從池裡挑選</button></div>
  <div class="rows">${todays.length ? todays.map((t) => taskRow(t)).join('') : '<p class="empty">還沒有安排今天的事。</p>'}</div>
  ${suggest}
  <form class="form" data-form="quick-add"><input name="title" aria-label="快速新增待辦" placeholder="突然想到什麼要做？" autocomplete="off" enterkeyhint="done"><button type="submit" aria-label="新增待辦">＋</button></form>
  <p class="note">新事情會先放進待辦池，不會變成今天必做。沒完成的事可以重新安排，不用把明天塞滿。</p>
  ${backupNudge()}`;
}

function backupNudge() {
  const S = app.S; const m = S.meta;
  const hasData = S.habitLogs.length + S.tasks.length > 5;
  if (!hasData) return '';
  const last = m.lastBackupAt ? m.lastBackupAt.slice(0, 10) : null;
  const days = last ? diffDays(last, app.today) : 999;
  if (days < 14) return '';
  if (m.backupNudgeSnoozeUntil && m.backupNudgeSnoozeUntil > app.today) return '';
  return `<p class="backup-nudge">${last ? `上次備份是 ${days} 天前。` : '資料只存在這台裝置上，還沒有備份過。'} <button class="subbtn" data-act="backup-now">匯出備份</button> <button class="subbtn" data-act="backup-snooze">之後再說</button></p>`;
}

function setEnergy(v) {
  commit(() => { const p = dayPlanOf(app.today, true); p.energy = v; p.energySet = true; p.chosenHabitVersions = {}; touch(p); });
  if (v === 'tired') toast('今天的習慣先顯示最低版本，原計畫不變。');
}

export const actions = {
  cat() {
    app.UI.catMsg = (app.UI.catMsg + 1) % MSGS.length;
    flashPose('poke', 650);
    app.render();
  },
  energy(el) { setEnergy(el.dataset.v); },
  avail() { openSheet('avail'); },
  'avail-reset'() { commit(() => { const p = dayPlanOf(app.today, true); p.availableMinutes = null; touch(p); }); },
  'plan-toggle'() { app.UI.planOpen = !app.UI.planOpen; app.render(); },
  'habit-count'() { app.UI.habitCountOpen = !app.UI.habitCountOpen; app.render(); },
  'habit-add'() { openSheet('habitEdit', { goalId: null, status: 'active' }); },
  'habit-check'(el) {
    const it = habitItemsFor(app.today).find((i) => i.habit.id === el.dataset.id);
    if (!it) return;
    if (it.logged) { setHabitLog(it.habit.id, app.today, null); return; }
    flashPose('happy', 1100);
    setHabitLog(it.habit.id, app.today, it.chosen === 'minimum' ? 'minimum' : 'full');
  },
  'habit-min'(el) { flashPose('happy', 1100); setHabitLog(el.dataset.id, app.today, 'minimum'); },
  'habit-state'(el) { openSheet('habitState', { habitId: el.dataset.id, date: app.today }); },
  'task-done'(el) {
    const t = app.S.tasks.find((x) => x.id === el.dataset.id);
    if (t && t.status !== 'done') flashPose('happy', 1100);
    toggleTaskDone(el.dataset.id);
  },
  'task-edit'(el) { openSheet('taskEdit', { id: el.dataset.id }); },
  'add-today'(el) { scheduleTasks([el.dataset.id], app.today); },
  adjust(el) { openSheet('adjust', { mode: el.dataset.mode }); },
  'stale-review'() { openSheet('stale'); },
  'month-setup'() { openSheet('monthSetup', {}); },
  'month-dismiss'() { commit((S) => { S.meta.monthSetupDismissed[monthNow()] = true; }); },
  'backup-snooze'() { commit((S) => { const d = new Date(); d.setDate(d.getDate() + 14); S.meta.backupNudgeSnoozeUntil = d.toISOString().slice(0, 10); }); },
};

export const changes = {
  'energy-select'(el) { if (ENERGY[el.value]) setEnergy(el.value); },
  'avail-input'(el) {
    const v = el.value.trim();
    const n = Number(v);
    if (v === '' || !(n >= 0 && n <= 960)) { toast('請填 0–960 分'); app.render(); return; }
    commit(() => { const p = dayPlanOf(app.today, true); p.availableMinutes = Math.round(n) === defaultMinutes(app.today) ? null : Math.round(n); touch(p); });
  },
};

export const forms = {
  'quick-add'(form) {
    const v = form.title.value.trim();
    if (!v) return;
    const t = addTask(v);
    form.title.value = '';
    toast('已放進待辦池', { label: '加到今天', run: () => scheduleTasks([t.id], app.today) });
  },
};
