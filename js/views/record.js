import { app, openSheet, logIndex, dayPlanOf, reviewOf, reviewWeek, lastReview } from '../core.js';
import { esc, ICON, helpTip } from '../ui.js';
import { stampMark } from './today.js';
import { labelMonth, monthDays, weekdayISO, addMonths, monthOf, weekDays, labelLong, labelMD } from '../date.js';
import { habitDayState, habitEntry, habitStats, logKey, pct, habitVersionAt } from '../logic.js';

const DETAIL = { full: '完整完成', minimum: '最低版本', missed: '未完成', unrecorded: '未記錄', off: '非排定日', pending: '今天還沒記錄', future: '' };

export const CHOICE = { keep: '保留', shrink: '縮小', drop: '刪掉' };

/** 每週回顧：最上面一張小卡，寫過就顯示自己上次的決定 */
function reviewCard() {
  if (!app.S.habits.length) return '';
  const p = lastReview(); const r = p && p.review;
  const done = !!reviewOf(reviewWeek());
  const text = !r ? '三題，五分鐘以內' : r.choice ? `${labelMD(p.date)} 那週決定：${CHOICE[r.choice]}「${esc(r.habitTitle)}」` : `${labelMD(p.date)} 那週寫過了，沒有要改的`;
  return `<div class="rv"><span class="rv-t"><strong>每週回顧</strong><span class="small">${text}</span></span><button class="linkbtn strong" data-act="week-review">${done ? '看這週的' : '寫回顧'}</button></div>`;
}

function habitsInMonth(ym) {
  const days = monthDays(ym); const first = days[0]; const last = days[days.length - 1];
  const idx = logIndex();
  return app.S.habits.filter((h) => h.startDate <= last && (!h.endDate || h.endDate >= first)
    || days.some((d) => idx.has(logKey(h.id, d))));
}

/** 「全部」模式的日格：已執行數／應做數，不把未記錄說成沒做 */
function aggregateDay(habits, date, idx, today) {
  let due = 0; let exec = 0; let rest = 0; let missed = 0; let any = false;
  for (const h of habits) {
    const st = habitDayState(h, date, idx.get(logKey(h.id, date)), today);
    if (st === 'off' || st === 'future') continue;
    const e = habitEntry(h, date);
    if (!e) continue; // 非排定日額外做的不算進「應做」
    if (e.kind === 'flex' && st !== 'full' && st !== 'minimum' && st !== 'rest') continue;
    any = true;
    if (st === 'rest') { rest++; continue; }
    due++;
    if (st === 'full' || st === 'minimum') exec++;
    if (st === 'missed') missed++;
  }
  return { any, due, exec, rest, missed };
}

export function render() {
  const S = app.S; const U = app.UI; const today = app.today;
  const ym = U.recordMonth || monthOf(today);
  const sel = U.selectedDay && monthOf(U.selectedDay) === ym ? U.selectedDay : (monthOf(today) === ym ? today : monthDays(ym)[0]);
  const habits = habitsInMonth(ym);
  const single = U.recordHabit !== 'all' ? habits.find((h) => h.id === U.recordHabit) : null;
  const shown = single ? [single] : habits;
  const idx = logIndex();
  const days = monthDays(ym);
  const lead = weekdayISO(days[0]) - 1;

  const cells = days.map((d) => {
    const future = d > today;
    let cls = ''; let mark = ''; let label = '';
    if (single) {
      const st = habitDayState(single, d, idx.get(logKey(single.id, d)), today);
      const sched = !!habitEntry(single, d) && habitEntry(single, d).kind === 'fixed';
      cls = st + (sched ? ' sched' : '');
      mark = ['full', 'minimum', 'rest'].includes(st) ? stampMark(st, 30) : '';
      label = DETAIL[st] || (st === 'rest' ? '休息' : '');
    } else if (!future) {
      const a = aggregateDay(shown, d, idx, today);
      if (a.any) {
        cls = 'sched';
        // 貓臉＝排定的都做了；貓掌＝做了一部分；睡貓＝只有休息
        if (a.due && a.exec === a.due) mark = stampMark('full', 30);
        else if (a.exec) mark = stampMark('minimum', 30);
        else if (!a.due && a.rest) mark = stampMark('rest', 30);
        label = a.due ? `完成 ${a.exec} / ${a.due}` : '休息';
      }
    }
    return `<button class="day ${cls} ${d === sel ? 'selected' : ''} ${d === today ? 'is-today' : ''}" data-act="rec-day" data-d="${d}" ${future ? 'disabled' : ''} aria-label="${labelMD(d)} ${label}"><span>${Number(d.slice(8))}</span><span class="mark">${mark}</span></button>`;
  }).join('');

  // 選中日詳情
  const detailRows = habits.map((h) => {
    const log = idx.get(logKey(h.id, sel));
    const st = habitDayState(h, sel, log, today);
    if (st === 'off' && !log) return '';
    if (st === 'future') return '';
    const v = log && log.habitVersionId ? (h.versions || []).find((x) => x.versionId === log.habitVersionId) || habitVersionAt(h, sel) : habitVersionAt(h, sel);
    const word = st === 'rest' ? (log.restType === 'planned' ? '計畫休息' : '臨時休息') : DETAIL[st];
    const desc = st === 'minimum' ? v.minimum.description : st === 'full' ? v.normal.description : '';
    return `<div class="task"><span class="stk-wrap">${['full', 'minimum', 'rest'].includes(st) ? stampMark(st, 26) : '<i class="stk-none"></i>'}</span><div class="text"><strong>${esc(v.title || h.title)}</strong><span class="small">${word}${desc ? ' · ' + esc(desc) : ''}</span></div><button class="subbtn" data-act="rec-edit" data-id="${h.id}" data-d="${sel}">修改</button></div>`;
  }).join('');
  const doneTasks = S.tasks.filter((t) => t.completedDate === sel && t.status === 'done');

  // 回顧
  const range = U.reviewRange === 'week' ? weekDays(today) : days;
  const st = habitStats(shown, range, idx, today);
  const rangeLabel = U.reviewRange === 'week' ? '本週' : labelMonth(ym);
  const tasksDone = S.tasks.filter((t) => t.status === 'done' && t.completedDate && range.includes(t.completedDate)).length;

  return `<div class="pool-head"><h1 class="hand page-title">成長手帳${helpTip('rec', '點日期可以看那天的紀錄，也可以補記或修改。凌晨換日前做的事算前一天。')}</h1></div>
  ${reviewCard()}
  <div class="chips scroll">${[['all', '全部習慣'], ...habits.map((h) => [h.id, h.title])].map(([k, v]) => `<button class="chip ${U.recordHabit === k ? 'active' : ''}" data-act="rec-habit" data-v="${k}" aria-pressed="${U.recordHabit === k}">${esc(v)}</button>`).join('')}</div>
  <div class="sheet cal-sheet">
    <div class="flex cal-head"><button class="iconbtn" data-act="rec-month" data-n="-1" aria-label="上個月">${ICON.left}</button><strong>${labelMonth(ym)}</strong><button class="iconbtn" data-act="rec-month" data-n="1" aria-label="下個月" ${ym >= monthOf(today) ? 'disabled' : ''}>${ICON.right}</button></div>
    <div class="calendar">${['一', '二', '三', '四', '五', '六', '日'].map((d) => `<span class="weekday">${d}</span>`).join('')}${'<div></div>'.repeat(lead)}${cells}</div>
    <div class="legend">${single
      ? `<span>${stampMark('full', 18)}完整</span><span>${stampMark('minimum', 18)}最低版本</span><span>${stampMark('rest', 18)}休息</span>`
      : `<span>${stampMark('full', 18)}都做了</span><span>${stampMark('minimum', 18)}做了一些</span><span>${stampMark('rest', 18)}休息</span>`}</div>
  </div>
  <div class="sheet day-detail">
    <div class="flex"><span class="muted">${labelLong(sel)}</span></div>
    ${detailRows || '<p class="empty">這天沒有排定的習慣。</p>'}
    ${(dayPlanOf(sel) || {}).joy ? `<p class="lines">♪ 這天有${esc(dayPlanOf(sel).joy)}</p>` : ''}
    ${doneTasks.length ? `<p class="small-title">完成的待辦</p>${doneTasks.map((t) => `<p class="lines">✓ ${esc(t.title)}</p>`).join('')}` : ''}
  </div>
  <div class="section-head"><h2>${U.reviewRange === 'week' ? '這週' : '這個月'}的小改變</h2><div class="seg"><button class="${U.reviewRange === 'week' ? 'active' : ''}" data-act="rec-range" data-v="week">週</button><button class="${U.reviewRange === 'month' ? 'active' : ''}" data-act="rec-range" data-v="month">月</button></div></div>
  ${st.due === 0 && st.executed === 0 ? '<p class="empty">尚無紀錄。</p>' : `
  <div class="stats">
    <div><div class="stat">${st.executed}<small> 次</small></div><p class="muted">${st.minimum ? `有做到（${st.minimum} 次是最低版本，也算數）` : '有做到'}</p></div>
    ${S.settings.catEnabled ? '<div class="cat read small" aria-hidden="true"><span class="cat-img"></span></div>' : ''}
  </div>
  <button class="disclosure" data-act="rec-denom" aria-expanded="${U.showDenominator}">看詳細數字</button>
  ${U.showDenominator ? `<div class="notice denom">
    <div class="rates"><span>完整率 <b>${pct(st.fullRate)}</b></span><span>有執行率 <b>${pct(st.execRate)}</b></span></div>
    <p>${rangeLabel}已到期的排定次數 <b>${st.due}</b>（不含計畫休息 ${st.restPlanned} 次、今天還沒記錄的不算）</p>
    <ul><li>完整 ${st.full}</li><li>最低版本 ${st.minimum}</li><li>未完成 ${st.missed}</li><li>臨時休息 ${st.restUnplanned}（留在分母）</li><li>未記錄 ${st.unrecorded}</li>${st.short ? `<li>每週次數未達 ${st.short}</li>` : ''}${st.extra ? `<li>非排定日額外做了 ${st.extra}（不計入）</li>` : ''}</ul>
    <p>完整率＝完整÷排定；有執行率＝（完整＋最低）÷排定。最低版本不算成完整。</p></div>` : ''}`}
  <p class="note">${rangeLabel}完成待辦 ${tasksDone} 件</p>`;
}

export const actions = {
  'rec-day'(el) { app.UI.selectedDay = el.dataset.d; app.render(); },
  'rec-habit'(el) { app.UI.recordHabit = el.dataset.v; app.render(); },
  'rec-month'(el) {
    const cur = app.UI.recordMonth || monthOf(app.today);
    const next = addMonths(cur, Number(el.dataset.n));
    if (next > monthOf(app.today)) return;
    app.UI.recordMonth = next; app.UI.selectedDay = null; app.render();
  },
  'rec-range'(el) { app.UI.reviewRange = el.dataset.v; app.render(); },
  'rec-denom'() { app.UI.showDenominator = !app.UI.showDenominator; app.render(); },
  'rec-edit'(el) { openSheet('habitState', { habitId: el.dataset.id, date: el.dataset.d }); },
};
