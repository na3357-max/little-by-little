// 入口：載入資料、繪製畫面、事件委派、跨日更新、Service Worker。
import { app, refreshToday, openSheet, closeSheet } from './core.js';
import { loadState, requestPersist, flushSaves, loadInfo } from './store.js';
import { lifeDayKey } from './date.js';
import { esc, ICON, NAV_ICONS, NAV_LABELS, ROUTES, toast, setPath } from './ui.js';
import * as today from './views/today.js';
import * as pool from './views/pool.js';
import * as plan from './views/plan.js';
import * as record from './views/record.js';
import { SHEETS, commonActions } from './sheets.js';

const VIEWS = { today, pool, plan, record };
const $main = document.getElementById('main');
const $nav = document.getElementById('nav');
const $head = document.getElementById('head-right');
const $sheet = document.getElementById('sheet');

const globalActions = {
  goto(el) { setTab(el.dataset.tab); },
  'open-settings'() { openSheet('settings'); },
  'sheet-close'() { closeSheet(); },
  'help-toggle'(el) { const h = (globalThis.__lblHelp = globalThis.__lblHelp || {}); h[el.dataset.k] = !h[el.dataset.k]; render(); },
};

function setTab(tab) {
  if (!VIEWS[tab]) tab = 'today';
  app.UI.tab = tab;
  if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  render();
  window.scrollTo(0, 0);
}

function render() {
  const view = VIEWS[app.UI.tab];
  const ae = document.activeElement;
  const keep = ae && $main.contains(ae) && ae.dataset && ae.dataset.act ? `[data-act="${ae.dataset.act}"]${ae.dataset.id ? `[data-id="${ae.dataset.id}"]` : ''}${ae.dataset.v ? `[data-v="${ae.dataset.v}"]` : ''}` : null;
  $main.innerHTML = view.render();
  // 手繪導覽圖示（符號在 index.html 的 #defs）；目前頁面後面有一道螢光筆
  const NAV_SYM = ['i-today', 'i-pool', 'i-plan', 'i-book'];
  $nav.innerHTML = ROUTES.map((r, i) => { const on = app.UI.tab === r; return `<button class="${on ? 'active' : ''}" data-act="goto" data-tab="${r}" ${on ? 'aria-current="page"' : ''}><span class="nav-ic">${on ? '<svg class="hl" viewBox="0 0 48 28" preserveAspectRatio="none" aria-hidden="true"><path d="M4 9c10-4 30-5 40-2 2 5 1 10-1 13-12 3-28 3-38 0-3-4-3-8-1-11z" fill="#F4D76B" filter="url(#hlfx)"/></svg>' : ''}<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g filter="url(#pencil)"><use href="#${NAV_SYM[i]}"/></g></svg></span>${NAV_LABELS[i]}</button>`; }).join('');
  $head.innerHTML = app.UI.tab === 'today' ? `<button class="iconbtn gear" data-act="open-settings" aria-label="設定"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><g filter="url(#pencil)"><use href="#i-gear"/></g></svg></button>` : '';
  if (keep) { const n = $main.querySelector(keep); if (n) n.focus({ preventScroll: true }); }
}

function renderSheet() {
  const sh = app.UI.sheet;
  if (!sh) {
    if (!$sheet.hidden) { $sheet.hidden = true; $sheet.innerHTML = ''; document.body.classList.remove('sheet-open'); if (app._sheetReturn && app._sheetReturn.isConnected) app._sheetReturn.focus({ preventScroll: true }); }
    return;
  }
  const def = SHEETS[sh.name];
  if (!def) { app.UI.sheet = null; return; }
  if (!sh.args._init) { sh.args._init = true; if (def.init) def.init(sh.args); }
  const wasOpen = !$sheet.hidden && $sheet.dataset.name === sh.name && $sheet.dataset.key === String(sh.args.id || '');
  const panel = $sheet.querySelector('.panel-body');
  const scroll = wasOpen && panel ? panel.scrollTop : 0;
  const ae = document.activeElement;
  const focusSel = wasOpen && ae && $sheet.contains(ae) ? (ae.dataset.bind ? `[data-bind="${ae.dataset.bind}"]` : ae.dataset.bindArgs ? `[data-bind-args="${ae.dataset.bindArgs}"]` : null) : null;
  if (!wasOpen && $sheet.hidden) app._sheetReturn = document.activeElement;
  const dismissable = def.dismissable !== false;
  $sheet.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="panel-head"><h2 id="sheet-title" tabindex="-1">${esc(def.title(sh.args))}</h2>${dismissable ? `<button class="iconbtn" data-act="sheet-close" aria-label="關閉">${ICON.close}</button>` : ''}</div>
    <div class="panel-body">${def.body(sh.args)}</div></div>`;
  $sheet.dataset.name = sh.name; $sheet.dataset.key = String(sh.args.id || '');
  $sheet.dataset.dismissable = dismissable ? '1' : '0';
  $sheet.hidden = false;
  document.body.classList.add('sheet-open');
  const nb = $sheet.querySelector('.panel-body');
  nb.scrollTop = scroll;
  if (focusSel) { const n = $sheet.querySelector(focusSel); if (n) { n.focus({ preventScroll: true }); try { const l = n.value.length; n.setSelectionRange(l, l); } catch { /* */ } } }
  else if (!wasOpen) $sheet.querySelector('#sheet-title').focus({ preventScroll: true });
}

app.render = render;
app.renderSheet = renderSheet;

function findHandler(kind, name, inSheet) {
  const sh = app.UI.sheet && SHEETS[app.UI.sheet.name];
  if (inSheet && sh && sh[kind] && sh[kind][name]) return sh[kind][name];
  if (kind === 'actions') {
    if (globalActions[name]) return globalActions[name];
    if (commonActions[name]) return commonActions[name];
  }
  for (const v of Object.values(VIEWS)) if (v[kind] && v[kind][name]) return v[kind][name];
  if (sh && sh[kind] && sh[kind][name]) return sh[kind][name];
  return null;
}

document.addEventListener('click', (e) => {
  if (e.target === $sheet && $sheet.dataset.dismissable === '1') { closeSheet(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = findHandler('actions', el.dataset.act, $sheet.contains(el));
  if (fn) { e.preventDefault(); fn(el, e); }
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const fn = findHandler('forms', form.dataset.form, $sheet.contains(form));
  if (fn) fn(form);
});

function bindValue(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.dataset.type === 'num') return el.value === '' ? null : Number(el.value);
  return el.value;
}
function onInput(e) {
  const el = e.target;
  if (el.dataset.bind != null && app.UI.sheet) {
    setPath(app.UI.sheet.args.form, el.dataset.bind, bindValue(el));
    if (el.dataset.rerender && e.type === 'change') renderSheet();
    return;
  }
  if (el.dataset.bindArgs && app.UI.sheet) {
    app.UI.sheet.args[el.dataset.bindArgs] = el.value;
    if (e.type === 'input' && el.dataset.bindArgs === 'note') {
      const b = $sheet.querySelector('[data-act="dr-copy"]'); if (b) b.disabled = !(el.value || app.UI.sheet.args.feedback.length);
    }
    return;
  }
  if (el.dataset.change && e.type === 'change') { const fn = findHandler('changes', el.dataset.change, false); if (fn) fn(el); return; }
  if (el.dataset.input && e.type === 'input') { const fn = findHandler('inputs', el.dataset.input, false); if (fn) fn(el); }
  if (el.dataset.file && e.type === 'change' && el.files && el.files[0]) {
    const file = el.files[0];
    if (file.size > 5 * 1024 * 1024) { toast('檔案太大（上限 5MB）'); return; }
    const reader = new FileReader();
    reader.onload = () => { const fn = findHandler('files', el.dataset.file, true); if (fn) fn(String(reader.result)); };
    reader.onerror = () => toast('讀取檔案失敗');
    reader.readAsText(file);
  }
}
document.addEventListener('input', onInput);
document.addEventListener('change', onInput);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && app.UI.sheet && $sheet.dataset.dismissable === '1' && document.getElementById('confirm').hidden) closeSheet();
  if (e.key === 'Tab' && app.UI.sheet && !$sheet.hidden) { // 焦點留在面板內
    const f = [...$sheet.querySelectorAll('button,input,select,textarea,summary,[tabindex="0"]')].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});

/* 跨日：每次回到前景、取得焦點、或每 30 秒檢查日期鍵 */
app.onDayCheck = (force = false) => {
  if (!app.S) return;
  const k = lifeDayKey(app.S.settings.timezone, app.S.settings.dayStartHour);
  if (k !== app.today || force) {
    const changed = k !== app.today;
    refreshToday();
    if (changed) { app.UI.selectedDay = null; app.UI.recordMonth = null; }
    render(); renderSheet();
  }
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') app.onDayCheck(); });
window.addEventListener('focus', () => app.onDayCheck());
window.addEventListener('pageshow', () => app.onDayCheck());
setInterval(() => app.onDayCheck(), 30000);
window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (VIEWS[t] && t !== app.UI.tab) setTab(t); });

app.applyPrefs = () => {
  document.body.classList.toggle('reduce-motion', !!app.S.settings.reduceMotion);
};

async function boot() {
  try {
    app.S = await loadState();
  } catch (e) {
    console.error(e);
    $main.innerHTML = '<p class="empty">無法讀取本機資料。請確認沒有使用私密瀏覽，或重新開啟 App。</p>';
    return;
  }
  refreshToday();
  app.applyPrefs();
  const t = location.hash.slice(1);
  app.UI.tab = VIEWS[t] ? t : 'today';
  render();
  if (!app.S.meta.firstRunDone) openSheet('onboarding');
  else if (loadInfo.newer) toast('這份資料是較新版本建立的，請到設定按「檢查更新」。');
  else if (loadInfo.migratedFrom) toast('資料格式已升級，原資料另存了一份在這台裝置。');
  requestPersist();
}
boot();

/* Service Worker：離線與更新（更新只換程式檔，不碰 IndexedDB 裡的資料） */
let swReg = null;
/** 套用新版：先等資料寫完，再讓新版 Service Worker 接手，接手後重新載入 */
app.applyUpdate = async () => {
  await flushSaves();
  const w = swReg && swReg.waiting;
  if (w) w.postMessage({ type: 'SKIP_WAITING' }); else location.reload();
};
/** 手動檢查更新：回傳 ready／latest／offline */
app.checkUpdate = async () => {
  if (!swReg) return 'latest';
  if (!navigator.onLine) return 'offline';
  try { await swReg.update(); } catch { return 'offline'; }
  if (swReg.installing) await new Promise((r) => { const w = swReg.installing; w.addEventListener('statechange', () => { if (w.state !== 'installing') r(); }); });
  return swReg.waiting ? 'ready' : 'latest';
};
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) return; reloading = true; location.reload(); });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    swReg = reg;
    const offer = () => toast('有新版本可以使用（資料不受影響）', { label: '更新', sticky: true, run: () => app.applyUpdate() });
    if (reg.waiting && navigator.serviceWorker.controller) offer();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(); });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch((e) => console.warn('SW 註冊失敗', e));
}
