import { app, commit, openSheet, activeGoals, habitsOfGoal, monthNow, touch } from '../core.js';
import { esc, toast, ICON, helpTip } from '../ui.js';
import { labelMonth, addMonths } from '../date.js';
import { scheduleText, targetDays } from '../logic.js';
import { uid } from '../store.js';
import { MAX_GOALS } from '../importer.js';

if (!app.UI.wishSel) app.UI.wishSel = new Set();

/** 習慣只標示「不在進行」的狀態；試行天數等細節放在習慣內頁 */
function habitStatus(h) {
  if (h.status === 'archived') return ['已封存', 'arch'];
  if (h.status === 'maintenance') return ['已畢業', 'grad'];
  if (h.status === 'paused') return ['暫停中', 'pause'];
  if (h.startDate > app.today) return [`${h.startDate.slice(5).replace('-', '/')} 開始`, 'soon'];
  return ['', 'on'];
}

/** 執行方式：「擦完乳液後」＋「閱讀 10 分鐘」 */
export function howText(h) {
  const d = (h.normal && h.normal.description) || h.title;
  if (!h.cue) return d;
  const c = h.cue.trim();
  return (/[後時前]$/.test(c) ? c : c + '後') + d;
}

function habitRow(h) {
  const [st, cls] = habitStatus(h);
  const how = howText(h);
  const sub = [how !== h.title ? esc(how) : '', scheduleText(h.schedule)].filter(Boolean).join(' · ');
  return `<button class="hrow ${cls}" data-act="habit-edit" data-id="${h.id}">
    <span class="hrow-main"><strong>${esc(h.title)}</strong>${sub ? `<span class="small">${sub}</span>` : ''}</span>
    ${st ? `<span class="hstat hand ${cls}">${st}</span>` : ''}
  </button>`;
}

/** 本月累積：連結習慣「完整或最低版本」的實際紀錄天數（同一天只算一次） */
function monthDone(hs, ym) {
  const ids = new Set(hs.map((h) => h.id)); const days = new Set();
  for (const l of app.S.habitLogs) {
    if (ids.has(l.habitId) && l.date.startsWith(ym) && l.date <= app.today && (l.state === 'full' || l.state === 'minimum')) days.add(l.date);
  }
  return days.size;
}

/** 目標進度（月計畫與今天頁共用）：分母用自己訂的天數（例：至少 15 天）；沒寫才用整個月 */
export function goalProgress(g, ym) {
  const [y, m] = ym.split('-').map(Number);
  const len = new Date(y, m, 0).getDate();
  const target = targetDays(g.outcome, len);
  const n = monthDone(habitsOfGoal(g.id), ym);
  const total = target || len;
  return { n, total, hit: !!target && n >= target, percent: Math.min(100, Math.round(n / total * 100)) };
}

const PLUS ='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g filter="url(#pencil)"><use href="#i-plus"/></g></svg>';

export function render() {
  const S = app.S; const U = app.UI; const ym = monthNow();
  const goals = activeGoals(ym);
  const prev = activeGoals(addMonths(ym, -1));
  const drafts = S.aiDrafts.filter((d) => d.status === 'draft');
  const ORDER = { active: 0, paused: 1, maintenance: 2 };
  const live = S.habits.filter((h) => h.status !== 'archived').sort((a, b) => (ORDER[a.status] ?? 0) - (ORDER[b.status] ?? 0));
  const archivedHabits = S.habits.filter((h) => h.status === 'archived').sort((a, b) => (b.endDate || '').localeCompare(a.endDate || ''));
  const q = U.wishSearch.trim().toLowerCase();
  const wishes = S.wishes.filter((w) => (U.showArchivedWishes ? w.status === 'archived' : w.status !== 'archived') && (!q || w.text.toLowerCase().includes(q)));
  const activeWishCount = S.wishes.filter((w) => w.status !== 'archived').length;
  const history = S.goals.filter((g) => g.month < ym || (g.month === ym && ['completed', 'archived', 'continued'].includes(g.status)))
    .sort((a, b) => b.month.localeCompare(a.month));
  const selCount = [...U.wishSel].filter((id) => S.wishes.some((w) => w.id === id && w.status !== 'archived')).length;
  const [yy, mm] = ym.split('-');
  const wishOpen = U.wishOpen || selCount > 0 || !!q;

  const goalCard = (g, i) => {
    const hs = habitsOfGoal(g.id).filter((h) => h.status !== 'archived');
    const { n, total, hit, percent } = goalProgress(g, ym);
    return `<article class="goalcard">
      <div class="gc-top"><span class="gc-no">${i + 1}</span><strong class="gc-title">${esc(g.title)}</strong><button class="iconbtn gc-more" data-act="goal-more" data-id="${g.id}" aria-label="更多：${esc(g.title)}">${ICON.more}</button></div>
      ${g.outcome ? `<p class="gc-line"><span class="gc-k">本月目標</span><span>${esc(g.outcome)}</span></p>` : ''}
      <div class="gc-line"><span class="gc-k">執行方式</span>${hs.length ? `<span class="gc-how">${hs.map((h) => `<button class="linkbtn" data-act="habit-edit" data-id="${h.id}">${esc(howText(h))}</button>`).join('')}</span>` : `<button class="linkbtn strong" data-act="goal-habit" data-id="${g.id}">＋ 加一個小習慣</button>`}</div>
      <div class="gc-progress"><p class="gc-prog"><span class="gc-k">${hit ? '✓ 達到目標了' : '已經做到'}</span><span class="gc-num"><b class="gc-n">${n}</b> 天<span class="gc-of">／${total} 天</span></span></p>
        <span class="gc-bar" role="img" aria-label="本月累積 ${n} 天，共 ${total} 天"><i style="width:${percent}%"></i></span></div>
    </article>`;
  };

  return `<div class="month-head"><h1 class="hand page-title">${CN_MONTH_FULL[Number(mm) - 1]}月</h1><span class="hand thin muted">${yy}</span></div>

  <section class="wishbox ${wishOpen ? 'open' : ''}">
    <div class="wish-bar"><button class="wish-toggle" data-act="wish-toggle" aria-expanded="${wishOpen}"><span class="hand">願望池</span><span class="pad-n">${activeWishCount}</span><svg class="ic caret" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-down"/></svg></button>
      <button class="iconbtn wish-plus" data-act="wish-quick" aria-label="新增願望" aria-expanded="${!!U.wishAdd}">${PLUS}</button></div>
    ${(U.wishAdd || wishOpen) && !U.showArchivedWishes ? '<form class="write-line" data-form="wish-add"><input name="text" placeholder="想慢慢改善的事…" aria-label="新願望" autocomplete="off" enterkeyhint="done"><button type="submit" class="linkbtn strong">放進去</button></form>' : ''}
    ${wishOpen ? `<div class="wish-body">
      ${activeWishCount > 6 || q ? `<div class="searchbox"><input type="search" data-input="wish-search" value="${esc(U.wishSearch)}" placeholder="搜尋願望" aria-label="搜尋願望"></div>` : ''}
      <div class="rows" id="wish-rows">${wishes.length ? wishes.map((w) => `<div class="goalrow">
        ${U.showArchivedWishes ? '' : `<button class="check" data-act="wish-sel" data-id="${w.id}" aria-label="選為候選目標：${esc(w.text)}" aria-pressed="${U.wishSel.has(w.id)}">${U.wishSel.has(w.id) ? '✓' : ''}</button>`}
        <button class="text" data-act="wish-edit" data-id="${w.id}"><span>${esc(w.text)}</span>${w.status === 'selected' ? '<span class="small">曾轉成目標</span>' : ''}</button></div>`).join('') : `<p class="empty">${U.showArchivedWishes ? '沒有封存的願望。' : '還沒有願望。'}</p>`}</div>
      ${selCount ? `<button class="btn" style="margin-top:4px" data-act="month-setup" data-from-wish="1">用選的 ${selCount} 個願望設定目標</button>` : ''}
      <div class="wish-foot"><span></span><button class="linkbtn muted" data-act="wish-archived">${U.showArchivedWishes ? '回到願望池' : '看封存的願望'}</button></div>
    </div>` : ''}
  </section>

  <div class="section-head"><h2>本月目標${helpTip('goal', '每月最多兩個目標。「已經做到」是連結習慣實際蓋章（完整或最低版本）的天數。目標裡寫「至少 15 天」，進度就以 15 天計算；沒寫就用整個月。編輯、結束或延續在右上角「⋯」。')}</h2></div>
  <div class="goals">${goals.map(goalCard).join('')}</div>
  ${goals.length === 0 ? `<button class="goalslot" data-act="month-setup">${PLUS}<span class="hand">設定本月目標</span></button>
    ${prev.length ? '<button class="linkbtn" data-act="month-setup" data-continue="1">延續上個月的目標 →</button>' : ''}`
    : goals.length < MAX_GOALS ? '<button class="linkbtn strong add-goal" data-act="month-setup">＋ 第二個目標</button>' : ''}
  ${drafts.length ? `<div class="section-head"><h2>計畫草稿</h2></div>
    <div class="rows">${drafts.map((d) => `<div class="task"><div class="text"><strong>${esc((d.rawValidatedPlan.goals || []).map((g) => g.title).join('、') || '未命名草稿')}</strong><span class="small">${d.source === 'import' ? '外部 AI 匯入' : '手動建立'} · ${d.createdAt.slice(5, 10).replace('-', '/')}</span></div><button class="linkbtn strong" data-act="draft-open" data-id="${d.id}">審核</button></div>`).join('')}</div>` : ''}

  <div class="section-head"><h2>我的習慣</h2><button class="linkbtn strong" data-act="habit-new">＋ 新增</button></div>
  ${live.filter((h) => h.status === 'active').length > 2 ? '<p class="oneline">同時培養超過 2 個，容易累。可以點進去先暫停一個。</p>' : ''}
  <div class="hlist">${live.length ? live.map((h) => habitRow(h)).join('') : '<p class="empty">還沒有習慣。</p>'}</div>

  <button class="disclosure" data-act="plan-archive" aria-expanded="${!!U.planArchOpen}">已封存（${archivedHabits.length + history.length}）</button>
  ${U.planArchOpen ? `<div class="archbox">
    ${archivedHabits.length ? `<h3 class="pad-h"><span class="hand">封存的習慣</span></h3><div class="hlist">${archivedHabits.map((h) => habitRow(h)).join('')}</div>` : ''}
    ${history.length ? `<h3 class="pad-h"><span class="hand">過去的目標</span></h3><div class="rows">${history.map((g) => `<div class="task"><div class="text"><strong>${esc(g.title)}</strong><span class="small">${labelMonth(g.month)} · ${{ completed: '完成', continued: '已延續', archived: '封存', active: '未結束' }[g.status] || g.status}${g.outcome ? ' · ' + esc(g.outcome) : ''}</span></div></div>`).join('')}</div>` : ''}
    ${!archivedHabits.length && !history.length ? '<p class="empty">還沒有封存的東西。</p>' : ''}
  </div>` : ''}`;
}

const CN_MONTH_FULL = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
export const actions = {
  'month-setup'(el) { openSheet('monthSetup', { fromWish: !!el.dataset.fromWish, continue: !!el.dataset.continue }); },
  'goal-edit'(el) { openSheet('goalEdit', { id: el.dataset.id }); },
  'goal-close'(el) { openSheet('goalClose', { id: el.dataset.id }); },
  'goal-more'(el) { openSheet('goalMore', { id: el.dataset.id }); },
  'goal-habit'(el) { openSheet('habitEdit', { goalId: el.dataset.id, status: 'active' }); },
  'habit-edit'(el) { openSheet('habitEdit', { id: el.dataset.id }); },
  'habit-new'() { openSheet('habitEdit', { goalId: null, status: 'active' }); },
  'draft-open'(el) { openSheet('draftReview', { id: el.dataset.id }); },
  'plan-import'() { openSheet('planImport', {}); },
  'wish-sel'(el) {
    const s = app.UI.wishSel; const id = el.dataset.id;
    if (s.has(id)) s.delete(id);
    else {
      const free = MAX_GOALS - activeGoals(monthNow()).length;
      if (s.size >= Math.max(free, 0)) { toast(free <= 0 ? '本月已經有 2 個目標了。' : `最多再選 ${free} 個，第三個先留在池裡。`); return; }
      s.add(id);
    }
    app.render();
  },
  'wish-edit'(el) { openSheet('wishEdit', { id: el.dataset.id }); },
  'wish-toggle'() { app.UI.wishOpen = !(app.UI.wishOpen || app.UI.wishSel.size > 0); app.render(); },
  'wish-quick'() {
    app.UI.wishAdd = !app.UI.wishAdd; app.render();
    if (app.UI.wishAdd) { const n = document.querySelector('[data-form="wish-add"] input'); if (n) n.focus(); }
  },
  'plan-archive'() { app.UI.planArchOpen = !app.UI.planArchOpen; app.render(); },
  'wish-archived'() { app.UI.showArchivedWishes = !app.UI.showArchivedWishes; app.render(); },
};

export const inputs = {
  'wish-search'(el) {
    // 只更新願望列表，保留輸入框（手機鍵盤不會收起）
    app.UI.wishSearch = el.value;
    const tmp = document.createElement('div'); tmp.innerHTML = render();
    const box = document.getElementById('wish-rows'); const fresh = tmp.querySelector('#wish-rows');
    if (box && fresh) box.innerHTML = fresh.innerHTML;
  },
};

export const forms = {
  'wish-add'(form) {
    const v = form.text.value.trim(); if (!v) return;
    commit((S) => { S.wishes.unshift(touch({ id: uid('w_'), text: v, status: 'active', linkedGoalIds: [] })); });
    toast('已放進願望池');
    const n = document.querySelector('[data-form="wish-add"] input'); if (n) n.focus();
  },
};
