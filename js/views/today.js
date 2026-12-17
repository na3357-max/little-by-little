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
  if (opts.showSched && t.scheduledDate && !(opts.pool && t.scheduledDate === app.today)) meta.push(t.scheduledDate === app.today ? '已排今天' : (t.scheduledDate < app.today ? `原排 ${relLabel(t.scheduledDate, app.today)}` : '排在 ' + relLabel(t.scheduledDate, app.today)));
  const multi = opts.pool && app.UI.poolMulti;
  // 待辦池：左邊方框＝完成（和「今天」一樣），右邊「今天」＝加入今天；兩件事分開
  const checkAct = multi ? 'pool-sel' : opts.pool ? 'pool-done' : 'task-done';
  const checked = multi ? app.UI.poolSel.has(t.id) : done;
  const label = multi ? `選取：${t.title}` : (done ? `取消完成：${t.title}` : `完成：${t.title}`);
  const mins = Number.isFinite(t.estimateMinutes) ? t.estimateMinutes + ' 分' : '待估';
  if (opts.pool) meta.push(mins);
  const onToday = t.scheduledDate === app.today;
  const todayBtn = opts.pool && !multi ? `<button class="today-tog ${onToday ? 'on' : ''}" data-act="pool-today" data-id="${t.id}" aria-pressed="${onToday}" aria-label="${onToday ? '已在今天，點一下退回池裡' : '加入今天'}：${esc(t.title)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${onToday ? '<path class="sunfill" d="M12 8.4c2-.1 3.6 1.5 3.6 3.5 0 2-1.6 3.6-3.6 3.6-2 .1-3.6-1.5-3.6-3.5-.1-2 1.5-3.6 3.6-3.6z"/>' : ''}<g filter="url(#pencil)"><use href="#i-sun"/></g></svg><span>${onToday ? '今天' : '＋今天'}</span></button>` : '';
  return `<div class="task ${done ? 'done' : ''} ${multi ? 'multi' : ''} ${opts.pool ? 'pool-row' : ''} ${opts.pool && onToday ? 'is-today' : ''}">
    <button class="check ${multi ? 'plan' : ''}" data-act="${checkAct}" data-id="${t.id}" aria-label="${esc(label)}" aria-pressed="${checked}">${checked ? '✓' : ''}</button>
    <button class="text" data-act="task-edit" data-id="${t.id}"><strong>${t.importance === 'high' ? '<span class="imp" aria-label="重要">★</span>' : ''}${esc(t.title)}</strong><span class="small">${meta.join(' · ')}</span></button>
    ${opts.pool ? todayBtn : `<span class="minute">${mins}</span>`}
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
  const [, mm, dd] = today.split('-').map(Number);
  const wd = '日一二三四五六'[new Date(today + 'T12:00:00').getDay()];
  return `<section class="daysheet ${cat ? '' : 'nocat'}">
    ${frame(340, 188)}
    <div class="perf" aria-hidden="true"></div>
    <div class="day-row" aria-label="${labelLong(today)}"><span class="day-num hand" aria-hidden="true">${dd}</span><span class="day-meta" aria-hidden="true"><span class="hand">${CN_MONTH[mm - 1]}月</span><span class="hand thin muted">星期${wd}</span></span></div>
    <h1 class="hand greet">${name}</h1>
    <p class="hand thin hello-msg">${esc(cat ? msg : '今天慢慢來就好。')}</p>
    ${cat ? `<button class="cat ${pose} ${app.UI.catPose === 'poke' ? 'poking' : ''} ${app.UI.catPose === 'happy' ? 'hop' : ''}" data-act="cat" aria-label="戳戳黑貓"><span class="cat-img" aria-hidden="true"></span></button>` : ''}
  </section>
  <div class="section-head habits-head"><h2>今天的小習慣</h2><span class="hand thin muted head-note">做一點點也算數</span></div>
  ${stampCard(items, execHabits)}
  <section class="energy-strip ${open ? 'open' : ''}" aria-label="今天的電量與時間">
    <button class="strip" data-act="plan-toggle" aria-expanded="${open}">
      <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g filter="url(#pencil)"><path d="M3.6 8.2c4.8-.3 9.6-.3 14.4 0 .2 2.6.2 5.2 0 7.8-4.8.3-9.6.3-14.4 0-.2-2.6-.2-5.2 0-7.8z M20 10.6c.5 1 .5 2 0 3"/><path class="batt ${energy}" d="M5.6 10.2c1.8-.1 3.5-.1 5.2 0v3.6c-1.7.1-3.4.1-5.2 0z"/></g></svg>
      <span class="es-energy">電量 <b>${ENERGY[energy]}</b></span>
      <span class="es-load">已排 ${load.planned} / ${cap} 分${load.isOver ? ` · <em class="warn">多了 ${load.over} 分</em>` : ''}${load.unknown ? ` · ${load.unknown} 件沒估時間` : ''}</span>
      <svg class="ic caret" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-down"/></svg>
    </button>
    ${load.isOver && !open ? '<button class="linkbtn reduce" data-act="adjust" data-mode="less">幫我減量</button>' : ''}
    ${open ? `<div class="plan-detail">
      <div class="pd-row"><span>今天的電量</span><label class="energy-select"><select data-change="energy-select" aria-label="今天的電量（預設普通）">${Object.entries(ENERGY).map(([k, v]) => `<option value="${k}" ${energy === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <div class="capbar" role="img" aria-label="已安排 ${load.planned} 分，建議上限 ${cap} 分"><span class="cb-fill ${load.isOver ? 'over' : ''}" style="width:${fillPct}%"></span></div>
      ${load.unknown ? `<p class="cap-unknown">${ICON.clock}<span>有 ${load.unknown} 項還沒估時間，<b>沒有算進上面的分鐘數</b>。</span>${unknownTask ? `<button class="subbtn" data-act="task-edit" data-id="${unknownTask.id}">補上時間</button>` : ''}</p>` : ''}
      <div class="pd-row"><span>今日可用空檔</span><label class="inline-num"><input type="number" inputmode="numeric" min="0" max="960" value="${avail}" data-change="avail-input" aria-label="今日可用空檔（分鐘）">分</label></div>
      <div class="pd-row"><span>預留緩衝</span><span>${bufferPct}%（${load.buffer} 分）</span></div>
      <div class="pd-row"><span>建議上限</span><span>${cap} 分</span></div>
      <p class="tiny">建議上限＝可用空檔扣掉緩衝，是「最多排到這裡」，不是一定要排滿。預設平日 ${S.settings.weekdayMinutes} 分、假日 ${S.settings.weekendMinutes} 分，緩衝比例可在設定裡改。</p>
      ${overridden ? `<button class="subbtn" data-act="avail-reset">今天改回預設 ${defaultMinutes(today)} 分</button>` : ''}
      ${load.isOver ? `<div class="notice overflow"><p>今天排得比建議多，選一種方式減輕：</p><div class="row-btns three"><button class="chip" data-act="adjust" data-mode="later">延後</button><button class="chip" data-act="adjust" data-mode="less">減量</button><button class="chip" data-act="adjust" data-mode="split">拆解</button></div></div>` : ''}
    </div>` : ''}
  </section>
  ${stale.length ? `<div class="notice"><p>之前安排、還沒完成的有 ${stale.length} 件，沒有自動搬到今天。</p><div class="row-btns"><button class="subbtn" data-act="stale-review">看看要怎麼安排</button></div></div>` : ''}
  ${overdueOther.length ? `<div class="notice overflow"><p>有 ${overdueOther.length} 件已經過了截止日，還在待辦池裡。</p><div class="row-btns"><button class="subbtn" data-act="goto" data-tab="pool">去待辦池看看</button></div></div>` : ''}
  <div class="section-head"><h2>今日待辦</h2><button class="linkbtn" data-act="goto" data-tab="pool">從待辦池挑</button></div>
  <div class="rows">${todays.length ? todays.map((t) => taskRow(t)).join('') : '<p class="empty">還沒有安排今天的事。</p>'}</div>
  ${suggest}
  <form class="form" data-form="quick-add"><input name="title" aria-label="快速新增待辦" placeholder="突然想到什麼要做？" autocomplete="off" enterkeyhint="done"><button type="submit" aria-label="新增待辦">＋</button></form>
  <p class="note">新事情會先放進待辦池，不會變成今天必做。沒完成的事可以重新安排，不用把明天塞滿。</p>
  ${showSetup ? `<p class="goal-line"><span class="hand thin">${labelMonthShort(ym)}還沒有小目標</span><button class="linkbtn" data-act="month-setup">去看看</button><button class="linkbtn muted" data-act="month-dismiss">這個月先不用</button></p>` : ''}
  ${backupNudge()}`;
}

const CN_MONTH = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

/** 鉛筆外框：依寬高畫一個不太方正的框（寬度用 viewBox 拉伸，高度照實際） */
export function frame(w, h, cls = '') {
  const a = (w - 8), b = (h - 8); const f = (n) => n.toFixed(1);
  const d = `M4 4c${f(a * .33)} -1.8 ${f(a * .66)} -1.4 ${f(a)} .6 1.4 ${f(b * .33)} 1 ${f(b * .66)} -.6 ${f(b - .6)} ${f(-a * .33)} 1.8 ${f(-a * .66)} 1.4 ${f(-(a - .6))} -.6C3.2 ${f(h * .66)} 3 ${f(h * .33)} 4 4z`;
  return `<svg class="pframe ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><g filter="url(#pencil)"><path d="${d}" vector-effect="non-scaling-stroke"/></g></svg>`;
}

/** 印記角度：同一個習慣、同一天固定，不會每次重畫就換位置 */
function stampRot(id, date) { let x = 0; for (const c of id + date) x = (x * 31 + c.charCodeAt(0)) | 0; return (Math.abs(x) % 19) - 9; }

const SUB = { full: ['完成了', 'ok'], minimum: ['最低版本也算', 'min'], rest: ['今天休息', 'rest'], missed: ['這次沒做到', 'miss'] };

function stampSlot(it, small) {
  const h = it.habit; const v = it.version; const st = habitState(it);
  const name = v.title || h.title;
  const fx = app.UI.stampFx && app.UI.stampFx.id === h.id && Date.now() - app.UI.stampFx.at < 750;
  const rot = stampRot(h.id, app.today);
  const ring = small ? 64 : 80;
  let mark;
  if (st === 'full') mark = `<span class="imp ink g ${fx ? 'press' : ''}" style="--r:${rot}deg;width:${ring + 4}px;height:${ring + 4}px"><svg class="ring" viewBox="0 0 80 80"><use href="#ring"/></svg><span class="sc-cat face"></span></span>`;
  else if (st === 'minimum') mark = `<span class="imp ink y ${fx ? 'press' : ''}" style="--r:${rot}deg;width:${ring - 10}px;height:${ring - 10}px"><svg viewBox="0 0 40 40" style="width:72%;height:72%"><use href="#paw"/></svg></span>`;
  else if (st === 'rest') mark = `<span class="imp ink k ${fx ? 'press' : ''}" style="--r:${rot}deg;width:${ring + 4}px;height:${ring + 4}px"><svg class="ring dashed" viewBox="0 0 80 80"><use href="#dash"/></svg><span class="sc-cat sleep"></span></span>`;
  else mark = `<svg class="slot-ring ${st === 'missed' ? 'miss' : ''}" viewBox="0 0 80 80" style="width:${ring}px;height:${ring}px" aria-hidden="true"><g filter="url(#pencil)"><use href="#dash"/></g></svg>`;
  const sub = SUB[st];
  const meta = it.chosen === 'minimum' ? '今天做最低版本' : [v.cue, Number.isFinite(it.minutes) ? it.minutes + ' 分' : ''].filter(Boolean).join(' · ');
  const open = st === 'none';
  const label = open ? `蓋章：${name}` : `${name}：${sub[0]}，點一下可以修改`;
  return `<div class="slot">
    <button class="stamp-btn" data-act="${open ? 'habit-stamp' : 'habit-pick'}" data-id="${h.id}" aria-label="${esc(label)}" style="width:${ring + 12}px;height:${ring + 12}px">${mark}${fx ? STAMPER : ''}</button>
    <span class="slot-name">${esc(name)}</span>
    <span class="slot-sub ${sub ? 'hand ' + sub[1] : ''}">${esc(sub ? sub[0] : meta)}</span>
  </div>`;
}

const STAMPER = '<svg class="stamper" viewBox="0 0 64 92" aria-hidden="true"><g filter="url(#pencil)" stroke="#36342D" stroke-width="1.5" stroke-linejoin="round"><path d="M32 4c7 0 11.5 4.5 11 10.5-.4 5-4 8-5.6 10.5l-.2 14H26.8l-.2-14c-1.6-2.5-5.2-5.5-5.6-10.5C20.5 8.5 25 4 32 4z" fill="#C99463"/><path d="M10 40c14-.8 30-.8 44 0l1.2 16c-15.4.8-31 .8-46.4 0z" fill="#EBDDB8"/><path d="M8.6 56.6c15.6.7 31.2.7 46.8 0l-.6 6.6c-15 .6-30.6.6-45.6 0z" fill="#5C6B4E"/></g></svg>';

function stampCard(items, exec) {
  if (!items.length) {
    return `<section class="stampcard empty-card"><p class="hand thin">今天沒有排定的小習慣。</p><button class="linkbtn" data-act="goto" data-tab="plan">去「月計畫」新增或調整</button></section>`;
  }
  const small = items.length > 4;
  const cols = small ? 3 : 2;
  const rows = Math.ceil(items.length / cols);
  const H = 52 + rows * (small ? 132 : 156) + 60;
  const pick = app.UI.stampBar && items.find((i) => i.habit.id === app.UI.stampBar);
  let bar;
  if (pick) {
    const st = habitState(pick); const nm = esc(pick.version.title || pick.habit.title);
    const tag = st === 'rest' ? '休息了' : st === 'missed' ? '記下了' : st === 'none' ? '' : '蓋好了';
    bar = `<span class="bar-text">${tag ? tag + '：' : ''}${nm}</span>
      ${st !== 'minimum' ? `<button class="linkbtn" data-act="habit-set" data-id="${pick.habit.id}" data-v="minimum">最低版本</button>` : `<button class="linkbtn" data-act="habit-set" data-id="${pick.habit.id}" data-v="full">完整</button>`}
      ${st !== 'rest' ? `<button class="linkbtn" data-act="habit-set" data-id="${pick.habit.id}" data-v="rest">休息</button>` : ''}
      <button class="linkbtn strong" data-act="habit-set" data-id="${pick.habit.id}" data-v="clear">復原</button>
      <button class="iconbtn" data-act="habit-state" data-id="${pick.habit.id}" aria-label="更多選項">${ICON.more}</button>`;
  } else {
    bar = '<span class="hand thin muted">點空白的印記，就蓋上去。</span>';
  }
  return `<section class="stampcard" style="height:${H}px" aria-label="今天的小習慣集章卡">
    ${frame(340, H)}
    <div class="sc-head">今天蓋了 <b class="hand">${exec}</b> 個章</div>
    <div class="sc-grid c${cols}">${items.map((it) => stampSlot(it, small)).join('')}</div>
    <div class="sc-bar">${bar}</div>
  </section>`;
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

let fxTimer = null;
function stampFx(id) {
  app.UI.stampFx = { id, at: Date.now() };
  app.UI.stampBar = id;
  try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* 不支援就算了 */ }
  clearTimeout(fxTimer);
  fxTimer = setTimeout(() => { app.UI.stampFx = null; if (app.UI.tab === 'today' && !app.UI.sheet) app.render(); }, 780);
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
  /* 集章卡：點空白印記蓋章（疲累時預設最低版本）。狀態立刻存，動畫只是裝飾，可以連續蓋 */
  'habit-stamp'(el) {
    const it = habitItemsFor(app.today).find((i) => i.habit.id === el.dataset.id);
    if (!it) return;
    stampFx(it.habit.id);
    flashPose('happy', 1100);
    setHabitLog(it.habit.id, app.today, it.chosen === 'minimum' ? 'minimum' : 'full');
  },
  'habit-pick'(el) { app.UI.stampBar = el.dataset.id; app.render(); },
  'habit-set'(el) {
    const id = el.dataset.id; const v = el.dataset.v;
    if (v === 'clear') { app.UI.stampBar = null; setHabitLog(id, app.today, null); return; }
    stampFx(id);
    setHabitLog(id, app.today, v, v === 'rest' ? 'unplanned' : null);
  },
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
