import { app, commit, openSheet, addTask, scheduleTasks, archiveTasks, restoreTask, toggleTaskDone, deleteTasks, reorderTasks } from '../core.js';
import { esc, ICON, toast, askConfirm, helpTip, buzz } from '../ui.js';
import { taskFlags, poolOrder, doneOn } from '../logic.js';
import { taskRow } from './today.js';

const FOLD = 5;
const FILTERS =[['all', '全部'], ['today', '已選今天'], ['later', '已排日期'], ['inbox', '待安排']];

const matcher = () => { const q = app.UI.poolSearch.trim().toLowerCase(); return (t) => !q || t.title.toLowerCase().includes(q) || (t.category || '').toLowerCase().includes(q); };

/* 記事本分成三段：今天要做／排在之後／還沒安排。篩選只是決定顯示哪幾段 */
const GROUPS = [
  ['today', '今天要做', '', (t, d) => t.scheduledDate === d],
  ['later', '排在之後', '', (t, d) => t.scheduledDate && t.scheduledDate !== d],
  ['inbox', '還沒安排', '', (t) => !t.scheduledDate],
];

/** 未完成列表（搜尋時只更新這一塊，避免輸入框被重建、手機鍵盤收起） */
function rowsHTML() {
  const U = app.UI; const today = app.today; const match = matcher();
  const open = app.S.tasks.filter((t) => t.status !== 'done' && t.status !== 'archived' && match(t));
  const row = (t, drag) => U.poolMulti ? taskRow(t, { pool: true, showSched: true })
    : `<div class="swipe" data-swipe="${t.id}" data-sort="${t.id}"><div class="swipe-bg"><button class="swipe-del" data-act="pool-del" data-id="${t.id}" tabindex="-1" aria-label="刪除：${esc(t.title)}">${ICON.trash}<span>刪除</span></button></div>${taskRow(t, { pool: true, showSched: true, drag, fresh: (U.poolNew || [])[0] === t.id })}</div>`;
  // 剛寫下的排在最上面，馬上看得到（拖曳過後就照拖好的順序）
  const freshFirst = (list) => { const ids = U.poolNew || []; return ids.length ? [...ids.map((id) => list.find((t) => t.id === id)).filter(Boolean), ...list.filter((t) => !ids.includes(t.id))] : list; };
  const parts = GROUPS.filter(([k]) => U.poolFilter === 'all' || U.poolFilter === k).map(([k, name, hint, test]) => {
    const sorted = poolOrder(open.filter((t) => test(t, today)), today); const list = k === 'today' ? sorted : freshFirst(sorted); // 今天這段要和今天頁同順序
    if (!list.length && U.poolFilter === 'all') return '';
    // 一次看到太多會不知道從哪開始：「全部」裡還沒安排的先露出 5 件（搜尋、多選、單看這段時全部列出）
    const fold = k === 'inbox' && U.poolFilter === 'all' && !U.poolMulti && !U.poolSearch.trim() && list.length > FOLD;
    const shown = fold && !U.poolMore ? list.slice(0, FOLD) : list;
    const min = app.S.settings.dailyMin;
    const doneN = k === 'today' ? app.S.tasks.filter((t) => doneOn(t, today)).length : 0;
    const note = k !== 'today' || !(min > 0) || !list.length || U.poolSearch.trim() ? '' : doneN >= min ? '✓ 今天達標了，剩下的有餘力再做。' : list.length + doneN >= min ? `今天的 ${min} 件已經夠了，再加的算有餘力。` : '';
    return `<section class="pad-group g-${k}">
      <h3 class="pad-h"><span class="hand">${name}</span><span class="pad-n">${list.length}</span></h3>
      ${note ? `<p class="pad-enough">${note}</p>` : ''}
      <div class="rows">${shown.length ? shown.map((t) => row(t, k !== 'today')).join('') : '<p class="empty">這裡目前沒有事情。</p>'}</div>
      ${fold ? `<button class="disclosure small-dis" data-act="pool-more" aria-expanded="${!!U.poolMore}">${U.poolMore ? '收起來' : `還有 ${list.length - FOLD} 件`}</button>` : ''}
      ${hint && list.length && !U.poolMulti ? `<p class="pad-hint">${hint}</p>` : ''}
    </section>`;
  }).join('');
  return parts || `<p class="empty pad-empty">${U.poolSearch.trim() ? '找不到符合的事情。' : '池子是空的，想到什麼就寫下來。'}</p>`;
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

  const last = (U.poolNew || []).map((id) => S.tasks.find((t) => t.id === id)).find(Boolean);
  return `<div class="pool-head"><h1 class="hand page-title">待辦池${helpTip('pool', '左邊圓圈＝做完了；右邊「＋今天」＝排進今天。往左滑露出刪除，按住 ≡ 可以調整優先順序；今天要先做哪件，到今天頁調整。')}</h1></div>
  <form class="write-big" data-form="pool-add"><input name="title" aria-label="新待辦" placeholder="想到什麼，先寫下來" autocomplete="off" enterkeyhint="done"><button type="submit" aria-label="放進待辦池"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g><use href="#i-plus"/></g></svg></button></form>
  <p class="write-ok" role="status">${last ? `✓ 已放進「${esc(last.title)}」` : ''}</p>
  <div class="tabs-line" role="group" aria-label="篩選">${FILTERS.map(([k, v]) => `<button class="tabw ${U.poolFilter === k ? 'active' : ''}" data-act="pool-filter" data-v="${k}" aria-pressed="${U.poolFilter === k}">${v}<span class="cnt">${count(k)}</span></button>`).join('')}</div>
  <div class="pool-tools">${overdue ? `<span class="warn-note">有 ${overdue} 件逾期</span>` : '<span></span>'}<div class="head-right"><button class="iconbtn ${U.poolSearchOpen ? 'on' : ''}" data-act="pool-search-toggle" aria-label="搜尋" aria-pressed="${U.poolSearchOpen}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g filter="url(#pencil)"><use href="#i-search"/></g></svg></button><button class="linkbtn" data-act="pool-multi">${U.poolMulti ? '結束多選' : '多選'}</button></div></div>
  ${U.poolSearchOpen ? `<div class="searchbox"><input type="search" data-input="pool-search" value="${esc(U.poolSearch)}" placeholder="搜尋事情或分類" aria-label="搜尋待辦"></div>` : ''}
  <div class="notepad">
    <div id="pool-rows">${rowsHTML()}</div>
  </div>
  <button class="disclosure" data-act="pool-closed" aria-expanded="${U.poolShowClosed}">已完成／封存（${closed.length}）</button>
  ${U.poolShowClosed ? `<div class="rows closed">${closed.slice(0, 60).map((t) => `<div class="task done"><div class="text"><strong>${esc(t.title)}</strong><span class="small">${t.status === 'done' ? '已完成' + (t.completedDate ? ' · ' + t.completedDate.slice(5).replace('-', '/') : '') : '已封存'}${t.category && t.category !== '未分類' ? ' · ' + esc(t.category) : ''}</span></div><button class="linkbtn" data-act="pool-restore" data-id="${t.id}">${t.status === 'done' ? '改回未完成' : '還原'}</button></div>`).join('') || '<p class="empty">沒有紀錄。</p>'}</div>` : ''}
  <button class="linkbtn back-today" data-act="goto" data-tab="today">回到今天 →</button>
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
  'pool-done'(el) {
    const id = el.dataset.id; const t = app.S.tasks.find((x) => x.id === id); if (!t) return;
    toggleTaskDone(id);
    const nm = t.title.length > 12 ? t.title.slice(0, 12) + '…' : t.title;
    toast(`做完了「${nm}」，移到已完成`, { label: '復原', run: () => toggleTaskDone(id) });
  },
  'pool-del'(el) { confirmDelete(el.dataset.id); },
  'pool-sel'(el) { const s = app.UI.poolSel; s.has(el.dataset.id) ? s.delete(el.dataset.id) : s.add(el.dataset.id); app.render(); },
  'pool-multi'() { app.UI.poolMulti ? endMulti() : (app.UI.poolMulti = true); app.render(); },
  'pool-more'() { app.UI.poolMore = !app.UI.poolMore; app.render(); },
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

/* ---------- 左滑露出刪除（只在待辦池、非多選時） ----------
   往左滑：右邊露出垃圾桶，滑動本身不會刪除。點垃圾桶 → 確認視窗（顯示事情名稱）→ 確認才刪。
   點其他地方或往右滑回去就收起。垂直捲動不受影響（touch-action: pan-y），拖曳 ≡ 不會觸發。 */
const REVEAL = 76;
let openBox = null;
function closeOpen(anim = true) {
  if (!openBox) return;
  const row = openBox.querySelector('.task');
  if (row) { row.style.transition = anim && !reduced() ? 'transform .18s ease' : 'none'; row.style.transform = ''; }
  openBox.classList.remove('open', 'swiping');
  const del = openBox.querySelector('.swipe-del'); if (del) del.tabIndex = -1;
  openBox = null;
}

let sw = null; // { box, row, x0, y0, dx, base, mode: 'wait'|'h'|'v' }
let swallowClick = false;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || sw || dg) return;
  const t = e.target;
  if (openBox && !(t.closest && (t.closest('.swipe-del') || t.closest('#confirm')))) {
    // 點其他地方＝收起；點在已打開的那一列上，這次點擊不算
    if (openBox.contains(t)) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 350); }
    closeOpen();
    return;
  }
  if (t.closest && (t.closest('.drag-handle') || t.closest('.swipe-del'))) return;
  const box = t.closest && t.closest('.swipe');
  if (!box) return;
  sw = { box, row: box.querySelector('.task'), x0: e.clientX, y0: e.clientY, dx: 0, mode: 'wait', id: e.pointerId };
});
document.addEventListener('pointermove', (e) => {
  if (!sw || e.pointerId !== sw.id) return;
  const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0;
  if (sw.mode === 'wait') {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    sw.mode = dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
    if (sw.mode === 'h') { sw.row.style.transition = 'none'; sw.box.classList.add('swiping'); try { sw.box.setPointerCapture(e.pointerId); } catch (_) { /* 舊瀏覽器 */ } }
  }
  if (sw.mode !== 'h') return;
  // 超過露出寬度後變得很難拉（像橡皮筋），不會一路滑掉
  const raw = Math.min(0, dx);
  sw.dx = raw < -REVEAL ? -REVEAL + (raw + REVEAL) * 0.25 : raw;
  sw.row.style.transform = `translateX(${sw.dx}px)`;
});
function endSwipe(e) {
  if (!sw || (e && e.pointerId !== sw.id)) return;
  const s = sw; sw = null;
  if (s.mode === 'wait') return;
  swallowClick = true; setTimeout(() => { swallowClick = false; }, 350);
  if (s.mode !== 'h') return;
  s.row.style.transition = reduced() ? 'none' : 'transform .18s ease';
  if (s.dx < -REVEAL / 2) {
    s.row.style.transform = `translateX(${-REVEAL}px)`;
    s.box.classList.add('open'); openBox = s.box;
    const del = s.box.querySelector('.swipe-del'); if (del) del.tabIndex = 0;
  } else {
    s.row.style.transform = '';
    s.box.classList.remove('swiping');
  }
}
document.addEventListener('pointerup', endSwipe);
document.addEventListener('pointercancel', endSwipe);
// 滑動後放開不要被當成「點一下」（避免誤開編輯或誤勾今天）
document.addEventListener('click', (e) => { if (swallowClick && e.target.closest && e.target.closest('.swipe') && !e.target.closest('.swipe-del')) { e.stopPropagation(); e.preventDefault(); swallowClick = false; } }, true);
document.addEventListener('scroll', () => { if (openBox && document.getElementById('confirm').hidden) closeOpen(); }, { passive: true });

async function confirmDelete(id) {
  const t = app.S.tasks.find((x) => x.id === id); if (!t) return;
  const ok = await askConfirm(`刪除「${t.title}」？`, { ok: '確認刪除', cancel: '取消', danger: true });
  if (!ok) { closeOpen(); return; }
  openBox = null;
  deleteTasks([id]);
  app.UI.poolSel.delete(id);
  toast('已刪除');
}

/* ---------- 拖曳排序（待辦池和今天頁共用，每列帶 data-sort）：按住右側 ≡ 上下拖；放開就存（鍵盤：在 ≡ 上按上下鍵） ---------- */
let dg = null; // { box, list, y0, id }
const rowsBoxes = (list) => [...list.querySelectorAll(':scope > [data-sort]')];
const saveOrder = (list) => { app.UI.poolNew = []; reorderTasks(rowsBoxes(list).map((b) => b.dataset.sort)); };

const still = () => reduced() || document.body.classList.contains('reduce-motion');
const SPRING = 'cubic-bezier(.2, 1.35, .4, 1)';
/** 從目前的位移滑回定位 */
function glide(el, from, ms, easing) {
  if (still() || !el || !el.animate || Math.abs(from) < 1) return;
  el.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(0)' }], { duration: ms, easing });
}
/** 這次交換會不會跨過達標線（今天頁的 cut-N：線在第 N 列下面） */
function crossesLine(down) {
  const m = /cut-(\d+)/.exec(dg.list.className); if (!m) return false;
  const i = rowsBoxes(dg.list).indexOf(dg.box);
  return down ? i === m[1] - 1 : i === Number(m[1]);
}
/** 和旁邊那列交換：只搬旁邊的列，被拖的列留在原處，手指才不會脫手 */
function swap(sib, down, heavy) {
  const top = dg.box.offsetTop, was = sib.offsetTop;
  dg.list.insertBefore(sib, down ? dg.box : dg.box.nextSibling);
  const shift = dg.box.offsetTop - top;
  dg.y0 += shift; dg.vis -= shift; dg.moved = true;
  glide(sib, was - sib.offsetTop, 200, 'cubic-bezier(.2, .8, .3, 1)');
  buzz(heavy ? 16 : 6);
  if (heavy && !still()) {
    const line = rowsBoxes(dg.list)[/cut-(\d+)/.exec(dg.list.className)[1] - 1];
    try { line.animate([{ transform: 'none' }, { transform: 'scaleY(3)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out', pseudoElement: '::before' }); } catch (_) { /* 舊瀏覽器 */ }
  }
}
/** 阻力：剛離開格子時黏住、越推越快；上下沒有列可換時像橡皮筋拉不動 */
function resist(dy) {
  const sib = dy > 0 ? dg.box.nextElementSibling : dg.box.previousElementSibling;
  const s = Math.sign(dy), d = Math.abs(dy);
  if (!sib || !sib.dataset.sort) return s * 34 * (1 - Math.exp(-d / 90));
  const h = sib.offsetHeight;
  return s * h * Math.pow(Math.min(1, d / h), 1.9);
}
function follow() {
  // 手指移得快時一次跨好幾列；跨過達標線要多推一點
  for (let guard = 0; guard < 50; guard++) {
    const dy = dg.y - dg.y0, down = dy > 0;
    const sib = down ? dg.box.nextElementSibling : dg.box.previousElementSibling;
    if (!sib || !sib.dataset.sort) break;
    const heavy = crossesLine(down);
    if (Math.abs(dy) <= sib.offsetHeight * (heavy ? .82 : .6)) break;
    swap(sib, down, heavy);
  }
  if (still()) { dg.vis = dg.y - dg.y0; dg.box.style.transform = `translateY(${dg.vis}px)`; }
}
/** 每一格畫面往目標追一點，換格時就會「喀」地彈進去 */
function settle(ms) {
  if (still()) return;
  const to = resist(dg.y - dg.y0);
  dg.vis += (to - dg.vis) * (1 - Math.exp(-ms / 38));
  dg.box.style.transform = `translateY(${dg.vis.toFixed(2)}px)`;
}
/** 停在上下邊緣時持續捲動，越靠邊越快（手指不動也會捲） */
function edgeScroll(now) {
  if (!dg) return;
  settle(Math.min(50, now - (dg.last || now - 16))); dg.last = now;
  const top = 80, bottom = innerHeight - 150;
  const s = dg.y < top ? -Math.min(12, (top - dg.y) / 6) : dg.y > bottom ? Math.min(12, (dg.y - bottom) / 6) : 0;
  if (s) { const before = scrollY; scrollBy(0, s); if (scrollY !== before) { dg.y0 -= scrollY - before; follow(); } }
  dg.raf = requestAnimationFrame(edgeScroll);
}

document.addEventListener('pointerdown', (e) => {
  const h = e.target.closest && e.target.closest('.drag-handle');
  if (!h || e.button !== 0 || dg) return;
  const box = h.closest('[data-sort]'); if (!box) return;
  e.preventDefault();
  dg = { box, list: box.parentElement, y0: e.clientY, y: e.clientY, id: e.pointerId, moved: false, vis: 0 };
  box.classList.add('dragging'); dg.list.classList.add('sorting');
  buzz(12);
  try { h.setPointerCapture(e.pointerId); } catch (_) { /* 舊瀏覽器 */ }
  dg.raf = requestAnimationFrame(edgeScroll);
});
document.addEventListener('pointermove', (e) => {
  if (!dg || e.pointerId !== dg.id) return;
  e.preventDefault();
  dg.y = e.clientY; follow();
}, { passive: false });
function endDrag(e) {
  if (!dg || (e && e.pointerId !== dg.id)) return;
  const d = dg; dg = null; cancelAnimationFrame(d.raf);
  d.box.style.transform = ''; d.box.classList.remove('dragging'); d.list.classList.remove('sorting');
  if (d.moved) saveOrder(d.list); // 先存好，下面只是放下的動畫
  const box = d.moved ? document.querySelector(`[data-sort="${d.box.dataset.sort}"]`) : d.box;
  if (!box) return;
  glide(box, d.vis, 280, SPRING);
  if (d.moved) { buzz(10); box.classList.add('dropped'); setTimeout(() => box.classList.remove('dropped'), 500); }
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);
document.addEventListener('keydown', (e) => {
  const h = e.target.closest && e.target.closest('.drag-handle');
  if (!h || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const box = h.closest('[data-sort]'), list = box.parentElement;
  const sib = e.key === 'ArrowUp' ? box.previousElementSibling : box.nextElementSibling;
  if (!sib || !sib.dataset.sort) return;
  e.key === 'ArrowUp' ? list.insertBefore(box, sib) : list.insertBefore(sib, box);
  const id = box.dataset.sort; saveOrder(list);
  const again = document.querySelector(`.drag-handle[data-drag="${id}"]`); if (again) again.focus();
});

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
    const t = addTask(v);
    app.UI.poolNew = [t.id, ...(app.UI.poolNew || [])];
    app.render();
    const n = document.querySelector('[data-form="pool-add"] input');
    if (n) n.focus();
  },
};
