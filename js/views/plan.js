import { app, commit, openSheet, activeGoals, habitsOfGoal, monthNow, touch } from '../core.js';
import { esc, toast } from '../ui.js';
import { frame } from './today.js';

const mins = (m) => (Number.isFinite(m) ? m + ' 分' : '待估');
import { labelMonth, labelMonthShort, addMonths, diffDays } from '../date.js';
import { scheduleText } from '../logic.js';
import { uid } from '../store.js';
import { MAX_GOALS } from '../importer.js';

if (!app.UI.wishSel) app.UI.wishSel = new Set();

/** 習慣狀態文字：試行第幾天／進行中／暫停中／已畢業／幾月幾日開始 */
function habitStatus(h) {
  const d = h.startDate ? diffDays(h.startDate, app.today) : null;
  if (h.status === 'archived') return ['已封存', 'arch'];
  if (h.status === 'maintenance') return ['已畢業', 'grad'];
  if (h.status === 'paused') return ['暫停中', 'pause'];
  if (h.startDate > app.today) return [`${h.startDate.slice(5).replace('-', '/')} 開始`, 'soon'];
  if (d != null && h.trialDays && d < h.trialDays) return [`試行 ${d + 1}/${h.trialDays} 天`, 'trial'];
  return ['培養中', 'on'];
}

function habitRow(h, goalName) {
  const [st, cls] = habitStatus(h);
  const sub = [h.cue ? esc(h.cue) + ' → ' + esc(h.normal.description) : (h.normal.description !== h.title ? esc(h.normal.description) : ''), scheduleText(h.schedule), mins(h.normal.minutes)].filter(Boolean).join(' · ');
  return `<button class="hrow ${cls}" data-act="habit-edit" data-id="${h.id}">
    <span class="hrow-main"><strong>${esc(h.title)}</strong><span class="small">${sub}</span>${goalName ? `<span class="small goal-of">屬於目標：${esc(goalName)}</span>` : ''}</span>
    <span class="hstat hand ${cls}">${st}</span>
  </button>`;
}

export function render() {
  const S = app.S; const U = app.UI; const ym = monthNow();
  const goals = activeGoals(ym);
  const prev = activeGoals(addMonths(ym, -1));
  const drafts = S.aiDrafts.filter((d) => d.status === 'draft');
  const goalName = new Map(); for (const g of goals) for (const h of habitsOfGoal(g.id)) goalName.set(h.id, g.title);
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
    return `<article class="goalcard">
      ${frame(340, 150)}
      <div class="gc-top"><span class="gc-no hand">${i + 1}</span><strong class="gc-title">${esc(g.title)}</strong></div>
      <p class="gc-out"><span class="muted">小成果</span>${esc(g.outcome || '還沒寫')}</p>
      <p class="gc-habits">${hs.length ? hs.map((h) => `<button class="linkbtn" data-act="habit-edit" data-id="${h.id}">${esc(h.title)}</button>`).join('<span class="sep">、</span>') : '<span class="muted">還沒有連結習慣</span>'}</p>
      <div class="gc-act"><button class="linkbtn" data-act="goal-edit" data-id="${g.id}">編輯</button><button class="linkbtn" data-act="goal-close" data-id="${g.id}">結束／延續</button></div>
    </article>`;
  };
  const emptySlot = (i) => `<button class="goalslot" data-act="month-setup"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g filter="url(#pencil)"><use href="#i-plus"/></g></svg><span><span class="hand">第 ${i + 1} 個目標</span><span class="small">${i === 0 ? '從願望池挑一個，或自己寫' : '還可以放一個，不放也沒關係'}</span></span></button>`;

  return `<div class="month-head"><h1 class="hand page-title">${CN_MONTH_FULL[Number(mm) - 1]}月</h1><span class="hand thin muted">${yy} · 慢慢做，最多兩個目標</span></div>

  <section class="wishbox ${wishOpen ? 'open' : ''}">
    <button class="wish-toggle" data-act="wish-toggle" aria-expanded="${wishOpen}"><span class="hand">願望池</span><span class="pad-n">${activeWishCount}</span><span class="muted wish-sub">想慢慢改善的自己</span><svg class="ic caret" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-down"/></svg></button>
    ${wishOpen ? `<div class="wish-body">
      ${activeWishCount > 6 || q ? `<div class="searchbox"><input type="search" data-input="wish-search" value="${esc(U.wishSearch)}" placeholder="搜尋願望" aria-label="搜尋願望"></div>` : ''}
      <div class="rows" id="wish-rows">${wishes.length ? wishes.map((w) => `<div class="goalrow">
        ${U.showArchivedWishes ? '' : `<button class="check" data-act="wish-sel" data-id="${w.id}" aria-label="選為候選目標：${esc(w.text)}" aria-pressed="${U.wishSel.has(w.id)}">${U.wishSel.has(w.id) ? '✓' : ''}</button>`}
        <button class="text" data-act="wish-edit" data-id="${w.id}"><span>${esc(w.text)}</span>${w.status === 'selected' ? '<span class="small">曾轉成目標</span>' : ''}</button></div>`).join('') : `<p class="empty">${U.showArchivedWishes ? '沒有封存的願望。' : '還沒有願望。'}</p>`}</div>
      ${U.showArchivedWishes ? '' : `<form class="write-line" data-form="wish-add"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g filter="url(#pencil)"><use href="#i-plus"/></g></svg><input name="text" placeholder="想慢慢改善的事…" aria-label="新願望" autocomplete="off" enterkeyhint="done"><button type="submit" class="linkbtn strong">放進願望池</button></form>`}
      ${selCount ? `<button class="btn" style="margin-top:4px" data-act="month-setup" data-from-wish="1">用選的 ${selCount} 個願望設定目標</button>` : ''}
      <div class="wish-foot"><span class="tiny">勾選＝當作候選目標，不會直接變成今天的事。換月也不會清除。</span><button class="linkbtn muted" data-act="wish-archived">${U.showArchivedWishes ? '回到願望池' : '看封存的願望'}</button></div>
    </div>` : ''}
  </section>

  <div class="section-head"><h2>本月目標</h2><span class="muted">${goals.length} / ${MAX_GOALS}</span></div>
  <div class="goals">${goals.map(goalCard).join('')}${goals.length < MAX_GOALS ? emptySlot(goals.length) : ''}</div>
  ${goals.length === 0 && prev.length ? `<button class="linkbtn" data-act="month-setup" data-continue="1">延續上個月的目標 →</button>` : ''}
  ${drafts.length ? `<div class="section-head"><h2>計畫草稿</h2><span class="muted">還沒生效</span></div>
    <div class="rows">${drafts.map((d) => `<div class="task"><div class="text"><strong>${esc((d.rawValidatedPlan.goals || []).map((g) => g.title).join('、') || '未命名草稿')}</strong><span class="small">${d.source === 'import' ? '外部 AI 匯入' : '手動建立'} · ${d.createdAt.slice(5, 10).replace('-', '/')}</span></div><button class="linkbtn strong" data-act="draft-open" data-id="${d.id}">審核</button></div>`).join('')}</div>` : ''}

  <div class="section-head"><h2>我的習慣</h2><button class="linkbtn strong" data-act="habit-new">＋ 新增習慣</button></div>
  <p class="tiny habits-note">所有習慣都在這裡管理。點一下可以編輯、暫停、畢業或封存；暫停和封存的不會出現在今天。</p>
  <div class="hlist">${live.length ? live.map((h) => habitRow(h, goalName.get(h.id))).join('') : '<p class="empty">還沒有習慣。不用綁目標也可以，加一個每天想做的小事，會照頻率自動出現在「今天」。</p>'}</div>

  <button class="disclosure" data-act="plan-archive" aria-expanded="${!!U.planArchOpen}">已封存（習慣 ${archivedHabits.length}、過去目標 ${history.length}）</button>
  ${U.planArchOpen ? `<div class="archbox">
    ${archivedHabits.length ? `<h3 class="pad-h"><span class="hand">封存的習慣</span></h3><div class="hlist">${archivedHabits.map((h) => habitRow(h)).join('')}</div><p class="tiny">點進去可以「重新開始」，封存那段時間不會算沒做到。</p>` : ''}
    ${history.length ? `<h3 class="pad-h"><span class="hand">過去的目標</span></h3><div class="rows">${history.map((g) => `<div class="task"><div class="text"><strong>${esc(g.title)}</strong><span class="small">${labelMonth(g.month)} · ${{ completed: '完成', continued: '已延續', archived: '封存', active: '未結束' }[g.status] || g.status}${g.outcome ? ' · ' + esc(g.outcome) : ''}</span></div></div>`).join('')}</div>` : ''}
    ${!archivedHabits.length && !history.length ? '<p class="empty">還沒有封存的東西。</p>' : ''}
  </div>` : ''}

  <div class="notice ai"><strong>用外部 AI 幫忙規劃（App 沒有內建 AI）</strong><p>把「規劃指令」複製到 ChatGPT 或 Claude，再把產生的 JSON 貼回來；App 會檢查格式存成草稿，你確認後才生效。</p>
    <div class="row-btns"><button class="linkbtn strong" data-act="plan-import">匯入外部 AI 計畫</button><button class="linkbtn" data-act="month-setup">手動建立</button></div></div>`;
}

const CN_MONTH_FULL = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
export const actions = {
  'month-setup'(el) { openSheet('monthSetup', { fromWish: !!el.dataset.fromWish, continue: !!el.dataset.continue }); },
  'goal-edit'(el) { openSheet('goalEdit', { id: el.dataset.id }); },
  'goal-close'(el) { openSheet('goalClose', { id: el.dataset.id }); },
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
    const n = document.querySelector('[data-form="wish-add"] input'); if (n) n.focus();
  },
};
