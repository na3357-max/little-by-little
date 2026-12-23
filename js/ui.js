// 共用的小元件：跳脫、圖示、日曆貼紙、提示訊息。
export const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (y) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[y]));

export const NAV_ICONS = [
  '<path d="M3 11 12 3l9 8v10h-6v-7H9v7H3z"/>',
  '<path d="M4 4h16l2 12v5H2v-5z M2 15h7l1 3h4l1-3h7"/>',
  '<path d="M12 22V10m0 3C4 12 3 5 3 5c7 0 9 5 9 8zm0-2c1-5 5-8 9-8 0 6-5 9-9 8z"/>',
  '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 10h18m-13 4h3m3 0h3m-9 4h3"/>',
];
export const NAV_LABELS = ['今天', '待辦池', '月計畫', '成長手帳'];
export const ROUTES = ['today', 'pool', 'plan', 'record'];

export const ICON = {
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.6a3.4 3.4 0 1 0 .1 6.8 3.4 3.4 0 0 0-.1-6.8z"/><path d="M19.2 13.4c.1-.5.1-.9.1-1.4s0-.9-.1-1.4l2-1.5-2-3.4-2.3.9c-.7-.6-1.5-1-2.4-1.3L14.2 3h-4l-.4 2.3c-.9.3-1.7.7-2.4 1.3l-2.3-.9-2 3.4 2 1.5c-.1.5-.1.9-.1 1.4s0 .9.1 1.4l-2 1.5 2 3.4 2.3-.9c.7.6 1.5 1 2.4 1.3l.4 2.3h4l.4-2.3c.9-.3 1.7-.7 2.4-1.3l2.3.9 2-3.4z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  clock: '<svg class="ic-clock" viewBox="0 0 24 24" aria-hidden="true"><path d="M12.2 3.6c-4.8-.3-8.4 3.5-8.5 8.2-.1 4.6 3.6 8.4 8.2 8.5 4.7.2 8.5-3.5 8.4-8.3-.1-4.6-3.6-8.2-8.1-8.4z"/><path d="M12 7.6l.1 4.7 3.1 1.9"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10.5 10v6.5M13.5 10v6.5"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 15.9l-5 2.8 1.2-5.6L4 9.3l5.6-.6z"/></svg>',
};

/** 手繪小箭頭（習慣堆疊用） */
export const ARROW = '<svg class="hd-arrow" width="26" height="14" viewBox="0 0 26 14" aria-hidden="true"><path d="M1.5 7.6c4.2-.9 9.6-.4 14.1-.8 2.4-.2 4.6-.3 7.6-.1M18.4 2.4c1.6 1.5 3.3 2.9 5 4.3-1.8 1.3-3.4 2.9-5.2 4.6" fill="none" stroke="#3C3933" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** 不規則小星星（區段標題裝飾） */
export const STAR = '<svg class="hd-star" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12.3 2.8c.6 2.9 1.3 5.2 2.4 6.6 1.6.7 3.9.9 6.6 1.2-2.4 1.4-4.3 2.4-5.5 3.6-.2 2 .6 4.6 1.1 7.1-2-1.6-3.6-2.9-5.1-3.6-1.7.8-3.5 2.3-5.6 3.8.6-2.5 1.3-4.8 1.2-6.7-1.3-1.3-3.2-2.5-5.2-3.9 2.6-.2 4.8-.4 6.4-1.1 1.2-1.6 2.3-4.1 3.7-7z" fill="#EDD36C" stroke="#3C3933" stroke-width="1.3" stroke-linejoin="round"/></svg>';

/** 手繪風日曆貼紙：不只靠顏色區分（形狀各不同） */
export function sticker(state, size = 18) {
  const s = `width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" class="stk"`;
  const ink = '#3C3933';
  switch (state) {
    case 'full':
      return `<svg ${s}><path d="M12 3.4c4.7-.3 8.5 3.5 8.6 8.4.1 4.9-3.6 8.9-8.5 9-4.9.1-8.9-3.7-9-8.6C3 7.4 7.1 3.6 12 3.4z" fill="#EDD36C" stroke="${ink}" stroke-width="1.6"/><circle cx="9" cy="10.6" r="1.15" fill="${ink}"/><circle cx="15.1" cy="10.3" r="1.15" fill="${ink}"/><path d="M8.6 13.9c1.9 2.3 5 2.3 6.9-.1" fill="none" stroke="${ink}" stroke-width="1.5" stroke-linecap="round"/></svg>`;
    case 'minimum':
      return `<svg ${s}><path d="M12.1 20.6c-.3-3.3-.1-6.2.3-8.5" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/><path d="M12.3 12.5c-.7-3.6-3.4-5.5-7.1-5.2.3 3.6 3 5.7 7.1 5.2z" fill="#A6B99B" stroke="${ink}" stroke-width="1.4" stroke-linejoin="round"/><path d="M12.5 11.6c.9-3.2 3.6-4.8 6.7-4.3-.4 3.2-3.1 5-6.7 4.3z" fill="#A6B99B" stroke="${ink}" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    case 'rest':
      return `<svg ${s}><path d="M7.2 17.6c-2.5.1-4-1.5-3.9-3.4.1-1.9 1.8-3.3 3.7-3 .4-2.7 2.7-4.5 5.2-4.3 2.5.2 4.2 2.1 4.4 4.3 2-.3 3.6 1.1 3.7 3 .1 2-1.4 3.4-3.4 3.4z" fill="#ECE6D6" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    case 'missed':
      return `<svg ${s}><path d="M12 8.2c2.2-.1 3.9 1.7 3.9 3.8.1 2.2-1.7 3.9-3.9 3.9-2.1 0-3.9-1.7-3.8-3.9 0-2.1 1.6-3.7 3.8-3.8z" fill="none" stroke="#746F62" stroke-width="1.6"/></svg>`;
    default:
      return `<svg ${s}></svg>`;
  }
}

export const LEGEND = [['full', '完整'], ['minimum', '最低版本'], ['rest', '休息'], ['missed', '未完成']];

let toastTimer = null;
/** 短暫提示，可帶一個動作按鈕 */
/** 小說明圖示：點了才展開說明（app.UI.help 記住哪些打開） */
export function helpTip(key, text) {
  const open = !!(globalThis.__lblHelp && globalThis.__lblHelp[key]);
  return `<button class="help-i" data-act="help-toggle" data-k="${key}" aria-expanded="${open}" aria-label="說明">?</button>${open ? `<span class="help-pop" role="note">${esc(text)}</span>` : ''}`;
}

/* ---------- 觸覺回饋 ----------
   Android：navigator.vibrate。
   iPhone：瀏覽器沒有震動功能，但手指真的點到系統開關（input switch）時會「叩」一下，
   所以在按鈕上疊一個透明開關（hapOverlay），點到後再替使用者按下底下那顆按鈕。
   buzz() 在 iPhone 是用程式去按隱藏開關，iOS 26.5 起被擋，只會沒反應、不會出錯。 */
const hasSwitch = () => typeof HTMLInputElement !== 'undefined' && 'switch' in HTMLInputElement.prototype;
let hapLabel = null;
export function buzz(ms = 10) {
  try {
    if (navigator.vibrate) { navigator.vibrate(ms); return; }
    if (!hasSwitch()) return;
    if (!hapLabel) {
      hapLabel = document.createElement('label'); hapLabel.className = 'hap-hidden'; hapLabel.setAttribute('aria-hidden', 'true');
      hapLabel.innerHTML = '<input type="checkbox" switch tabindex="-1">';
      hapLabel.addEventListener('click', (e) => e.stopPropagation());
      document.body.appendChild(hapLabel);
    }
    hapLabel.click();
  } catch (_) { /* 不支援就算了 */ }
}
/** 放在按鈕的正後面（同一個 .hap-wrap 裡） */
export function hapOverlay() { return hasSwitch() ? '<input type="checkbox" switch class="hap" tabindex="-1" aria-hidden="true">' : ''; }
if (typeof document !== 'undefined') document.addEventListener('change', (e) => {
  const el = e.target; if (!el.classList || !el.classList.contains('hap')) return;
  const btn = el.previousElementSibling;
  setTimeout(() => { if (btn && btn.isConnected) btn.click(); }, 0); // 等系統開關切完、震完再重畫
});

export function toast(msg, action) {
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button" data-toast-act="1">${esc(action.label)}</button>` : '');
  el.hidden = false;
  el.classList.add('show');
  el.onclick = (e) => { if (e.target.closest('[data-toast-act]') && action) { action.run(); hide(); } };
  clearTimeout(toastTimer);
  if (!(action && action.sticky)) toastTimer = setTimeout(hide, action ? 5200 : 2600); // sticky：一直留著直到按下（例如「有新版本」）
  function hide() { el.classList.remove('show'); el.hidden = true; }
}

/** 確認對話框（取代 window.confirm，風格一致）；回傳 Promise<boolean> */
export function askConfirm(message, { ok = '確定', cancel = '取消', danger = false, typeToConfirm = null } = {}) {
  return new Promise((resolve) => {
    const root = document.getElementById('confirm');
    root.innerHTML = `<div class="confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="cf-msg">
      <p id="cf-msg">${esc(message)}</p>
      ${typeToConfirm ? `<label class="field"><span>請輸入「${esc(typeToConfirm)}」確認</span><input id="cf-type" autocomplete="off"></label>` : ''}
      <div class="row-btns end"><button class="btn secondary small" data-cf="0">${esc(cancel)}</button><button class="btn small ${danger ? 'danger' : ''}" data-cf="1">${esc(ok)}</button></div></div>`;
    root.hidden = false;
    const prev = document.activeElement;
    const input = root.querySelector('#cf-type');
    (input || root.querySelector('[data-cf="1"]')).focus();
    const done = (v) => { root.hidden = true; root.innerHTML = ''; root.onclick = null; document.removeEventListener('keydown', key); if (prev && prev.focus) prev.focus(); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', key);
    root.onclick = (e) => {
      const b = e.target.closest('[data-cf]');
      if (!b) { if (e.target === root) done(false); return; }
      if (b.dataset.cf === '1' && typeToConfirm && input.value.trim() !== typeToConfirm) { input.focus(); input.classList.add('invalid'); return; }
      done(b.dataset.cf === '1');
    };
  });
}

export function setPath(obj, path, value) {
  const ks = path.split('.');
  let o = obj;
  for (let i = 0; i < ks.length - 1; i++) {
    const k = ks[i];
    if (o[k] == null) o[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    o = o[k];
  }
  o[ks[ks.length - 1]] = value;
}
export function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }

export function downloadFile(name, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  }
}
