import { app, commit, openSheet, habitItemsFor, setHabitLog, toggleTaskDone, scheduleTasks, activeGoals, monthNow, dayPlanOf, reviewOf, touch } from '../core.js';
import { goalProgress, howText } from './plan.js';
import { esc, toast, helpTip, ICON, hapOverlay } from '../ui.js';
import { relLabel, diffDays, weekdayISO, weekStart } from '../date.js';
import { taskFlags, poolOrder, doneOn, splitDaily } from '../logic.js';

const MSGS = ['今天慢慢來。', '喵？', '幹嘛啦。', '好啦，去做一件小事。'];

/** 今天是否全部記錄完（習慣都有紀錄、待辦都完成） */
function allDoneOf(items, todays) {
  const all = items.length + todays.length;
  const done = items.filter((i) => i.logged).length + todays.filter((t) => t.status === 'done').length;
  return all > 0 && done === all;
}

/** 黑貓姿勢：互動（戳、剛完成）優先；全部記錄好在看書，其他時候站著 */
export function catPose(items, todays) {
  if (app.UI.catPose) return app.UI.catPose;
  if (allDoneOf(items, todays)) return 'read';
  return 'idle';
}

let poseTimer = null;
/** 短暫切換姿勢後回到當日狀態 */
function flashPose(pose, ms) {
  if (!app.S.settings.catEnabled) return;
  app.UI.catPose = pose; stopCat();
  if (pose === 'happy') { joyAt = Date.now(); joyN += 1; }
  clearTimeout(poseTimer);
  poseTimer = setTimeout(() => { app.UI.catPose = null; if (app.UI.tab === 'today') app.render(); }, ms);
}

/* ---------- 黑貓的小動作 ----------
   只換貓按鈕的 class，不重畫整頁，所以不會打斷拖曳或正在選的東西。
   每個動作：[姿勢, 毫秒]，動畫寫在 css 的 a-<名稱> */
const CAT_ACTS = { pop: ['idle', 800], long: ['idle', 3400], hide: ['idle', 3600], walk: ['idle', 5200], bow: ['lean', 2400], nap: ['sleep', 5200], flip: ['happy', 1100] };
const TAP_ACTS = ['long', 'hide', 'flip', 'walk', 'nap'];
const AUTO_ACTS = ['walk', 'hide', 'bow', 'long', 'nap'];
const JOY = ['flip', 'cheer', 'spin'];
let joyAt = 0; let joyN = -1; let actTimer = null; let actNow = null; let tapN = -1; let autoN = -1;
function stopCat() { clearTimeout(actTimer); actNow = null; }
const catEl = () => document.querySelector('#main .cat.mini');
function playCat(name, msg = '') {
  const el = catEl(); if (!el) return;
  const hi = document.querySelector('#main .day-hi');
  if (hi) { if (!hi.dataset.name) hi.dataset.name = hi.textContent; hi.textContent = msg || hi.dataset.name; }
  if (name === 'walk') { // 只走到問候文字旁邊；空間不夠就改躲貓貓
    const r = document.createRange(); r.selectNodeContents(hi); // 量文字本身的寬度，不是外框
    const room = el.getBoundingClientRect().left - r.getBoundingClientRect().right - 10;
    if (room < 36) name = 'hide'; else el.style.setProperty('--go', `${-Math.min(room, 130)}px`);
  }
  const [pose, ms] = CAT_ACTS[name];
  stopCat(); actNow = name;
  el.className = `cat mini ${pose}`; void el.offsetWidth; // 讓同一個動作可以重新播放
  el.classList.add(`a-${name}`);
  actTimer = setTimeout(() => {
    actNow = null;
    if (el.isConnected) { el.className = `cat mini ${el.dataset.pose}`; if (hi) hi.textContent = hi.dataset.name; }
  }, ms);
}
/* 每 7～12 秒自己動一下；沒在看「今天」、開著面板、正在拖曳時不動 */
function catLoop(wait) {
  setTimeout(() => {
    const free = app.S && app.UI.tab === 'today' && !app.UI.sheet && !app.UI.catPose && !actNow && document.visibilityState === 'visible' && !document.querySelector('.dragging');
    if (free && catEl() && !matchMedia('(prefers-reduced-motion: reduce)').matches) { autoN += 1; playCat(AUTO_ACTS[autoN % AUTO_ACTS.length]); }
    catLoop(7000 + Math.random() * 5000);
  }, wait);
}
let catMet = false;

/** 待辦一列（「今天」與「待辦池」共用）。沒設分類、沒估時間就不寫 */
export function taskRow(t, opts = {}) {
  const f = taskFlags(t, app.today);
  const done = t.status === 'done';
  const meta = [];
  // brief（今天頁）：只留截止資訊，分類和估時點進去或在待辦池看
  if (!opts.brief && t.category && t.category !== '未分類') meta.push(esc(t.category));
  if (f.overdue) meta.push(`<em class="warn">逾期 ${-diffDays(app.today, t.dueDate)} 天</em>`);
  else if (f.dueToday) meta.push('<em class="warn">今天截止</em>');
  else if (t.dueDate && t.status !== 'done') meta.push('截止 ' + relLabel(t.dueDate, app.today));
  if (opts.showSched && t.scheduledDate && t.scheduledDate !== app.today) meta.push(t.scheduledDate < app.today ? `原排 ${relLabel(t.scheduledDate, app.today)}` : '排在 ' + relLabel(t.scheduledDate, app.today));
  if (!opts.brief && Number.isFinite(t.estimateMinutes)) meta.push(t.estimateMinutes + ' 分');
  const multi = opts.pool && app.UI.poolMulti;
  // 方框＝完成；待辦池右邊「今天」＝排進今天。兩件事分開
  const checkAct = multi ? 'pool-sel' : opts.pool ? 'pool-done' : 'task-done';
  const checked = multi ? app.UI.poolSel.has(t.id) : done;
  const label = multi ? `選取：${t.title}` : (done ? `取消完成：${t.title}` : `完成：${t.title}`);
  const onToday = t.scheduledDate === app.today;
  const todayBtn = opts.pool && !multi ? `<button class="today-tog ${onToday ? 'on' : ''}" data-act="pool-today" data-id="${t.id}" aria-pressed="${onToday}" aria-label="${onToday ? '已在今天，點一下退回池裡' : '加入今天'}：${esc(t.title)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${onToday ? '<path class="sunfill" d="M12 8.4c2-.1 3.6 1.5 3.6 3.5 0 2-1.6 3.6-3.6 3.6-2 .1-3.6-1.5-3.6-3.5-.1-2 1.5-3.6 3.6-3.6z"/>' : ''}<g filter="url(#pencil)"><use href="#i-sun"/></g></svg><span>${onToday ? '今天' : '＋今天'}</span></button>` : '';
  return `<div class="task ${done ? 'done' : ''} ${multi ? 'multi' : ''} ${opts.pool ? 'pool-row' : ''} ${opts.pool && onToday ? 'is-today' : ''} ${opts.fresh ? 'fresh' : ''}">
    <button class="check ${multi ? 'plan' : ''}" data-act="${checkAct}" data-id="${t.id}" aria-label="${esc(label)}" aria-pressed="${checked}">${checked ? '✓' : ''}</button>
    <button class="text" data-act="task-edit" data-id="${t.id}"><strong>${t.importance === 'high' ? '<span class="imp" aria-label="重要">★</span>' : ''}${esc(t.title)}</strong>${meta.length ? `<span class="small">${meta.join(' · ')}</span>` : ''}</button>
    ${todayBtn}
    ${opts.drag ? `<button class="drag-handle" data-drag="${t.id}" aria-label="調整順序：${esc(t.title)}（可拖曳，或用上下鍵）">${ICON.grip}</button>` : ''}
  </div>`;
}

/** 習慣今天的狀態：full／minimum／rest／missed／none（未記錄） */
export function habitState(it) {
  const st = it.log && it.log.state;
  return st === 'full' || st === 'minimum' || st === 'rest' || st === 'missed' ? st : 'none';
}

/** 有沒有另外設定最低版本（沒設的習慣不提供「最低版本」選項） */
export function hasMinimum(v) {
  const n = v && v.normal && v.normal.description; const m = v && v.minimum && v.minimum.description;
  return !!(m && m.trim() && m !== n);
}

export function render() {
  const S = app.S; const today = app.today;
  const items = habitItemsFor(today);
  const todaysAll = S.tasks.filter((t) => t.scheduledDate === today && t.status !== 'archived');
  const openTasks = poolOrder(todaysAll.filter((t) => t.status !== 'done'), today); // 和待辦池「今天要做」同一份、同一個順序
  const doneTasks = S.tasks.filter((t) => doneOn(t, today)); // 今天做完的都算，包含直接在待辦池打勾的
  const min = S.settings.dailyMin;
  // 今天選的事全部列出來，不收起；只用一條線標出做到哪裡算達標
  const { focus, extra, reached } = splitDaily(openTasks, doneTasks.length, min);
  const canReturn = reached && extra.some((t) => { const f = taskFlags(t, today); return !f.overdue && !f.dueToday; });
  const pose = catPose(items, todaysAll);
  const name = S.settings.nickname ? `嗨，${esc(S.settings.nickname)}` : '嗨';
  const execHabits = items.filter((it) => { const st = habitState(it); return st === 'full' || st === 'minimum'; }).length;
  const stale = S.tasks.filter((t) => taskFlags(t, today).stale);
  const overdueOther = S.tasks.filter((t) => { const f = taskFlags(t, today); return f.overdue && t.scheduledDate !== today && !f.stale; });
  const cat = S.settings.catEnabled;
  const [, mm, dd] = today.split('-').map(Number);
  const wd = '日一二三四五六'[new Date(today + 'T12:00:00').getDay()];
  // 剛完成事情：三種慶祝輪流；--t 讓重畫頁面時動畫接著播，不會從頭來
  const joy = app.UI.catPose === 'happy' ? `a-${JOY[joyN % JOY.length]}` : '';
  stopCat();
  if (cat && !catMet) { catMet = true; setTimeout(() => playCat('pop'), 60); catLoop(4500); }

  return `<section class="dayline">
    <span class="hand day-md">${mm}/${dd}</span><span class="hand thin day-wd">週${wd}</span>
    <span class="hand thin day-hi">${name}</span>
    ${cat ? `<button class="cat mini ${pose} ${joy}" style="--t:${joy ? joyAt - Date.now() : 0}ms" data-pose="${pose}" data-act="cat" aria-label="戳戳黑貓"><span class="cat-img" aria-hidden="true"><i class="c-mid"></i><i class="c-foot"></i><i class="c-tail"></i><i class="c-head"><b></b></i></span></button>` : ''}
  </section>

  ${goalStrip(items)}

  <div class="section-head"><h2>今日待辦${openTasks.length ? `<span class="pad-n">${openTasks.length}</span>` : ''}</h2>${min > 0 ? `<span class="daymin-n ${reached ? 'reached' : ''}" role="status">${reached ? '✓ 今天達標了' : `做了 ${doneTasks.length}／${min}`}</span>` : ''}</div>
  <section class="card">${dailyMinLine(min)}
  <div class="rows today-tasks${extra.length && !reached ? ` cut-${focus.length}` : ''}">${openTasks.length ? openTasks.map((t) => `<div class="sortrow" data-sort="${t.id}">${taskRow(t, { brief: true, drag: openTasks.length > 1 })}</div>`).join('')
    : `<p class="empty">${doneTasks.length ? '今天的待辦都做完了。' : '今天還沒有待辦。'}</p>`}</div></section>
  ${canReturn ? '<p class="oneline">剩下的今天不做也可以。<button class="linkbtn strong" data-act="extra-return">放回待辦池</button></p>' : ''}
  ${doneTasks.length ? `<button class="disclosure small-dis" data-act="done-toggle" aria-expanded="${!!app.UI.doneOpen}">已完成 ${doneTasks.length} 件</button>
    ${app.UI.doneOpen ? `<div class="rows done-rows">${doneTasks.map((t) => taskRow(t)).join('')}</div>` : ''}` : ''}
  ${stale.length ? `<p class="oneline">有 ${stale.length} 件是之前排的，要不要重新安排？<button class="linkbtn" data-act="stale-review">看看</button></p>` : ''}
  ${overdueOther.length ? `<p class="oneline warn-note">待辦池有 ${overdueOther.length} 件已逾期 <button class="linkbtn" data-act="goto" data-tab="pool">去看</button></p>` : ''}

  <div class="section-head habits-head"><h2>今天的小習慣${helpTip('stamp', '點空白印記＝完成並蓋章。點已蓋的章可以改成最低版本、休息或復原。按住空白印記不放，可以直接選最低版本或休息。')}</h2>${items.length ? `<span class="pad-n">蓋了 ${execHabits}／${items.length}</span>` : ''}</div>
  ${joyRow()}
  ${stampCard(items)}
  ${weekdayISO(today) === 7 && S.habits.length && !reviewOf(weekStart(today)) ? '<p class="oneline">這週過得如何？三題就好。<button class="linkbtn strong" data-act="week-review">寫回顧</button></p>' : ''}
  ${backupNudge()}
  <button class="linkbtn muted today-settings" data-act="open-settings">設定與備份</button>`;
}

/** 本月目標提醒：放在最上面，直接寫今天該做的那一步；點目標去月計畫 */
function goalStrip(items) {
  const ym = monthNow(); const goals = activeGoals(ym);
  if (!goals.length) return '<button class="goal-none" data-act="goto" data-tab="plan">這個月想慢慢改變什麼？<b>設定本月目標</b></button>';
  return `<section class="goalstrip" aria-label="本月目標">${goals.map((g) => {
    const { n, total, hit, percent } = goalProgress(g, ym);
    const mine = items.filter((it) => it.habit.goalId === g.id);
    const next = mine.find((it) => habitState(it) === 'none');
    const did = mine.some((it) => ['full', 'minimum'].includes(habitState(it)));
    const linked = app.S.habits.some((h) => h.goalId === g.id && h.status !== 'archived');
    const step = !linked ? `<span class="gs-step">還沒有要做的小習慣</span><button class="gs-do" data-act="goal-habit" data-id="${g.id}">加一個</button>`
      : next ? `<span class="gs-step"><small>今天</small>${esc(howText(next.version))}</span><span class="hap-wrap"><button class="gs-do" data-act="habit-stamp" data-id="${next.habit.id}" aria-label="完成並蓋章：${esc(next.version.title || next.habit.title)}">做到了</button>${hapOverlay()}</span>`
      : `<span class="gs-step">${did ? '✓ 今天做到了' : mine.length ? '今天先休息，明天再繼續' : '今天沒有排定，照自己的步調就好'}</span>`;
    return `<div class="gs">
      <button class="gs-top" data-act="goto" data-tab="plan" aria-label="本月目標：${esc(g.title)}，${n}／${total} 天，去月計畫看"><strong>${esc(g.title)}</strong><span class="gs-n">${hit ? '✓ ' : ''}${n}／${total} 天</span></button>
      <span class="gc-bar" aria-hidden="true"><i style="width:${percent}%"></i></span>
      <div class="gs-line">${step}</div>
    </div>`;
  }).join('')}</section>`;
}

/** 每日最低件數：可以直接改數字；做到就算今天達標，其他的都是多做的 */
function dailyMinLine(min) {
  const opts = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}" ${n === min ? 'selected' : ''}>${n ? `${n} 件` : '不設定'}</option>`).join('');
  return `<div class="daymin">
    <label>每天至少 <select data-change="daily-min" aria-label="每天至少完成幾件待辦">${opts}</select></label>
    <button class="pick-pool" data-act="goto" data-tab="pool">＋ 從待辦池挑</button>
  </div>`;
}

/** 鉛筆外框：依寬高畫一個不太方正的框（寬度用 viewBox 拉伸，高度照實際） */
export function frame(w, h, cls = '') {
  const a = (w - 8), b = (h - 8); const f = (n) => n.toFixed(1);
  const d = `M4 4c${f(a * .33)} -1.8 ${f(a * .66)} -1.4 ${f(a)} .6 1.4 ${f(b * .33)} 1 ${f(b * .66)} -.6 ${f(b - .6)} ${f(-a * .33)} 1.8 ${f(-a * .66)} 1.4 ${f(-(a - .6))} -.6C3.2 ${f(h * .66)} 3 ${f(h * .33)} 4 4z`;
  return `<svg class="pframe ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><g filter="url(#pencil)"><path d="${d}" vector-effect="non-scaling-stroke"/></g></svg>`;
}

/** 印記角度：同一個習慣、同一天固定，不會每次重畫就換位置 */
function stampRot(id, date) { let x = 0; for (const c of id + date) x = (x * 31 + c.charCodeAt(0)) | 0; return (Math.abs(x) % 19) - 9; }

const SUB = { full: ['完成', 'ok'], minimum: ['最低版本', 'min'], rest: ['休息', 'rest'], missed: ['沒做到', 'miss'] };

/** 印章本身（今天、成長手帳共用）：full＝綠色貓臉、minimum＝黃色貓掌、rest＝灰色睡貓 */
export function stampMark(st, ring, rot = 0, press = false) {
  const p = press ? 'press' : '';
  if (st === 'full') return `<span class="imp ink g ${p}" style="--r:${rot}deg;width:${ring + 4}px;height:${ring + 4}px"><svg class="ring" viewBox="0 0 80 80"><use href="#ring"/></svg><span class="sc-cat face" style="--s:${(ring * .0025).toFixed(3)}"></span></span>`;
  if (st === 'minimum') return `<span class="imp ink y ${p}" style="--r:${rot}deg;width:${Math.round(ring * .86)}px;height:${Math.round(ring * .86)}px"><svg viewBox="0 0 40 40" style="width:72%;height:72%"><use href="#paw"/></svg></span>`;
  if (st === 'rest') return `<span class="imp ink k ${p}" style="--r:${rot}deg;width:${ring + 4}px;height:${ring + 4}px"><svg class="ring dashed" viewBox="0 0 80 80"><use href="#dash"/></svg><span class="sc-cat sleep" style="--s:${(ring * .0016).toFixed(3)}"></span></span>`;
  return '';
}

const RING = 56;

function stampSlot(it) {
  const h = it.habit; const v = it.version; const st = habitState(it);
  const name = v.title || h.title;
  const fx = app.UI.stampFx && app.UI.stampFx.id === h.id && Date.now() - app.UI.stampFx.at < 750;
  const mark = st === 'none' || st === 'missed'
    ? `<svg class="slot-ring ${st === 'missed' ? 'miss' : ''}" viewBox="0 0 80 80" style="width:${RING}px;height:${RING}px" aria-hidden="true"><g filter="url(#pencil)"><use href="#dash"/></g></svg>`
    : stampMark(st, RING, stampRot(h.id, app.today), fx);
  const sub = SUB[st];
  const open = st === 'none';
  const label = open ? `完成並蓋章：${name}（按住可以選其他狀態）` : `${name}：${sub[0]}，點一下修改`;
  return `<div class="slot ${fx ? 'fx' : ''}">
    <span class="hap-wrap"><button class="stamp-btn" data-act="${open ? 'habit-stamp' : 'habit-menu'}" data-id="${h.id}" aria-label="${esc(label)}">${mark}${fx ? STAMPER : ''}</button>${open ? hapOverlay() : ''}</span>
    <span class="slot-name">${esc(name)}</span>
    ${sub ? `<span class="slot-sub hand ${sub[1]}">${sub[0]}</span>` : ''}
  </div>`;
}

const STAMPER = '<svg class="stamper" viewBox="0 0 64 92" aria-hidden="true"><g stroke="#36342D" stroke-width="1.5" stroke-linejoin="round"><path d="M32 4c7 0 11.5 4.5 11 10.5-.4 5-4 8-5.6 10.5l-.2 14H26.8l-.2-14c-1.6-2.5-5.2-5.5-5.6-10.5C20.5 8.5 25 4 32 4z" fill="#C99463"/><path d="M10 40c14-.8 30-.8 44 0l1.2 16c-15.4.8-31 .8-46.4 0z" fill="#EBDDB8"/><path d="M8.6 56.6c15.6.7 31.2.7 46.8 0l-.6 6.6c-15 .6-30.6.6-45.6 0z" fill="#5C6B4E"/></g></svg>';

function stampCard(items) {
  if (!items.length) return '<p class="empty">今天沒有排定的小習慣。<button class="linkbtn" data-act="goto" data-tab="plan">去月計畫調整</button></p>';
  return `<section class="stampcard" aria-label="今天的小習慣集章卡">
    <div class="sc-grid">${items.map(stampSlot).join('')}</div>
  </section>`;
}

/** 純興趣：只記今天有做，沒有目標、次數、也不進統計。名稱在設定裡填，沒填就不出現 */
function joyRow() {
  const name = (app.S.settings.joyLabel || '').trim();
  if (!name) return '';
  const p = dayPlanOf(app.today); const on = !!(p && p.joy);
  return `<button class="joy ${on ? 'on' : ''}" data-act="joy-toggle" aria-pressed="${on}"><span>今天有${esc(name)}</span><span class="joy-r">${on ? '✓ 開心就好' : '有的話點一下'}</span></button>`;
}

function backupNudge() {
  const S = app.S; const m = S.meta;
  if (S.habitLogs.length + S.tasks.length <= 5) return '';
  const last = m.lastBackupAt ? m.lastBackupAt.slice(0, 10) : null;
  const days = last ? diffDays(last, app.today) : 999;
  if (days < 14) return '';
  if (m.backupNudgeSnoozeUntil && m.backupNudgeSnoozeUntil > app.today) return '';
  return `<p class="oneline backup-nudge">${last ? `${days} 天沒備份了` : '還沒有備份過'} <button class="linkbtn strong" data-act="backup-now">匯出備份</button><button class="linkbtn muted" data-act="backup-snooze">之後</button></p>`;
}

let fxTimer = null;
/** 蓋章動畫：狀態已經先存好，這裡只是裝飾；可以連續蓋 */
function stampFx(id) {
  app.UI.stampFx = { id, at: Date.now() };
  // 印章碰到紙的那一刻才震（約 150ms）；iPhone 瀏覽器不支援就只有畫面
  setTimeout(() => { try { if (navigator.vibrate) navigator.vibrate(18); } catch (e) { /* 不支援就算了 */ } }, 150);
  clearTimeout(fxTimer);
  fxTimer = setTimeout(() => { app.UI.stampFx = null; if (app.UI.tab === 'today' && !app.UI.sheet) app.render(); }, 780);
}
app.stampFx = (id) => { stampFx(id); flashPose('happy', 1100); };

/* iPhone 上手指點到的是疊在上面的透明開關，換算回底下的印記 */
const stampBtnOf = (el) => { if (!el || !el.closest) return null; const b = el.classList.contains('hap') ? el.previousElementSibling : el; return b.closest('.stamp-btn'); };
/* 按住空白印記約半秒＝打開狀態選單（不用先蓋完整） */
let lp = null; let lpFired = false;
document.addEventListener('pointerdown', (e) => {
  const b = stampBtnOf(e.target);
  if (!b || b.dataset.act !== 'habit-stamp' || e.button !== 0) return;
  lpFired = false;
  lp = { id: b.dataset.id, x: e.clientX, y: e.clientY, t: setTimeout(() => { lpFired = true; lp = null; try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) { /* ignore */ } openSheet('stampMenu', { habitId: b.dataset.id }); }, 480) };
});
const cancelLp = () => { if (lp) { clearTimeout(lp.t); lp = null; } };
document.addEventListener('pointermove', (e) => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) cancelLp(); });
document.addEventListener('pointerup', cancelLp);
document.addEventListener('pointercancel', cancelLp);
document.addEventListener('contextmenu', (e) => { if (stampBtnOf(e.target)) e.preventDefault(); });
document.addEventListener('click', (e) => { if (lpFired && stampBtnOf(e.target)) { e.stopPropagation(); e.preventDefault(); lpFired = false; } }, true);

export const actions = {
  cat() {
    app.UI.catMsg = (app.UI.catMsg + 1) % MSGS.length;
    if (app.UI.catPose) return; // 正在慶祝
    if (actNow === 'nap') { playCat('flip', '喵？！'); return; } // 睡覺被戳：嚇到跳起來
    tapN += 1;
    playCat(TAP_ACTS[tapN % TAP_ACTS.length], MSGS[app.UI.catMsg]);
  },
  /* 點空白印記：直接完成並蓋章 */
  'habit-stamp'(el) {
    const it = habitItemsFor(app.today).find((i) => i.habit.id === el.dataset.id);
    if (!it) return;
    stampFx(it.habit.id);
    flashPose('happy', 1100);
    setHabitLog(it.habit.id, app.today, it.chosen === 'minimum' && hasMinimum(it.version) ? 'minimum' : 'full');
  },
  /* 點已蓋的章：打開精簡狀態選單 */
  'habit-menu'(el) { openSheet('stampMenu', { habitId: el.dataset.id }); },
  'habit-state'(el) { openSheet('habitState', { habitId: el.dataset.id, date: app.today }); },
  'task-done'(el) {
    const t = app.S.tasks.find((x) => x.id === el.dataset.id);
    if (t && t.status !== 'done') flashPose('happy', 1100);
    toggleTaskDone(el.dataset.id);
  },
  'done-toggle'() { app.UI.doneOpen = !app.UI.doneOpen; app.render(); },
  /* 達標後：把今天剩下的放回待辦池（逾期、今天截止的留著） */
  'extra-return'() {
    const today = app.today;
    const ids = app.S.tasks.filter((t) => { const f = taskFlags(t, today); return f.today && !f.overdue && !f.dueToday; }).map((t) => t.id);
    if (!ids.length) return;
    scheduleTasks(ids, null);
    toast(`${ids.length} 件放回待辦池`, { label: '復原', run: () => scheduleTasks(ids, today, { keepOrder: true }) });
  },
  'task-edit'(el) { openSheet('taskEdit', { id: el.dataset.id }); },
  'add-today'(el) { scheduleTasks([el.dataset.id], app.today); },
  'stale-review'() { openSheet('stale'); },
  'joy-toggle'() {
    const on = !((dayPlanOf(app.today) || {}).joy);
    if (on) flashPose('happy', 1100);
    commit((S) => { const p = dayPlanOf(app.today, true); if (on) p.joy = S.settings.joyLabel.trim(); else delete p.joy; touch(p); });
  },
  'week-review'() { openSheet('weekReview', {}); },
  'month-setup'() { openSheet('monthSetup', {}); },
  'backup-snooze'() { commit((S) => { const d = new Date(); d.setDate(d.getDate() + 14); S.meta.backupNudgeSnoozeUntil = d.toISOString().slice(0, 10); }); toast('兩週後再提醒'); },
};

export const changes = {
  'daily-min'(el) { const n = Number(el.value); commit((S) => { S.settings.dailyMin = n >= 0 && n <= 10 ? n : 2; }); },
};
export const forms = {};
