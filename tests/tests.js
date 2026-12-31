// 在瀏覽器開啟 tests/index.html 執行。涵蓋：日期、容量、頻率、匯入驗證、狀態統計、備份合併。
import * as D from '../js/date.js';
import * as L from '../js/logic.js';
import * as I from '../js/importer.js';
import * as S from '../js/store.js';
import * as V from '../js/version.js';

const SW_TEXT = await fetch('../sw.js', { cache: 'no-store' }).then((r) => r.text()).catch(() => '');

const results = [];
const test = (name, fn) => { try { fn(); results.push([name, true]); } catch (e) { results.push([name + ' — ' + e.message, false]); } };
const eq = (a, b, msg = '') => { const x = JSON.stringify(a); const y = JSON.stringify(b); if (x !== y) throw new Error(`${msg} 預期 ${y}，得到 ${x}`); };
const ok = (v, msg = '') => { if (!v) throw new Error(msg || '條件不成立'); };

/* 日期 */
test('台北時區跨日：UTC 15:59 仍是當天，16:00 是隔天', () => {
  eq(D.todayKey('Asia/Taipei', new Date('2026-12-17T15:59:00Z')), '2026-12-17');
  eq(D.todayKey('Asia/Taipei', new Date('2026-12-17T16:00:00Z')), '2026-12-18');
});
test('生活日：預設 04:00 換日，12/18 01:30 算 12/17；04:00 起算 12/18', () => {
  eq(D.lifeDayKey('Asia/Taipei', 4, new Date('2026-12-17T17:30:00Z')), '2026-12-17'); // 台北 12/18 01:30
  eq(D.lifeDayKey('Asia/Taipei', 4, new Date('2026-12-17T19:59:00Z')), '2026-12-17'); // 03:59
  eq(D.lifeDayKey('Asia/Taipei', 4, new Date('2026-12-17T20:00:00Z')), '2026-12-18'); // 04:00
  eq(D.lifeDayKey('Asia/Taipei', 0, new Date('2026-12-17T17:30:00Z')), '2026-12-18'); // 設成午夜換日
});
test('資料升級 v1→v2：補上換日時間 4 點，其他資料不動', () => {
  const old = { schemaVersion: 1, settings: { nickname: '烏瑪' }, habits: [{ id: 'h1' }], habitLogs: [{ habitId: 'h1', date: '2026-12-01', state: 'full' }] };
  const m = S.migrate(old);
  eq(m.settings.dayStartHour, 4); eq(m.settings.nickname, '烏瑪'); eq(m.habitLogs.length, 1); eq(m.schemaVersion, 2);
});
test('日期運算跨月跨年', () => { eq(D.addDays('2026-12-31', 1), '2027-01-01'); eq(D.addDays('2027-03-01', -1), '2027-02-28'); eq(D.diffDays('2026-12-17', '2027-01-01'), 15); });
test('星期：2026-12-17 是週四；週日為 7', () => { eq(D.weekdayISO('2026-12-17'), 4); eq(D.weekdayISO('2026-12-20'), 7); eq(D.weekStart('2026-12-20'), '2026-12-14'); });
test('月份天數與月份加減', () => { eq(D.daysInMonth('2028-02'), 29); eq(D.addMonths('2026-12', 1), '2027-01'); eq(D.monthDays('2027-02').length, 28); });
test('isKey 拒絕不存在的日期', () => { ok(D.isKey('2027-01-31')); ok(!D.isKey('2027-02-30')); ok(!D.isKey('2027-1-3')); });

/* 容量 */
test('待辦池順序：新加的（沒排過）在最上面；排過的照拖曳順序', () => {
  const T = (id, order, extra = {}) => ({ id, title: id, status: 'inbox', createdAt: '2026-12-01T00:00:00Z', ...(order == null ? {} : { order }), ...extra });
  const out = L.poolOrder([T('a', 2), T('b', 0), T('new'), T('c', 1)], '2026-12-17').map((t) => t.id);
  eq(out.join(','), 'new,b,c,a');
});
test('剛選進今天的事排在今天最後，其他順序不變', () => {
  const D = '2026-12-17';
  const T = (id, order, day) => ({ id, title: id, status: day ? 'scheduled' : 'inbox', scheduledDate: day || null, createdAt: '2026-12-01T00:00:00Z', ...(order == null ? {} : { order }) });
  const out = L.todayLast([T('new', null, D), T('a', 0, D), T('x', 1), T('b', 2, D)], D, ['new']).map((t) => t.id);
  eq(out.join(','), 'a,b,x,new');
});
test('封存當天起不再出現在今天，之前的日子保留', () => {
  // 12/17 封存 → 最後有效日是 12/16
  const h = { startDate: '2026-12-01', endDate: '2026-12-16', status: 'archived' };
  ok(L.habitActiveOn(h, '2026-12-16')); ok(!L.habitActiveOn(h, '2026-12-17')); ok(!L.habitActiveOn(h, '2026-12-18'));
});
test('暫停期間不出現；恢復後暫停的日子也不算該做', () => {
  ok(!L.habitActiveOn({ startDate: '2026-12-01', status: 'paused', pausedFrom: '2026-12-10' }, '2026-12-12'));
  ok(L.habitActiveOn({ startDate: '2026-12-01', status: 'paused', pausedFrom: '2026-12-10' }, '2026-12-09'));
  const r = { startDate: '2026-12-01', status: 'active', pauses: [{ from: '2026-12-10', to: '2026-12-14' }] };
  ok(!L.habitActiveOn(r, '2026-12-12')); ok(L.habitActiveOn(r, '2026-12-15'));
});
test('容量 floor(T×0.8)', () => { eq(L.capacityOf(60), 48); eq(L.capacityOf(45), 36); eq(L.capacityOf(37), 29); eq(L.capacityOf(0), 0); eq(L.capacityOf(100, 0.25), 75); });
test('可用時間：當日覆寫優先，否則平日／假日', () => {
  const s = { weekdayMinutes: 60, weekendMinutes: 120 };
  eq(L.availableFor('2026-12-17', s, null), 60);
  eq(L.availableFor('2026-12-19', s, null), 120);
  eq(L.availableFor('2026-12-17', s, { availableMinutes: 30 }), 30);
});
test('待估不算 0：另計件數（任務與習慣）', () => {
  const r = L.todayLoad([{ status: 'scheduled', estimateMinutes: 30 }, { status: 'scheduled', estimateMinutes: null }], [{ counts: true, minutes: 10 }, { counts: true, minutes: null }], 48, 60);
  eq([r.planned, r.unknown, r.isOver, r.remaining, r.buffer], [40, 2, false, 8, 12]);
});
test('完成待辦或習慣後，不會多出可安排時間', () => {
  const tasks = [{ status: 'scheduled', estimateMinutes: 20 }]; const habits = [{ counts: true, minutes: 10, log: null }];
  const before = L.todayLoad(tasks, habits, 48, 60);
  const after = L.todayLoad([{ status: 'done', estimateMinutes: 20 }], [{ counts: true, minutes: 10, logged: true, log: { state: 'full' } }], 48, 60);
  eq([before.planned, before.remaining], [after.planned, after.remaining]);
});
test('退回池（不在今天）或改成休息才會釋放時間', () => {
  const r = L.todayLoad([], [{ counts: true, minutes: 10, log: { state: 'rest' } }], 48, 60);
  eq([r.planned, r.remaining], [0, 48]);
});
test('超出容量給出差額', () => { const r = L.todayLoad([{ status: 'scheduled', estimateMinutes: 45 }, { status: 'scheduled', estimateMinutes: 20 }], [], 48, 60); eq([r.isOver, r.over, r.remaining], [true, 17, 0]); });

/* 頻率 */
const mkHabit = (schedule, extra = {}) => ({ id: 'h1', startDate: '2026-12-01', endDate: null, status: 'active', schedule, versions: [{ versionId: 'v1', effectiveFrom: '2026-12-01', schedule, normal: { description: 'n', minutes: 10 }, minimum: { description: 'm', minutes: 2 } }], ...extra });
test('daily 每天排定、開始日前不排', () => { const h = mkHabit({ type: 'daily' }); eq(L.habitEntry(h, '2026-12-05').kind, 'fixed'); eq(L.habitEntry(h, '2026-11-30'), null); });
test('weekdays 週五才做不會出現在週四', () => { const h = mkHabit({ type: 'weekdays', days: [5] }); eq(L.habitEntry(h, '2026-12-17'), null); eq(L.habitEntry(h, '2026-12-18').kind, 'fixed'); });
test('weeklyTarget 未指定星期＝flex，沒做的天是非排定', () => {
  const h = mkHabit({ type: 'weeklyTarget', timesPerWeek: 3 });
  eq(L.habitEntry(h, '2026-12-16').kind, 'flex');
  eq(L.habitDayState(h, '2026-12-16', null, '2026-12-17'), 'off');
});
test('版本：新版本生效前的日期仍用舊版本', () => {
  const h = mkHabit({ type: 'daily' });
  h.versions.push({ versionId: 'v2', effectiveFrom: '2026-12-10', schedule: { type: 'weekdays', days: [1] }, normal: { description: 'n2', minutes: 20 }, minimum: { description: 'm2', minutes: 5 } });
  eq(L.habitVersionAt(h, '2026-12-09').versionId, 'v1');
  eq(L.habitVersionAt(h, '2026-12-10').versionId, 'v2');
  eq(L.habitEntry(h, '2026-12-09').kind, 'fixed');
  eq(L.habitEntry(h, '2026-12-16'), null);
});
test('封存後（endDate 之後）不再排定', () => { const h = mkHabit({ type: 'daily' }, { endDate: '2026-12-10', status: 'archived' }); ok(L.habitEntry(h, '2026-12-10')); eq(L.habitEntry(h, '2026-12-11'), null); });

/* 狀態與統計 */
const logs = (arr) => L.indexLogs(arr.map(([date, state, restType = null]) => ({ habitId: 'h1', date, state, restType })));
test('狀態：未來、今天未記錄、過去未記錄分開', () => {
  const h = mkHabit({ type: 'daily' });
  eq(L.habitDayState(h, '2026-12-18', null, '2026-12-17'), 'future');
  eq(L.habitDayState(h, '2026-12-17', null, '2026-12-17'), 'pending');
  eq(L.habitDayState(h, '2026-12-16', null, '2026-12-17'), 'unrecorded');
});
test('統計：最低版本不算完整；臨時休息留在分母；計畫休息排除；今天未記錄不計', () => {
  const h = mkHabit({ type: 'daily' });
  const idx = logs([['2026-12-10', 'full'], ['2026-12-11', 'minimum'], ['2026-12-12', 'rest', 'unplanned'], ['2026-12-13', 'rest', 'planned'], ['2026-12-14', 'missed']]);
  const s = L.habitStats([h], D.rangeKeys('2026-12-10', '2026-12-17'), idx, '2026-12-17');
  // 10..16 共 7 天；13 計畫休息排除 → 分母 6；15、16 未記錄；17 今天未記錄不計
  eq([s.due, s.full, s.minimum, s.restUnplanned, s.restPlanned, s.missed, s.unrecorded], [6, 1, 1, 1, 1, 1, 2]);
  eq(Math.round(s.fullRate * 100), 17); eq(Math.round(s.execRate * 100), 33);
});
test('統計：今天已記錄就計入', () => { const h = mkHabit({ type: 'daily' }); const s = L.habitStats([h], ['2026-12-17'], logs([['2026-12-17', 'full']]), '2026-12-17'); eq([s.due, s.full], [1, 1]); });
test('統計：無排定次數 → 比率為 null（顯示尚無紀錄）', () => { const h = mkHabit({ type: 'weekdays', days: [6] }); const s = L.habitStats([h], ['2026-12-16'], logs([]), '2026-12-17'); eq([s.due, s.fullRate], [0, null]); });
test('統計：每週 n 次，週結束才把 n 計入分母，進行中的週不扣分', () => {
  const h = mkHabit({ type: 'weeklyTarget', timesPerWeek: 3 });
  const idx = logs([['2026-12-07', 'full'], ['2026-12-09', 'minimum'], ['2026-12-15', 'full']]);
  const s = L.habitStats([h], D.rangeKeys('2026-12-07', '2026-12-17'), idx, '2026-12-17');
  // 12/7–12/13 已結束：目標 3，做了 2 → 差 1；本週進行中做了 1 → 分母 1
  eq([s.due, s.full, s.minimum, s.short], [4, 2, 1, 1]);
});

/* 待辦 */
test('待辦旗標：逾期／今天截止／過去安排未完成', () => {
  const f = L.taskFlags({ status: 'scheduled', dueDate: '2026-12-16', scheduledDate: '2026-12-15' }, '2026-12-17');
  ok(f.overdue && f.stale && !f.dueToday);
  ok(L.taskFlags({ status: 'inbox', dueDate: '2026-12-17' }, '2026-12-17').dueToday);
  ok(!L.taskFlags({ status: 'done', dueDate: '2026-12-01' }, '2026-12-17').overdue);
});
test('推薦：一件重要＋最多兩件有餘力；疲累不推額外', () => {
  const T = (id, est, extra = {}) => ({ id, status: 'inbox', estimateMinutes: est, createdAt: id, ...extra });
  const tasks = [T('a', 10), T('b', 10), T('c', 60, { dueDate: '2026-12-17' }), T('d', 5), T('e', 5)];
  const r = L.suggestTasks(tasks, '2026-12-17', 'normal', 80);
  eq(r.important.id, 'c'); eq(r.extras.map((t) => t.id), ['a', 'b']);
  eq(L.suggestTasks(tasks, '2026-12-17', 'tired', 80).extras.length, 0);
  eq(L.suggestTasks(tasks, '2026-12-17', 'normal', 65).extras.map((t) => t.id), ['d']);
});

test('每日最低件數：先做的只留到達標為止，其餘是有餘力再做', () => {
  const open = ['a', 'b', 'c', 'd'];
  eq(L.splitDaily(open, 0, 2), { focus: ['a', 'b'], extra: ['c', 'd'], reached: false });
  eq(L.splitDaily(open, 1, 2), { focus: ['a'], extra: ['b', 'c', 'd'], reached: false });
  eq(L.splitDaily(open, 3, 2), { focus: [], extra: open, reached: true });
  eq(L.splitDaily(open, 0, 0), { focus: open, extra: [], reached: false });
  eq(L.splitDaily([], 0, 2).reached, false);
});
test('每日最低件數：只算今天做完的；舊資料自動補預設值、改過的不動', () => {
  ok(L.doneOn({ status: 'done', completedDate: '2026-12-17' }, '2026-12-17'));
  ok(!L.doneOn({ status: 'done', completedDate: '2026-12-16', scheduledDate: '2026-12-17' }, '2026-12-17'));
  ok(!L.doneOn({ status: 'scheduled', completedDate: '2026-12-17' }, '2026-12-17'));
  eq(S.migrate({ schemaVersion: 2, settings: {} }).settings.dailyMin, 2);
  eq(S.migrate({ schemaVersion: 2, settings: { dailyMin: 0 } }).settings.dailyMin, 0);
});

test('目標天數：讀得到自己寫的天數，沒寫就不猜', () => {
  eq(L.targetDays('本月實際閱讀至少 15 天', 31), 15); eq(L.targetDays('累積10天', 30), 10);
  eq(L.targetDays('每 3 天整理一次', 31), null); eq(L.targetDays('至少 40 天', 31), null); eq(L.targetDays('', 31), null);
});

test('回顧次數：完整和最低都算，休息、別的習慣、範圍外不算', () => {
  const l = (date, state, habitId = 'h1') => ({ habitId, date, state });
  eq(L.countDone([l('2026-12-02', 'full'), l('2026-12-09', 'minimum'), l('2026-12-16', 'rest'), l('2026-12-16', 'full', 'h2'), l('2026-11-01', 'full')], 'h1', '2026-12-01', '2026-12-28'), 2);
});
test('每週回顧與純興趣跟著備份走', () => {
  const st = S.migrate({ schemaVersion: 2, dayPlans: [{ date: '2026-12-14', review: { good: 'x' }, joy: '跳舞' }] });
  eq(st.settings.joyLabel, ''); const b = S.exportBackup(st); ok(I.validateBackup(b, S.SCHEMA_VERSION).ok);
  eq(S.upgradeBackupData(b.data, 2).dayPlans[0], { date: '2026-12-14', review: { good: 'x' }, joy: '跳舞' });
});

/* 匯入 */
const goodPlan = () => ({ schemaVersion: 1, month: '2027-01', goals: [{ title: '重新養成閱讀習慣', why: 'x', outcome: '本月實際閱讀至少 15 天', habits: [{ title: '睡前閱讀', cue: '擦完乳液後', normal: { description: '閱讀 10 分鐘', minutes: 10 }, minimum: { description: '閱讀 2 頁', minutes: 2 }, schedule: { type: 'weeklyTarget', timesPerWeek: 5 }, startDate: '2027-01-01', trialDays: 7 }] }], rationale: 'r' });
test('匯入：規格範例 JSON 通過', () => { const v = I.validatePlan(goodPlan(), { month: '2027-01', today: '2026-12-17' }); ok(v.ok, JSON.stringify(v.errors)); eq(v.plan.goals[0].habits[0].schedule, { type: 'weeklyTarget', timesPerWeek: 5 }); });
test('匯入：JSON 語法錯誤有訊息', () => { const p = I.parseJSONText('{"a":1,}'); ok(!p.ok && p.error.includes('JSON')); });
test('匯入：```json 區塊可解析', () => { ok(I.parseJSONText('```json\n{"a":1}\n```').ok); });
test('匯入：超過 2 個目標被擋', () => { const p = goodPlan(); p.goals = [p.goals[0], p.goals[0], p.goals[0]]; const v = I.validatePlan(p, { month: '2027-01' }); ok(!v.ok && v.errors.some((e) => e.path === 'goals')); });
test('匯入：本月已有 2 個目標時再加被擋', () => { const v = I.validatePlan(goodPlan(), { month: '2027-01', activeGoalCount: 2 }); ok(!v.ok); });
test('匯入：新習慣超過 3 個被擋', () => { const v = I.validatePlan(goodPlan(), { month: '2027-01', newHabitCount: 3 }); ok(!v.ok && v.errors.some((e) => e.msg.includes('最多 3'))); });
test('匯入：分鐘非正數、日期錯、缺欄位指出路徑', () => {
  const p = goodPlan(); const h = p.goals[0].habits[0];
  h.normal.minutes = 0; h.startDate = '2027-02-30'; delete h.cue; p.goals[0].outcome = '';
  const v = I.validatePlan(p, { month: '2027-01' });
  const paths = v.errors.map((e) => e.path);
  ok(paths.includes('goals[0].habits[0].normal.minutes') && paths.includes('goals[0].habits[0].startDate') && paths.includes('goals[0].habits[0].cue') && paths.includes('goals[0].outcome'), paths.join());
});
test('匯入：weekdays 星期必須 1–7', () => { const p = goodPlan(); p.goals[0].habits[0].schedule = { type: 'weekdays', days: [0, 8] }; ok(!I.validatePlan(p, {}).ok); });
test('匯入：未知欄位與 HTML 只當文字，不被保留成可執行內容', () => { const p = goodPlan(); p.goals[0].title = '<img src=x onerror=alert(1)>'; p.evil = 'x'; const v = I.validatePlan(p, {}); ok(v.ok); ok(!('evil' in v.plan)); eq(v.plan.goals[0].title, '<img src=x onerror=alert(1)>'); });
test('匯入：相同內容雜湊相同（重複匯入預警）', () => { const a = I.validatePlan(goodPlan(), {}).plan; const b = I.validatePlan(JSON.parse(JSON.stringify(goodPlan())), {}).plan; eq(I.planHash(a), I.planHash(b)); });

/* 備份 */
const backup = () => ({ app: 'little-by-little', schemaVersion: 1, exportedAt: 'x', data: { settings: { categories: ['未分類', 'A'] }, wishes: [], goals: [], habits: [], habitLogs: [{ habitId: 'h1', date: '2026-12-01', state: 'full', updatedAt: '2026-12-02' }], tasks: [{ id: 't1', title: 'new', updatedAt: '2026-12-10' }], dayPlans: [], aiDrafts: [] } });
test('備份：格式正確通過並計數', () => { const v = I.validateBackup(backup()); ok(v.ok, v.errors.join()); eq(v.counts.tasks, 1); });
test('備份：別的 App 或缺欄位被拒', () => { ok(!I.validateBackup({ app: 'x', schemaVersion: 1, data: {} }).ok); const b = backup(); delete b.data.tasks; ok(!I.validateBackup(b).ok); });
test('備份：合併以較新的 updatedAt 為準，分類取聯集', () => {
  const cur = { settings: { categories: ['未分類', 'B'] }, wishes: [], goals: [], habits: [], dayPlans: [], aiDrafts: [], habitLogs: [{ habitId: 'h1', date: '2026-12-01', state: 'missed', updatedAt: '2026-12-05' }], tasks: [{ id: 't1', title: 'old', updatedAt: '2026-12-01' }, { id: 't2', title: 'mine', updatedAt: '2026-12-01' }] };
  const m = I.mergeData(cur, backup().data);
  eq(m.tasks.map((t) => t.title).sort(), ['mine', 'new']);
  eq(m.habitLogs[0].state, 'missed');
  eq(m.settings.categories, ['未分類', 'B', 'A']);
});

/* ---------- 資料遷移與版本 ---------- */
test('遷移：缺欄位補齊，原有資料與未知欄位保留', () => {
  const old = { habits: [{ id: 'h1', title: '閱讀', extra: 'x' }], habitLogs: [{ habitId: 'h1', date: '2026-12-01', state: 'full' }], settings: { nickname: 'A' } };
  const s = S.migrate(old);
  eq(s.habits[0].extra, 'x'); eq(s.habitLogs.length, 1); eq(s.settings.nickname, 'A'); eq(s.settings.bufferRatio, 0.2);
  ok(Array.isArray(s.tasks) && Array.isArray(s.goals)); eq(s.schemaVersion, S.SCHEMA_VERSION);
  eq(old.tasks, undefined, '不可改動原物件');
});
test('遷移：依序執行每一步，不跳步', () => {
  const saved = { ...S.MIGRATIONS }; const steps = [];
  // 模擬 v50 → v52 的兩步（只在測試中暫時加入）
  S.MIGRATIONS[50] = (s) => { steps.push(50); s.tasks = s.tasks.map((t) => ({ ...t, a: 1 })); return s; };
  S.MIGRATIONS[51] = (s) => { steps.push(51); s.tasks = s.tasks.map((t) => ({ ...t, b: t.a + 1 })); return s; };
  try {
    const s = S.runMigrations({ tasks: [{ id: 't' }] }, 50, 52);
    eq(steps, [50, 51]); eq(s.tasks[0].b, 2); eq(s.tasks[0].id, 't');
  } finally { for (const k of Object.keys(S.MIGRATIONS)) delete S.MIGRATIONS[k]; Object.assign(S.MIGRATIONS, saved); }
});
test('遷移：比 App 新的資料不降版', () => { eq(S.migrate({ schemaVersion: S.SCHEMA_VERSION + 1, tasks: [] }).schemaVersion, S.SCHEMA_VERSION + 1); });
test('備份：舊版備份會先遷移再匯入', () => { const d = S.upgradeBackupData(backup().data, 1); eq(d.tasks[0].title, 'new'); ok(d.settings.weekdayMinutes === 60); });
test('備份：匯出含 App 版本與資料格式', () => { const b = S.exportBackup(S.emptyState()); eq(b.appVersion, V.APP_VERSION); eq(b.schemaVersion, S.SCHEMA_VERSION); });
test('版本：version.js 與 sw.js 版本一致（更新才會生效）', () => { ok(SW_TEXT.includes(`const VERSION = '${V.APP_VERSION}'`), 'sw.js 的 VERSION 要和 version.js 相同'); });

const fails = results.filter((r) => !r[1]);
document.getElementById('sum').textContent = `${results.length - fails.length} / ${results.length} 通過` + (fails.length ? `，${fails.length} 失敗` : ' ✓');
document.getElementById('out').innerHTML = results.map(([n, p]) => `<li class="${p ? 'pass' : 'fail'}">${p ? '✓' : '✗'} ${n.replace(/</g, '&lt;')}</li>`).join('');
window.__TEST_RESULTS__ = { total: results.length, failed: fails.map((f) => f[0]) };
