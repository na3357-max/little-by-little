import { app, commit, openSheet, addTask, scheduleTasks, archiveTasks, restoreTask, toggleTaskDone } from '../core.js';
import { esc, ICON, toast } from '../ui.js';
import { taskFlags, sortByUrgency } from '../logic.js';
import { taskRow } from './today.js';

const FILTERS = [['all', '全部'], ['today', '已選今天'], ['later', '已排日期'], ['inbox', '待安排']];

const matcher = () => { const q = app.UI.poolSearch.trim().toLowerCase(); return (t) => !q || t.title.toLowerCase().includes(q) || (t.category || '').toLowerCase().includes(q); };

/** 未完成列表（搜尋時只更新這一塊，避免輸入框被重建、手機鍵盤收起） */
function rowsHTML() {
  const U = app.UI; const today = app.today; const match = matcher();
  const filtered = sortByUrgency(app.S.tasks.filter((t) => {
    if (t.status === 'done' || t.status === 'archived' || !match(t)) return false;
    if (U.poolFilter === 'today') return t.scheduledDate === today;
    if (U.poolFilter === 'later') return t.scheduledDate && t.scheduledDate !== today;
    if (U.poolFilter === 'inbox') return !t.scheduledDate;
    return true;
  }), today);
  return filtered.length ? filtered.map((t) => taskRow(t, { pool: true, showSched: true })).join('')
    : `<p class="empty">${U.poolSearch.trim() ? '找不到符合的事情。' : U.poolFilter === 'all' ? '池子是空的，想到什麼就丟進來。' : '這裡目前沒有事情。'}</p>`;
}

export function render() {
  const S = app.S; const U = app.UI; const today = app.today;
  const open = S.tasks.filter((t) => t.status !== 'done' && t.status !== 'archived');
  const match = matcher();
  const closed = S.tasks.filter((t) => (t.status === 'done' || t.status === 'archived') && match(t))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const count = (k) => open.filter((t) => (k === 'today' ? t.scheduledDate === today : k === 'later' ? t.scheduledDate && t.scheduledDate !== today : k === 'inbox' ? !t.scheduledDate : true)).length;
  const overdue = open.filter((t) => taskFlags(t, today).overdue).length;
  const sel = U.poolSel.size;

  return `<div class="date">事情先放在這裡</div>
  <h1>待辦池</h1>
  <form class="form" data-form="pool-add"><input name="title" aria-label="新待辦" placeholder="突然想到什麼要做？" autocomplete="off" enterkeyhint="done"><button type="submit" aria-label="新增待辦">＋</button></form>
  <div class="chips">${FILTERS.map(([k, v]) => `<button class="chip ${U.poolFilter === k ? 'active' : ''}" data-act="pool-filter" data-v="${k}" aria-pressed="${U.poolFilter === k}">${v}<span class="cnt">${count(k)}</span></button>`).join('')}</div>
  <div class="section-head"><h2>未完成事項</h2><div class="head-right">${overdue ? `<span class="tag warn">逾期 ${overdue}</span>` : ''}<button class="iconbtn ${U.poolSearchOpen ? 'on' : ''}" data-act="pool-search-toggle" aria-label="搜尋" aria-pressed="${U.poolSearchOpen}">${ICON.search}</button><button class="subbtn" data-act="pool-multi">${U.poolMulti ? '結束多選' : '多選'}</button></div></div>
  ${U.poolSearchOpen ? `<div class="searchbox"><input type="search" data-input="pool-search" value="${esc(U.poolSearch)}" placeholder="搜尋事情或分類" aria-label="搜尋待辦"></div>` : ''}
  <div class="rows" id="pool-rows">${rowsHTML()}</div>
  ${U.poolMulti ? '' : '<p class="note">勾選代表加入今天，不代表已完成。點事情可以設定分類、估時、截止日和預定處理日。</p>'}
  <button class="disclosure" data-act="pool-closed" aria-expanded="${U.poolShowClosed}">已完成／封存（${closed.length}）</button>
  ${U.poolShowClosed ? `<div class="rows closed">${closed.slice(0, 60).map((t) => `<div class="task done"><div class="text"><strong>${esc(t.title)}</strong><span class="small">${t.status === 'done' ? '已完成' + (t.completedDate ? ' · ' + t.completedDate.slice(5).replace('-', '/') : '') : '已封存'} · ${esc(t.category)}</span></div><button class="subbtn" data-act="pool-restore" data-id="${t.id}">${t.status === 'done' ? '改回未完成' : '還原'}</button></div>`).join('') || '<p class="empty">沒有紀錄。</p>'}</div>` : ''}
  <button class="btn" data-act="goto" data-tab="today" style="margin-top:18px">看看今日安排</button>
  ${U.poolMulti ? `<div class="multibar" role="toolbar" aria-label="多選操作"><span>${sel ? `已選 ${sel} 件` : '點選事情'}</span>
    <button data-act="multi-today" ${sel ? '' : 'disabled'}>加入今天</button><button data-act="multi-date" ${sel ? '' : 'disabled'}>改日期</button><button data-act="multi-done" ${sel ? '' : 'disabled'}>完成</button><button data-act="multi-archive" ${sel ? '' : 'disabled'}>封存</button></div>` : ''}`;
}

const endMulti = () => { app.UI.poolMulti = false; app.UI.poolSel.clear(); };

export const actions = {
  'pool-filter'(el) { app.UI.poolFilter = el.dataset.v; app.render(); },
  'pool-search-toggle'() {
    app.UI.poolSearchOpen = !app.UI.poolSearchOpen; if (!app.UI.poolSearchOpen) app.UI.poolSearch = '';
    app.render(); if (app.UI.poolSearchOpen) document.querySelector('[data-input="pool-search"]').focus();
  },
  'pool-today'(el) {
    const t = app.S.tasks.find((x) => x.id === el.dataset.id);
    if (t.scheduledDate === app.today) {
      if (taskFlags(t, app.today).dueToday) toast('這件今天截止，先退回池裡；記得另外協商或安排。');
      scheduleTasks([t.id], null);
    } else scheduleTasks([t.id], app.today);
  },
  'pool-sel'(el) { const s = app.UI.poolSel; s.has(el.dataset.id) ? s.delete(el.dataset.id) : s.add(el.dataset.id); app.render(); },
  'pool-multi'() { app.UI.poolMulti ? endMulti() : (app.UI.poolMulti = true); app.render(); },
  'pool-closed'() { app.UI.poolShowClosed = !app.UI.poolShowClosed; app.render(); },
  'pool-restore'(el) { restoreTask(el.dataset.id); },
  'multi-today'() { scheduleTasks([...app.UI.poolSel], app.today); toast(`${app.UI.poolSel.size} 件加入今天`); endMulti(); app.render(); },
  'multi-date'() { openSheet('datePick', { ids: [...app.UI.poolSel], after: 'endMulti' }); },
  'multi-done'() { const ids = [...app.UI.poolSel]; for (const id of ids) toggleTaskDone(id); endMulti(); app.render(); toast(`完成 ${ids.length} 件`); },
  'multi-archive'() {
    const ids = [...app.UI.poolSel];
    archiveTasks(ids); endMulti(); app.render();
    toast(`封存 ${ids.length} 件`, { label: '復原', run: () => { for (const id of ids) restoreTask(id); } });
  },
};
export { endMulti };

export const inputs = {
  'pool-search'(el) {
    app.UI.poolSearch = el.value;
    const box = document.getElementById('pool-rows');
    if (box) box.innerHTML = rowsHTML();
  },
};

export const forms = {
  'pool-add'(form) {
    const v = form.title.value.trim();
    if (!v) return;
    addTask(v);
    const n = document.querySelector('[data-form="pool-add"] input');
    if (n) n.focus();
  },
};
