import { app, commit, openSheet, activeGoals, habitsOfGoal, monthNow, touch } from '../core.js';
import { esc, toast, ARROW } from '../ui.js';

const mins = (m) => (Number.isFinite(m) ? m + ' 分' : '待估');
import { labelMonth, labelMonthShort, addMonths, diffDays } from '../date.js';
import { scheduleText } from '../logic.js';
import { uid } from '../store.js';
import { MAX_GOALS } from '../importer.js';

if (!app.UI.wishSel) app.UI.wishSel = new Set();

function habitBlock(h) {
  const trialEnd = h.startDate && h.trialDays ? diffDays(h.startDate, app.today) : null;
  const trial = h.status === 'maintenance' ? '已畢業' : h.status === 'paused' ? '暫停中'
    : h.startDate > app.today ? `${h.startDate.slice(5).replace('-', '/')} 開始`
      : trialEnd != null && trialEnd < h.trialDays ? `試行第 ${trialEnd + 1}/${h.trialDays} 天` : '進行中';
  return `<div class="sheet">
    <div class="flex"><strong>${esc(h.title)}</strong><span class="tag">${trial}</span></div>
    ${h.cue ? `<p class="ifthen"><span>${esc(h.cue)}</span><span class="arrow">${ARROW}</span><span>${esc(h.normal.description)}</span></p>` : ''}
    <p class="lines">平常：${esc(h.normal.description)}（${mins(h.normal.minutes)}）<br>疲累：${esc(h.minimum.description)}（${mins(h.minimum.minutes)}）<br><span class="muted">${scheduleText(h.schedule)}</span></p>
    <div class="row-btns"><button class="btn secondary small" data-act="habit-edit" data-id="${h.id}">編輯計畫</button></div>
  </div>`;
}

export function render() {
  const S = app.S; const U = app.UI; const ym = monthNow();
  const goals = activeGoals(ym);
  const prev = activeGoals(addMonths(ym, -1));
  const drafts = S.aiDrafts.filter((d) => d.status === 'draft');
  const goalHabitIds = new Set(goals.flatMap((g) => habitsOfGoal(g.id).map((h) => h.id)));
  const others = S.habits.filter((h) => h.status !== 'archived' && !goalHabitIds.has(h.id));
  const q = U.wishSearch.trim().toLowerCase();
  const wishes = S.wishes.filter((w) => (U.showArchivedWishes ? w.status === 'archived' : w.status !== 'archived') && (!q || w.text.toLowerCase().includes(q)));
  const activeWishCount = S.wishes.filter((w) => w.status !== 'archived').length;
  const history = S.goals.filter((g) => g.month < ym || (g.month === ym && ['completed', 'archived', 'continued'].includes(g.status)))
    .sort((a, b) => b.month.localeCompare(a.month));
  const selCount = [...U.wishSel].filter((id) => S.wishes.some((w) => w.id === id && w.status !== 'archived')).length;

  return `<div class="date">${labelMonth(ym)}</div>
  <h1>本月小目標</h1>
  <p class="muted">慢慢做，最多選兩個。</p>
  ${goals.map((g, i) => `<div class="goal">
      <span class="tag">進行中 · ${i + 1} / ${MAX_GOALS}</span>
      <strong>${esc(g.title)}</strong>
      <p class="muted">小成果：${esc(g.outcome || '—')}</p>
      <div class="row-btns"><button class="subbtn" data-act="goal-edit" data-id="${g.id}">編輯目標</button><button class="subbtn" data-act="goal-close" data-id="${g.id}">結束／延續</button></div>
    </div>${habitsOfGoal(g.id).map(habitBlock).join('')}`).join('')}
  ${goals.length === 0 ? `<div class="sheet empty-goal"><strong>${labelMonthShort(ym)}還沒有目標</strong><p class="muted" style="margin:6px 0 12px">從願望池挑一個，或延續上個月的目標。不設定也能照常使用其他功能。</p>
      <button class="btn" data-act="month-setup">開始月初設定</button>${prev.length ? `<button class="btn secondary" style="margin-top:8px" data-act="month-setup" data-continue="1">延續上個月的目標</button>` : ''}</div>`
    : goals.length < MAX_GOALS ? `<button class="btn secondary" style="margin-top:14px" data-act="month-setup">加一個次目標</button>` : ''}
  ${drafts.length ? `<div class="section-head"><h2>計畫草稿</h2><span class="tag">尚未生效</span></div>
    <div class="rows">${drafts.map((d) => `<div class="task"><div class="text"><strong>${esc((d.rawValidatedPlan.goals || []).map((g) => g.title).join('、') || '未命名草稿')}</strong><span class="small">${d.source === 'import' ? '外部 AI 匯入' : '手動建立'} · ${d.createdAt.slice(5, 10).replace('-', '/')}</span></div><button class="subbtn" data-act="draft-open" data-id="${d.id}">審核</button></div>`).join('')}</div>` : ''}
  <div class="section-head"><h2>我的小習慣</h2><button class="subbtn" data-act="habit-new">＋ 新增習慣</button></div>
  <div class="rows">${others.length ? others.map((h) => `<div class="task"><button class="text" data-act="habit-edit" data-id="${h.id}"><strong>${esc(h.title)}</strong><span class="small">${esc(h.cue ? h.cue + ' → ' : '')}${h.normal.description !== h.title ? esc(h.normal.description) + ' · ' : ''}${scheduleText(h.schedule)} · ${mins(h.normal.minutes)}${h.status === 'maintenance' ? ' · 維持' : ''}</span></button><button class="subbtn" data-act="habit-edit" data-id="${h.id}">編輯</button></div>`).join('') : '<p class="empty">不用綁目標也可以：每天想做的小事加在這裡，會照頻率自動出現在「今天」。</p>'}</div>
  <div class="section-head"><h2>願望池</h2><span class="muted">${U.showArchivedWishes ? '已封存' : '想慢慢改善的自己'}</span></div>
  ${activeWishCount > 6 || q ? `<div class="searchbox"><input type="search" data-input="wish-search" value="${esc(U.wishSearch)}" placeholder="搜尋願望" aria-label="搜尋願望"></div>` : ''}
  <div class="rows" id="wish-rows">${wishes.length ? wishes.map((w) => `<div class="goalrow">
      ${U.showArchivedWishes ? '' : `<button class="check" data-act="wish-sel" data-id="${w.id}" aria-label="選為候選目標" aria-pressed="${U.wishSel.has(w.id)}">${U.wishSel.has(w.id) ? '✓' : ''}</button>`}
      <button class="text" data-act="wish-edit" data-id="${w.id}"><span>${esc(w.text)}</span>${w.status === 'selected' ? '<span class="small">曾轉成目標</span>' : ''}</button></div>`).join('') : `<p class="empty">${U.showArchivedWishes ? '沒有封存的願望。' : '還沒有願望。'}</p>`}</div>
  ${U.showArchivedWishes ? '' : `<form class="form" data-form="wish-add"><input name="text" placeholder="想慢慢改善的事" aria-label="新願望" autocomplete="off" enterkeyhint="done"><button type="submit" aria-label="新增願望">＋</button></form>`}
  ${selCount ? `<button class="btn" style="margin-top:12px" data-act="month-setup" data-from-wish="1">用選的 ${selCount} 個願望設定目標</button>` : ''}
  <button class="disclosure" data-act="wish-archived" aria-expanded="${U.showArchivedWishes}">${U.showArchivedWishes ? '回到願望池' : '看封存的願望'}</button>
  <p class="note">願望池保留所有未來想做的事，換月也不會清除。選為候選後，不會直接變成今日任務。</p>
  <div class="notice ai"><strong>AI 規劃（未串接 AI）</strong><p>這一版沒有內建 AI。可以把「規劃指令」複製到 ChatGPT 或 Claude，再把產生的 JSON 貼回來；App 會檢查格式並存成草稿，你確認後才生效。</p>
    <div class="row-btns"><button class="chip" data-act="plan-import">匯入外部 AI 計畫</button><button class="chip" data-act="month-setup">手動建立</button></div></div>
  ${history.length ? `<div class="section-head"><h2>月度歷史</h2></div><div class="rows">${history.map((g) => `<div class="task"><div class="text"><strong>${esc(g.title)}</strong><span class="small">${labelMonth(g.month)} · ${{ completed: '完成', continued: '已延續', archived: '封存', active: '未結束' }[g.status] || g.status} · ${esc(g.outcome || '')}</span></div></div>`).join('')}</div>` : ''}`;
}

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
