import * as P from './plan.js';
import * as S from './store.js';
import * as A from './alarm.js';

/* ---------- small helpers ---------- */
const $ = (id) => document.getElementById(id);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'c') el.style.setProperty('--c', `var(--${v})`);
    else if (k === 'w') el.style.width = Math.max(0, Math.min(100, v)) + '%';
    else if (k === 'value') el.value = v;
    else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const money = (n, cur = 'USD') => (n < 0 ? '−' : '') + (cur === 'PHP' ? '₱' : '$') + ((d) => Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }))(Math.abs(n) % 1 && Math.abs(n) < 1000 ? 2 : 0);
const clock = (m) => { m = ((Math.round(m) % 1440) + 1440) % 1440; const x = Math.floor(m / 60); return `${x % 12 || 12}:${String(m % 60).padStart(2, '0')} ${x < 12 ? 'AM' : 'PM'}`; };
const span = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
const dateText = (day, o = { weekday: 'long', month: 'long', day: 'numeric' }) => new Date(day + 'T12:00:00').toLocaleDateString('en-US', o);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let toastTimer;
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3200); }

/* ---------- data ---------- */
const settings = () => S.get('settings');
const templates = () => S.get('templates', {});
const T = () => settings().targets;
const NAME = (k) => settings()?.names?.[k] || { bro: 'Brother', dog: 'Dog', love: 'Partner' }[k];
const nowT = () => P.localNow(settings().tz);
const dayDoc = (day) => S.get('day:' + day, {});
const editDay = (day, fn) => S.update('day:' + day, {}, fn);
const plan = (day) => P.planFor(day, settings(), templates(), dayDoc(day));
const ledger = (day) => S.get('money:' + day.slice(0, 7), []).filter((e) => !e.del && e.day === day);
const lastDays = (n, day = nowT().day) => Array.from({ length: n }, (_, i) => P.addDays(day, -i));

function check(day, id, s, extra = {}) {
  editDay(day, (d) => { d.status = { ...d.status, [id]: { s, at: nowT().min, ...extra } }; });
  A.hush(); $('alarm').hidden = true;
}
function finish(day, b) {
  check(day, b.id, 'done');
  if (b.care) logCare(b.care);
  if (b.log) moneySheet({ kind: b.log, day, hours: b.log === 'lyft' ? Math.round((b.end - b.start) / 30) / 2 : '' });
  else if (b.id === 'checkin') closeOutSheet(day);
  else toast(`${b.title}: done`);
}
const logCare = (item) => { S.update('care', { items: [], log: [] }, (c) => c.log.push({ id: uid(), item, day: nowT().day })); toast('Logged for today'); };

/* ---------- sheets ---------- */
const sheet = $('sheet');
function openSheet(title, body, buttons, onsubmit) {
  const form = h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); if (onsubmit(Object.fromEntries(new FormData(form))) !== false) sheet.close(); } },
    h('h2', {}, title), body, h('div', { cls: 'row wrap' }, h('button', { cls: 'btn main grow', type: 'submit' }, 'Save'), buttons, h('button', { cls: 'btn plain', type: 'button', onclick: () => sheet.close() }, 'Cancel')));
  sheet.replaceChildren(form);
  if (!sheet.open) sheet.showModal();
  return form;
}
sheet.addEventListener('close', () => render());
const field = (label, name, value, props = {}, tag = 'input') => h('label', { cls: 'field' }, label, h(tag, { name, value: value ?? '', ...props }));
const choose = (label, name, value, options) => { const f = h('label', { cls: 'field' }, label, h('select', { name }, options.map(([v, t]) => h('option', { value: v }, t)))); f.querySelector('select').value = value; return f; };
const NUM = { type: 'number', step: 'any', inputmode: 'decimal' };

const KINDS = [['lyft', 'Lyft'], ['gas', 'Gas'], ['compound', 'Compound account'], ['personal', 'Personal trading account'], ['other', 'Other income']];
function moneySheet(e = {}) {
  const day = e.day || nowT().day;
  const box = h('div', { cls: 'stack' });
  const kind = choose('What is it?', 'kind', e.kind || 'lyft', KINDS);
  const draw = () => {
    const k = kind.querySelector('select').value;
    box.replaceChildren(...{
      lyft: () => [h('div', { cls: 'two' }, field('Made, tips included ($)', 'amount', e.amount, { ...NUM, required: true, min: 0 }), field('Hours', 'hours', e.hours, { ...NUM, min: 0 }))],
      gas: () => [h('div', { cls: 'two' }, field('Paid ($)', 'amount', e.amount, { ...NUM, required: true, min: 0 }), field('Price per gallon', 'price', e.price, NUM)), field('Miles since last fill-up', 'miles', e.miles, NUM)],
      compound: () => [h('div', { cls: 'two' }, field('Points or pips, minus if you lost', 'points', e.points, { ...NUM, required: true }), choose('On', 'unit', e.unit || 'gold', [['gold', 'Gold, 0.01 lots'], ['forex', 'Forex, 0.1 lots']])), field('Result in dollars', 'amount', e.amount, NUM)],
      personal: () => [field('Result in dollars, minus if you lost', 'amount', e.amount, { ...NUM, required: true })],
      other: () => [field('Amount ($)', 'amount', e.amount, { ...NUM, required: true })],
    }[k]());
  };
  kind.addEventListener('change', draw); draw();
  openSheet(e.id ? 'Change entry' : 'Log money', [kind, box, h('div', { cls: 'two' }, field('Day', 'day', day, { type: 'date', required: true }), field('Note', 'note', e.note))],
    e.id && h('button', { cls: 'btn', type: 'button', onclick: () => { S.update('money:' + day.slice(0, 7), [], (l) => { l.find((x) => x.id === e.id).del = true; }); sheet.close(); } }, 'Delete'),
    (v) => {
      const row = { id: e.id || uid(), day: v.day, kind: v.kind, note: v.note || '' };
      for (const k of ['amount', 'hours', 'price', 'miles', 'points']) if (v[k] !== undefined && v[k] !== '') row[k] = Number(v[k]);
      if (v.unit) row.unit = v.unit;
      if (e.id && v.day.slice(0, 7) !== day.slice(0, 7)) { S.update('money:' + day.slice(0, 7), [], (l) => { l.find((x) => x.id === e.id).del = true; }); row.id = uid(); }
      S.update('money:' + v.day.slice(0, 7), [], (l) => { const i = l.findIndex((x) => x.id === row.id); if (i < 0) l.push(row); else l[i] = row; });
      toast('Saved');
    });
}

function blockSheet(day, b, type) {
  const isNew = !b;
  const x = b || { id: uid(), title: '', kind: 'self', alarm: 'nag', t: P.toHM(Math.ceil((nowT().min + 1) / 15) * 15), e: P.toHM(Math.ceil((nowT().min + 1) / 15) * 15 + 30) };
  const raw = !isNew && b.start !== undefined ? { t: P.toHM(b.start), e: P.toHM(b.end) } : x;
  const save = (v, del) => {
    const change = (list) => {
      const i = list.findIndex((y) => y.id === x.id);
      const { start, end, st, ...clean } = x;
      const next = del ? { ...clean, del: true } : { ...clean, title: v.title, kind: v.kind, alarm: v.alarm, note: v.note, say: v.note, t: v.t, e: v.e };
      if (!del && (v.t !== raw.t || v.e !== raw.e)) delete next.after;
      if (i < 0) list.push(next); else list[i] = next;
    };
    if (v.scope === 'always') {
      S.update('templates', {}, (t) => change(t[type].blocks));
      if (dayDoc(day).blocks && dayDoc(day).blocksType === type) editDay(day, (d) => change(d.blocks));
    } else editDay(day, (d) => {
      if (!d.blocks || d.blocksType !== type) { d.blocks = structuredClone(templates()[type].blocks); d.blocksType = type; }
      change(d.blocks);
    });
    if (x.id === 'pickup' && !del && v.t !== raw.t) {
      const at = P.toHM(P.toMin(v.t) + (settings().driveMins || 0));
      if (v.scope === 'always') S.update('settings', {}, (s) => { s.pickup = at; }); else editDay(day, (d) => { d.pickup = at; });
    }
  };
  const status = !isNew && h('div', { cls: 'row wrap' },
    h('button', { cls: 'btn', type: 'button', onclick: () => { sheet.close(); finish(day, b); } }, 'Mark done'),
    h('button', { cls: 'btn', type: 'button', onclick: () => { check(day, b.id, 'skip'); sheet.close(); } }, 'Skip it'),
    b.st && h('button', { cls: 'btn plain', type: 'button', onclick: () => { editDay(day, (d) => { d.status[b.id] = null; }); sheet.close(); } }, 'Clear mark'));
  const form = openSheet(isNew ? 'Add to the day' : b.title, [status,
    field('Name', 'title', x.title, { required: true }),
    h('div', { cls: 'two' }, field('Starts', 't', raw.t, { type: 'time', required: true }), field('Ends', 'e', raw.e, { type: 'time', required: true })),
    h('div', { cls: 'two' },
      choose('Kind', 'kind', x.kind, [['self', 'Me'], ['lyft', 'Lyft'], ['trade', 'Trading'], ['code', 'Code'], ['dog', NAME('dog')], ['love', NAME('love')], ['bro', NAME('bro')], ['biz', 'Business'], ['sleep', 'Sleep']]),
      choose('Alarm', 'alarm', x.alarm || 'once', [['wake', 'Wake me: keeps going'], ['nag', 'Repeat until I answer'], ['once', 'Once'], ['off', 'None']])),
    field('Reminder text', 'note', x.note || x.say),
    choose('Change it for', 'scope', isNew ? 'today' : 'today', [['today', 'This day only'], ['always', `Every "${templates()[type].name}" day`]])],
  !isNew && h('button', { cls: 'btn', type: 'button', onclick: () => { save(Object.fromEntries(new FormData(form)), true); sheet.close(); } }, 'Remove'),
  (v) => { save(v); toast('Saved'); });
}

function closeOutSheet(day) {
  const c = dayDoc(day).checkin || {};
  openSheet('Close out the day', [
    choose('Energy today', 'energy', String(c.energy || 3), [['1', '1, empty'], ['2', '2, low'], ['3', '3, okay'], ['4', '4, good'], ['5', '5, great']]),
    field('One win', 'win', c.win, { rows: 2 }, 'textarea'), field('One miss, and what gets in the way', 'miss', c.miss, { rows: 2 }, 'textarea')], null,
  (v) => { editDay(day, (d) => { d.checkin = { energy: Number(v.energy), win: v.win, miss: v.miss }; d.status = { ...d.status, checkin: { s: 'done', at: nowT().min } }; }); toast('Day closed. Good night.'); });
}

function setupSheet(first) {
  const s = settings();
  const picks = new Set(s.broDays);
  const chips = h('div', { cls: 'row wrap' }, DAYS.map((d, i) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(picks.has(i)), onclick: (e) => { picks.has(i) ? picks.delete(i) : picks.add(i); e.target.setAttribute('aria-pressed', String(picks.has(i))); } }, d)));
  openSheet(first ? 'Two quick things' : 'Settings', [
    h('div', { cls: 'field' }, `Days ${NAME('bro')} usually works`, chips),
    h('div', { cls: 'two' }, field('Usual pickup time', 'pickup', s.pickup, { type: 'time' }), field('Drive to his work, minutes', 'driveMins', s.driveMins, NUM)),
    !first && [
      h('div', { cls: 'two' }, field('Lyft goal a day ($)', 'lyftDay', s.targets.lyftDay, NUM), field('Lyft per hour ($)', 'lyftRate', s.targets.lyftRate, NUM)),
      h('div', { cls: 'two' }, field('Points or pips a day', 'points', s.targets.points, NUM), field('Personal account a day ($)', 'personal', s.targets.personal, NUM)),
      h('div', { cls: 'two' }, choose('Where you are', 'mode', s.mode, [['us', 'US routine'], ['ph', 'Philippines routine']]), choose('Screen', 'theme', s.theme, [['auto', 'Follow the sun'], ['day', 'Always light'], ['night', 'Always dark']])),
      !S.state.preview && S.state.session && h('button', { cls: 'btn plain', type: 'button', onclick: async () => { try { await S.signOut(); sheet.close(); } catch (e) { toast(e.message); } } }, 'Sign out of this device'),
    ]], null,
  (v) => S.update('settings', {}, (x) => {
    x.broDays = [...picks].sort(); x.pickup = v.pickup || x.pickup; x.driveMins = Number(v.driveMins) || 0; x.needsSetup = false;
    if (first) return;
    for (const k of ['lyftDay', 'lyftRate', 'points', 'personal']) x.targets[k] = Number(v[k]) || x.targets[k];
    x.theme = v.theme; x.mode = v.mode; x.tz = v.mode === 'ph' ? 'Asia/Manila' : 'America/New_York';
  }));
}

/* ---------- Today ---------- */
let dayShown = null;
const meter = (v, goal, c) => h('div', { cls: 'meter' }, h('i', { c, w: goal ? (v / goal) * 100 : 0 }));
const cell = (big, goalText, v, goal, c, kind) => h('button', { type: 'button', onclick: () => moneySheet({ kind, day: dayShown }), 'aria-label': `${big}, ${goalText}. Log more.` }, h('b', {}, big), meter(v, goal, c), h('span', { cls: 'soft' }, goalText));

function today() {
  const n = nowT();
  if (!dayShown) dayShown = n.day;
  const isToday = dayShown === n.day, day = dayShown, p = plan(day), doc = dayDoc(day);
  const min = isToday ? n.min : day < n.day ? 9999 : -1;
  const sc = P.score(p, min), t = P.totals(ledger(day)), f = p.facts, g = T();
  const flip = (k, label) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(f[k]), onclick: () => editDay(day, (d) => { d[k] = !f[k]; }) }, label);
  const cur = isToday && P.currentBlock(p, n.min);

  const head = h('header', { cls: 'stack' },
    h('div', { cls: 'row' },
      h('div', { cls: 'grow' }, h('h1', {}, dateText(day)), isToday && h('p', { cls: 'soft num' }, `${clock(n.min)} here, ${clock(P.localNow(settings().herTz).min)} for ${NAME('love')}`)),
      h('button', { cls: 'btn step', type: 'button', 'aria-label': 'Day before', onclick: () => { dayShown = P.addDays(day, -1); render(); } }, '‹'),
      !isToday && h('button', { cls: 'btn plain', type: 'button', onclick: () => { dayShown = null; render(); } }, 'Today'),
      h('button', { cls: 'btn step', type: 'button', 'aria-label': 'Day after', onclick: () => { dayShown = P.addDays(day, 1); render(); } }, '›')));
  const switches = [
    !f.ph && h('div', { cls: 'row wrap' }, flip('bro', `${NAME('bro')} works`), flip('market', 'Markets open'), flip('night', 'Worked a night shift')),
    f.bro && !f.ph && !f.night && h('label', { cls: 'row soft' }, `Pick ${NAME('bro')} up at`, h('input', { type: 'time', value: doc.pickup || settings().pickup, cls: 'chip', onchange: (e) => e.target.value && editDay(day, (d) => { d.pickup = e.target.value; }) }))];

  const card = cur ? nowCard(day, cur, n.min) : isToday && h('section', { cls: 'now' }, h('p', { cls: 'big' }, 'That is the whole day.'), h('p', { cls: 'soft' }, 'Everything is answered. Get some sleep.'));

  const numbers = !f.ph && h('section', { cls: 'trio', 'aria-label': 'Numbers today' },
    cell(money(t.net), `Lyft after gas, goal ${money(g.lyftDay)}`, t.net, g.lyftDay, 'lyft', 'lyft'),
    cell(String(t.points), `points or pips, goal ${g.points}`, t.points, g.points, 'trade', 'compound'),
    cell(money(t.personal), `personal account, goal ${money(g.personal)}`, t.personal, g.personal, 'trade', 'personal'));

  const sleep = P.sleepBefore(p, plan(P.addDays(day, 1)));
  const line = h('ol', { cls: 'day' }, p.blocks.map((b) => {
    const s = b.st && b.st.s, live = isToday && b.start <= n.min && n.min < b.end && s !== 'done' && s !== 'skip';
    const missed = !s && b.end <= min;
    const word = { done: `Done${b.st ? ' at ' + clock(b.st.at) : ''}`, skip: 'Skipped', start: 'In progress', snooze: 'Snoozed' }[s] || (missed ? 'No check-in' : live ? 'Now' : '');
    const extra = [b.goal && `goal ${money(b.goal)}`, b.kind === 'sleep' && sleep && b.id === 'bed' && !f.night && `${span(sleep)} until the alarm`, b.optional && 'optional'].filter(Boolean).join(', ');
    return h('li', { cls: `${s === 'done' ? 'done' : s === 'skip' ? 'skip' : missed ? 'missed' : ''} ${live ? 'is-now' : ''}`, c: b.kind },
      h('time', {}, clock(b.start).replace(' ', ' ')), h('span', { cls: 'dot', 'aria-hidden': 'true' }),
      h('button', { type: 'button', onclick: () => blockSheet(day, b, f.type) }, h('strong', {}, b.title), h('span', { cls: 'tag num' }, [span(b.end - b.start), extra, word].filter(Boolean).join(' · '))));
  }));

  const due = careDue().filter((c) => c.left !== null && c.left <= 2);
  return h('div', { cls: 'split' },
    h('div', { cls: 'cols' }, head, card, numbers,
      isToday && due.length > 0 && h('section', { cls: 'stack' }, h('h2', {}, `${NAME('dog')} needs`), h('div', { cls: 'list' }, due.map(careRow))),
      isToday && taskList(),
      isToday && h('div', { cls: 'row wrap' }, h('button', { cls: 'btn', type: 'button', onclick: () => bedside(true) }, 'Bedside alarm'), !dayDoc(day).checkin && n.min > 1140 && h('button', { cls: 'btn', type: 'button', onclick: () => closeOutSheet(day) }, 'Close out the day'))),
    h('section', { cls: 'stack' },
      h('div', { cls: 'row' }, h('h2', { cls: 'grow' }, templates()[f.type]?.name || 'Your day'), h('span', { cls: 'soft num' }, sc.of ? `${sc.done} of ${sc.of} kept` : '')),
      switches, line, h('button', { cls: 'btn', type: 'button', onclick: () => blockSheet(day, null, f.type) }, 'Add something')));
}

function nowCard(day, { block: b, when }, min) {
  const s = b.st && b.st.s, len = b.end - b.start;
  const long = len >= 45 && b.kind !== 'sleep';
  const next = when === 'next';
  return h('section', { cls: 'now', c: b.kind },
    h('p', { cls: 'soft num' }, next ? `Next, in ${span(b.start - min)}` : `${clock(b.start)} to ${clock(b.end)}, ${span(b.end - min)} left`),
    h('p', { cls: 'big' }, b.title),
    (b.note || b.say) && h('p', { cls: 'soft' }, b.note || b.say),
    !next && h('div', { cls: 'left', 'aria-hidden': 'true' }, h('i', { w: ((min - b.start) / len) * 100 })),
    h('div', { cls: 'row wrap' },
      long && s !== 'start'
        ? h('button', { cls: 'btn main', type: 'button', onclick: () => { check(day, b.id, 'start'); toast('Go.'); } }, next ? 'Start early' : 'Start')
        : h('button', { cls: 'btn main', type: 'button', onclick: () => finish(day, b) }, b.id === 'wake' ? 'I’m up' : 'Done'),
      !next && s !== 'start' && h('button', { cls: 'btn', type: 'button', onclick: () => { check(day, b.id, 'snooze', { until: min + 10 }); toast('I’ll ask again in 10 minutes'); } }, 'In 10 min'),
      h('button', { cls: 'btn plain', type: 'button', onclick: () => check(day, b.id, 'skip') }, 'Skip')));
}

let tasks = null, goals = null, tableError = '';
async function loadTables() {
  if (!S.state.session) return;
  try {
    const d = nowT().day;
    [tasks, goals] = await Promise.all([
      S.readTable('tasks', (q) => q.select('id,title,due_date,horizon,status').eq('status', 'pending').order('due_date', { ascending: false }).limit(60)),
      S.readTable('goals', (q) => q.select('id,title,target_metric,horizon,period_start,period_end').eq('status', 'active').gte('period_end', d).order('period_end')),
    ]);
    tableError = '';
  } catch (e) { tableError = e.message; }
  render();
}
function taskList(all) {
  if (!S.state.session) return null;
  if (!tasks) return tableError ? h('p', { cls: 'soft' }, `Tasks did not load: ${tableError}`) : null;
  const d = nowT().day, shown = all ? tasks : tasks.filter((t) => t.due_date <= d && t.due_date >= P.addDays(d, -3)).slice(0, 5);
  return h('section', { cls: 'stack' }, h('h2', {}, all ? 'Every open task' : 'Tasks from Maghbu'),
    shown.length ? h('div', { cls: 'list' }, shown.map((t) => h('div', { cls: 'row' }, h('span', { cls: 'grow' }, t.title, h('span', { cls: 'soft' }, ` ${dateText(t.due_date, { month: 'short', day: 'numeric' })}`)),
      h('button', { cls: 'btn', type: 'button', onclick: async (e) => {
        e.target.disabled = true;
        const { data, error } = await S.client.from('tasks').update({ status: 'done', completed_at: new Date().toISOString() }).eq('id', t.id).select('id');
        if (error || !data.length) { e.target.disabled = false; toast('That did not save. Check your connection and try again.'); return; }
        tasks = tasks.filter((x) => x !== t); render();
      } }, 'Done')))) : h('p', { cls: 'soft' }, 'Nothing due today.'));
}

/* ---------- Money ---------- */
function moneyTab() {
  const day = nowT().day, g = T();
  const week = Array.from({ length: P.weekday(day) === 0 ? 7 : P.weekday(day) }, (_, i) => P.addDays(day, -i)).reverse();
  const w = P.totals(week.flatMap(ledger)), fills = week.flatMap(ledger).filter((e) => e.kind === 'gas');
  const rows = week.map((d) => [d, P.totals(ledger(d))]);
  const hit = rows.filter(([, t]) => t.personal >= g.personal).length, pts = rows.filter(([, t]) => t.points >= g.points).length;
  const entries = lastDays(14).flatMap(ledger);
  const gas = lastDays(60).flatMap(ledger).filter((e) => e.kind === 'gas');
  const miles = gas.reduce((n, e) => n + (e.miles || 0), 0), paid = gas.filter((e) => e.miles).reduce((n, e) => n + e.amount, 0);
  const need = g.lyftDay * 6;
  const dash = (v, s) => (v ? s : h('span', { cls: 'soft' }, '–'));
  return h('div', { cls: 'split' }, h('div', { cls: 'cols' },
    h('header', { cls: 'row' }, h('h1', { cls: 'grow' }, 'Money'), h('button', { cls: 'btn main', type: 'button', onclick: () => moneySheet() }, 'Log money')),
    h('section', { cls: 'now', c: 'lyft' }, h('p', { cls: 'soft' }, 'Lyft this week, after gas'), h('p', { cls: 'big num' }, money(w.net)), h('div', { cls: 'left' }, h('i', { w: (w.net / need) * 100 })),
      h('p', { cls: 'soft num' }, `Goal ${money(need)} for six days. ${w.hours ? `${money(w.lyft / w.hours)} an hour over ${w.hours} hours.` : 'No Lyft logged yet this week.'}`)),
    h('section', { cls: 'trio' },
      h('div', { cls: 'cell' }, h('b', {}, `${pts} of 5`), h('span', { cls: 'soft' }, `days with ${g.points}+ points or pips`)),
      h('div', { cls: 'cell' }, h('b', {}, `${hit} of ${g.personalDays}`), h('span', { cls: 'soft' }, `days at ${money(g.personal)} on the personal account`)),
      h('div', { cls: 'cell' }, h('b', {}, `${fills.length} of ${g.gasPerWeek}`), h('span', { cls: 'soft' }, `gas fills, ${money(w.gas)} so far`))),
    paid > 0 && h('p', { cls: 'soft num' }, `Gas has cost ${(paid / miles * 100).toFixed(1)}¢ a mile over ${Math.round(miles)} logged miles.`),
    h('section', { cls: 'stack' }, h('h2', {}, 'This week by day'), h('table', {}, h('thead', {}, h('tr', {}, ['Day', 'Lyft', 'Gas', 'Points', 'Personal'].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, rows.map(([d, t]) => h('tr', {}, h('td', {}, DAYS[P.weekday(d)]), h('td', {}, dash(t.lyft, money(t.lyft))), h('td', {}, dash(t.gas, money(t.gas))), h('td', {}, dash(t.points, String(t.points))), h('td', { cls: t.personal < 0 ? 'bad' : '' }, dash(t.personal, money(t.personal))))))))),
  h('section', { cls: 'stack' }, h('h2', {}, 'Last two weeks'), entries.length ? h('div', { cls: 'list' }, entries.map((e) => h('button', { cls: 'item', type: 'button', onclick: () => moneySheet(e) },
    h('span', { cls: 'top' }, h('span', {}, KINDS.find(([k]) => k === e.kind)[1]), h('span', { cls: 'num' }, e.kind === 'compound' ? `${e.points} ${e.unit === 'forex' ? 'pips' : 'points'}${e.amount ? `, ${money(e.amount)}` : ''}` : (e.kind === 'gas' ? '−' : '') + money(e.amount))),
    h('span', { cls: 'soft' }, [dateText(e.day, { weekday: 'short', month: 'short', day: 'numeric' }), e.hours && `${e.hours} hours`, e.price && `$${e.price} a gallon`, e.note].filter(Boolean).join(', '))))) : h('p', { cls: 'soft' }, 'Nothing logged yet. Finishing a Lyft run asks for the amount by itself.')));
}

/* ---------- Goals ---------- */
const usd = (n, cur, rate) => (cur === 'PHP' ? n / rate : n);
const OWNER = { me: 'You', claude: 'Claude', love: 'Partner', later: 'Later' };
const STAT = { todo: 'Not started', doing: 'Working on it', done: 'Finished' };
function goalsTab() {
  const f = S.get('funds'), day = nowT().day, items = f.items.filter((x) => !x.del);
  const target = items.reduce((n, x) => n + usd(x.target, x.cur, f.rate), 0), saved = items.reduce((n, x) => n + usd(Math.min(x.saved, x.target || x.saved), x.cur, f.rate), 0);
  const left = Math.max(0, target - saved), days = Math.max(1, P.daysBetween(day, f.deadline));
  const projects = S.get('projects').items.filter((x) => !x.del), areas = [...new Set(projects.map((x) => x.area))];
  return h('div', { cls: 'split' }, h('div', { cls: 'cols' },
    h('header', {}, h('h1', {}, 'Goals')),
    h('section', { cls: 'now', c: 'sun' }, h('p', { cls: 'soft num' }, `Before ${dateText(f.deadline, { month: 'long', day: 'numeric' })}, ${days} days away`), h('p', { cls: 'big num' }, `${money(Math.round(left))} to go`), h('div', { cls: 'left' }, h('i', { w: (saved / target) * 100 })),
      h('p', { cls: 'soft num' }, `${money(Math.ceil(left / days))} put away each day gets there, on top of rent, food and gas. ${money(Math.round(saved))} saved of ${money(Math.round(target))}.`)),
    h('section', { cls: 'stack' }, h('div', { cls: 'row' }, h('h2', { cls: 'grow' }, 'What the money is for'), h('button', { cls: 'btn', type: 'button', onclick: () => fundSheet() }, 'Add')),
      h('div', { cls: 'list' }, items.map((x) => h('button', { cls: 'item', type: 'button', onclick: () => fundSheet(x) }, h('span', { cls: 'top' }, h('span', {}, x.title), h('span', { cls: 'num soft' }, x.target ? `${money(x.saved, x.cur)} of ${money(x.target, x.cur)}` : 'Set a target')), x.target > 0 && meter(x.saved, x.target, 'sun'), x.note && h('span', { cls: 'soft' }, x.note)))),
      h('p', { cls: 'soft num' }, `Pesos counted at ₱${f.rate} to $1.`)),
    h('section', { cls: 'stack' }, h('h2', {}, 'Dates coming up'), h('div', { cls: 'list' }, S.get('milestones').items.filter((m) => !m.del && m.date >= day).sort((a, b) => a.date.localeCompare(b.date)).map((m) => h('button', { cls: 'item', type: 'button', onclick: () => dateSheet(m) }, h('span', { cls: 'top' }, h('span', {}, m.title), h('span', { cls: 'soft num' }, `${P.daysBetween(day, m.date).toLocaleString()} days`)), h('span', { cls: 'soft' }, [dateText(m.date, { month: 'long', day: 'numeric', year: 'numeric' }), m.note].filter(Boolean).join('. '))))), h('button', { cls: 'btn', type: 'button', onclick: () => dateSheet() }, 'Add a date'))),
  h('div', { cls: 'cols' },
    goals && goals.length > 0 && h('section', { cls: 'stack' }, h('h2', {}, 'Your goals in Maghbu'), h('div', { cls: 'list' }, goals.map((x) => h('div', {}, h('strong', {}, x.title), h('p', { cls: 'soft' }, x.target_metric))))),
    h('section', { cls: 'stack' }, h('div', { cls: 'row' }, h('h2', { cls: 'grow' }, 'Building'), h('button', { cls: 'btn', type: 'button', onclick: () => projectSheet() }, 'Add')),
      areas.map((a) => h('div', { cls: 'stack' }, h('p', { cls: 'soft' }, a), h('div', { cls: 'list' }, projects.filter((x) => x.area === a).map((x) => h('button', { cls: 'item', type: 'button', onclick: () => projectSheet(x) }, h('span', { cls: 'top' }, h('span', {}, x.title), h('span', { cls: x.status === 'done' ? 'good' : 'soft' }, STAT[x.status])), h('span', { cls: 'soft' }, [x.owner === 'love' ? NAME('love') : OWNER[x.owner], x.next].filter(Boolean).join('. ')))))))),
    taskList(true)));
}
const listSheet = (key, x, title, body, read) => openSheet(title, body, x.id && h('button', { cls: 'btn', type: 'button', onclick: () => { S.update(key, { items: [] }, (d) => { d.items.find((y) => y.id === x.id).del = true; }); sheet.close(); } }, 'Remove'),
  (v) => S.update(key, { items: [] }, (d) => { const next = { ...x, ...read(v), id: x.id || uid() }, i = d.items.findIndex((y) => y.id === next.id); if (i < 0) d.items.push(next); else d.items[i] = next; }));
const fundSheet = (x = {}) => listSheet('funds', x, x.title || 'Save for something', [field('Name', 'title', x.title, { required: true }), h('div', { cls: 'two' }, field('Target', 'target', x.target, NUM), choose('Money', 'cur', x.cur || 'USD', [['USD', 'US dollars'], ['PHP', 'Pesos']])), h('div', { cls: 'two' }, field('Saved so far', 'saved', x.saved ?? 0, NUM), field('Add to it now', 'add', '', NUM)), field('Note', 'note', x.note)],
  (v) => ({ title: v.title, target: Number(v.target) || 0, cur: v.cur, saved: (Number(v.saved) || 0) + (Number(v.add) || 0), note: v.note }));
const dateSheet = (x = {}) => listSheet('milestones', x, x.title || 'Add a date', [field('What happens', 'title', x.title, { required: true }), field('When', 'date', x.date, { type: 'date', required: true }), field('Note', 'note', x.note)], (v) => v);
const projectSheet = (x = {}) => listSheet('projects', x, x.title || 'Something to build', [field('Name', 'title', x.title, { required: true }), h('div', { cls: 'two' }, field('Part of', 'area', x.area, { required: true }), choose('Where it stands', 'status', x.status || 'todo', Object.entries(STAT))), choose('Who does it', 'owner', x.owner || 'me', Object.entries({ ...OWNER, love: NAME('love') })), field('Next step', 'next', x.next)], (v) => v);

/* ---------- Dog ---------- */
function careDue() {
  const c = S.get('care'), day = nowT().day;
  return c.items.filter((x) => !x.del).map((x) => { const last = c.log.filter((l) => l.item === x.id && !l.del).map((l) => l.day).sort().pop() || null; return { ...x, last, left: last ? P.daysBetween(day, P.addDays(last, x.every)) : null }; }).sort((a, b) => (a.left ?? 999) - (b.left ?? 999));
}
const careRow = (c) => h('div', { cls: 'row' }, h('button', { cls: 'btn plain grow', type: 'button', style: 'text-align:left;color:inherit;padding-inline:0', onclick: () => careSheet(c) }, c.title, h('span', { cls: c.left !== null && c.left < 0 ? 'bad' : 'soft', style: 'display:block;font-weight:400' },
  c.left === null ? `Every ${c.every} days. When was the last one?` : c.left < 0 ? `${-c.left} days late` : c.left === 0 ? 'Due today' : `Due in ${c.left} days`)), h('button', { cls: 'btn', type: 'button', onclick: () => logCare(c.id) }, 'Did it today'));
const careSheet = (c = {}) => openSheet(c.title || 'Add care', [field('Name', 'title', c.title, { required: true }), h('div', { cls: 'two' }, field('Every how many days', 'every', c.every, { ...NUM, required: true, min: 1 }), field('Last done', 'last', c.last, { type: 'date', max: nowT().day })), field('Note', 'note', c.note)],
  c.id && h('button', { cls: 'btn', type: 'button', onclick: () => { S.update('care', {}, (d) => { d.items.find((y) => y.id === c.id).del = true; }); sheet.close(); } }, 'Remove'),
  (v) => S.update('care', {}, (d) => { const x = { id: c.id || uid(), title: v.title, every: Number(v.every), note: v.note }, i = d.items.findIndex((y) => y.id === x.id); if (i < 0) d.items.push(x); else d.items[i] = x; if (v.last && v.last !== c.last) d.log.push({ id: uid(), item: x.id, day: v.last }); }));
function dogTab() {
  const care = careDue(), days = lastDays(7);
  const walks = days.map((d) => plan(d).blocks.filter((b) => b.kind === 'dog' && b.st?.s === 'done').length);
  const parks = S.get('care').log.filter((l) => l.item === 'park' && days.includes(l.day)).length;
  return h('div', { cls: 'cols', style: 'max-width:640px' }, h('header', { cls: 'row' }, h('h1', { cls: 'grow' }, NAME('dog')), h('button', { cls: 'btn', type: 'button', onclick: () => careSheet() }, 'Add care')),
    h('section', { cls: 'trio' }, h('div', { cls: 'cell' }, h('b', {}, String(walks[0])), h('span', { cls: 'soft' }, 'times out today')), h('div', { cls: 'cell' }, h('b', {}, String(walks.reduce((a, b) => a + b, 0))), h('span', { cls: 'soft' }, 'times out in 7 days')), h('div', { cls: 'cell' }, h('b', {}, `${parks} of 2`), h('span', { cls: 'soft' }, 'dog park trips in 7 days'))),
    h('section', { cls: 'stack' }, h('h2', {}, 'What is due'), h('div', { cls: 'list' }, care.map(careRow)), care.some((c) => c.guess) && h('p', { cls: 'soft' }, 'Bath, nails, ears and teeth are starting guesses. Tap one to set how often.')));
}

/* ---------- Maghbu ---------- */
let who = 'claude', chatLog = [], thinking = false;
function talkTab() {
  const notes = S.get('notes', { items: [] }).items.filter((n) => !n.del);
  const box = h('textarea', { 'aria-label': who === 'claude' ? 'Message for Claude Code' : 'Message for Maghbu', placeholder: who === 'claude' ? 'What should change in the app or the routine?' : 'Ask Maghbu, or tell it a task' });
  const send = async () => {
    const text = box.value.trim(); if (!text || thinking) return;
    box.value = ''; box.blur();
    if (who === 'claude') { S.update('notes', { items: [] }, (d) => d.items.push({ id: uid(), text, day: nowT().day, status: 'new' })); toast('Saved for Claude Code'); return; }
    chatLog.push(['me', text]); thinking = true; render();
    try { chatLog.push(['bot', await S.chat(text)]); loadTables(); } catch (e) { chatLog.push(['bot', `${e.message} Check your tasks before sending it again.`]); }
    thinking = false; render();
  };
  const tab = (id, label) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(who === id), onclick: () => { who = id; render(); } }, label);
  const list = who === 'claude' ? notes.slice(-20).map((n) => [h('div', { cls: 'msg me' }, n.text), h('div', { cls: 'msg' }, n.reply || (n.status === 'done' ? 'Done.' : 'Waiting for Claude Code.'))]) : chatLog.map(([w, t]) => h('div', { cls: `msg ${w === 'me' ? 'me' : ''}` }, t));
  return h('div', { cls: 'cols', style: 'max-width:640px' }, h('h1', {}, 'Maghbu'), h('div', { cls: 'row wrap' }, tab('claude', 'Change the app'), tab('maghbu', 'Talk to Maghbu')),
    h('p', { cls: 'soft' }, who === 'claude' ? 'Notes wait here until you tell Claude Code “check my app notes”. Answers show up under each one.' : 'Same Maghbu as Telegram and Apex OS. It knows your tasks, goals and calendar.'),
    h('div', { cls: 'msgs' }, list, thinking && h('div', { cls: 'msg soft' }, 'Thinking…')),
    who === 'maghbu' && !S.state.session ? h('p', { cls: 'soft' }, 'Sign in to talk to Maghbu.') : h('div', { cls: 'say' }, box, h('button', { cls: 'btn main', type: 'button', onclick: send, disabled: thinking }, who === 'claude' ? 'Save note' : 'Send')));
}

/* ---------- alarms while the app is open ---------- */
const rung = new Set();
function showAlarm(b, day) {
  const el = $('alarm'), audible = A.ring();
  const face = h('div', { cls: 'clock' }, clock(nowT().min).replace(/ .M/, ''));
  el.replaceChildren(face, h('h1', {}, b.title), h('p', {}, b.say || b.note || ''),
    h('button', { cls: 'btn', type: 'button', onclick: () => { bedside(false); if (b.kind === 'lyft' || b.kind === 'trade' || b.kind === 'code') { check(day, b.id, 'start'); toast('Go.'); } else finish(day, b); } }, b.id === 'wake' ? 'I’m up' : 'On it'),
    h('button', { cls: 'btn plain', type: 'button', onclick: () => check(day, b.id, 'snooze', { until: nowT().min + (b.id === 'wake' ? 5 : 10) }) }, b.id === 'wake' ? '5 more minutes' : 'In 10 minutes'),
    !audible && h('p', { cls: 'soft', style: 'color:inherit' }, 'Sound is off until you tap the screen once.'));
  el.hidden = false; el.querySelector('button').focus();
}
function tick() {
  if (!settings()) return;
  const n = nowT(), p = plan(n.day);
  for (const x of P.duePings(p, n.min, 1)) {
    const key = n.day + x.tag; if (rung.has(key)) continue; rung.add(key);
    const b = p.blocks.find((y) => y.id === x.id);
    if (x.tag.endsWith(':end')) { if (!sheet.open) finish(n.day, b); }
    else if (x.level === 'once') toast(x.title);
    else if (!sheet.open || x.level === 'wake') showAlarm(b, n.day);
  }
  const face = document.querySelector('#bedside .clock'); if (face) face.textContent = clock(n.min).replace(/ .M/, '');
  paintSky(n.min);
}
function bedside(on) {
  const el = $('bedside');
  if (!on) { el.hidden = true; el.replaceChildren(); A.keepAwake(false); return; }
  A.arm();
  const n = nowT(), wakeToday = plan(n.day).blocks.find((b) => b.alarm === 'wake' && b.start > n.min), wake = wakeToday || plan(P.addDays(n.day, 1)).blocks.find((b) => b.alarm === 'wake');
  const status = h('p', {}, '');
  el.replaceChildren(h('div', { cls: 'clock' }, clock(n.min).replace(/ .M/, '')), h('p', {}, wake ? `Alarm at ${clock(wake.start)}` : 'No wake-up alarm on the next day'), status, h('button', { cls: 'btn', type: 'button', onclick: () => bedside(false) }, 'Turn off'));
  el.hidden = false;
  A.keepAwake(true).then((ok) => { status.textContent = ok ? 'Leave this open, plugged in, volume up.' : 'This device will not keep the screen on, so use your phone’s own alarm too.'; });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('bedside').hidden) A.keepAwake(true); });

function paintSky(min) {
  const t = settings()?.theme || 'auto', dayTime = t === 'day' || (t === 'auto' && min >= 450 && min < 1080);
  if ((document.documentElement.dataset.sky === 'day') !== dayTime) document.documentElement.dataset.sky = dayTime ? 'day' : 'night';
  document.querySelector('meta[name=theme-color]').content = dayTime ? '#dfeaf3' : '#1c1b33';
}

/* ---------- frame ---------- */
const TABS = {
  today: ['Today', today, 'M12 3v2M5 6l1.4 1.4M19 6l-1.4 1.4M3 15h2M19 15h2M7 15a5 5 0 0 1 10 0M3 19h18'],
  money: ['Money', moneyTab, 'M3 7h18v11H3zM3 11h18M7 15h3'],
  goals: ['Goals', goalsTab, 'M6 21V4M6 4h11l-2.5 4L17 12H6'],
  dog: ['Dog', dogTab, 'M12 12c-2.5 0-5 2.6-5 5 0 1.6 1.2 2.5 2.6 2.5 1 0 1.6-.5 2.4-.5s1.4.5 2.4.5c1.4 0 2.6-.9 2.6-2.5 0-2.4-2.5-5-5-5zM5.500 10.500v1M9 6v1.500M15 6v1.500M18.500 10.500v1'],
  talk: ['Maghbu', talkTab, 'M4 5h16v11H9l-5 4z'],
};
let tab = 'today';
function drawNav() {
  $('nav').replaceChildren(...Object.entries(TABS).map(([id, [label, , d]]) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', d); svg.append(path);
    return h('button', { type: 'button', 'aria-current': tab === id ? 'page' : null, onclick: () => { tab = id; dayShown = null; scrollTo(0, 0); render(); } }, svg, id === 'dog' ? NAME('dog') : label);
  }));
}
function gate() {
  const msg = h('p', { cls: 'bad', role: 'alert' });
  const form = h('form', { cls: 'gate', onsubmit: async (e) => {
    e.preventDefault(); const v = new FormData(form); msg.textContent = '';
    try { await S.signIn(v.get('email'), v.get('password')); boot(); } catch (err) { msg.textContent = err.message === 'Invalid login credentials' ? 'That email or password is not right.' : err.message; }
  } }, h('img', { src: 'icons/icon-192.png', alt: '', width: 88, height: 88 }), h('h1', {}, 'Mii'), h('p', { cls: 'soft' }, 'Use the same Maghbu sign-in as Apex OS.'), field('Email', 'email', '', { type: 'email', autocomplete: 'username', required: true }), field('Password', 'password', '', { type: 'password', autocomplete: 'current-password', required: true }), msg,
  h('button', { cls: 'btn main', type: 'submit' }, 'Sign in'), S.canPreview && h('button', { cls: 'btn', type: 'button', onclick: async () => { await S.startPreview(); boot(); } }, 'Look around without signing in'));
  return form;
}
function banner() {
  const can = !S.state.preview && S.state.session && S.pushState() === 'default';
  return h('div', { cls: 'row wrap' }, h('span', { cls: 'soft grow' }, S.state.preview ? 'Preview on this computer. Nothing here is saved online.' : !S.state.preview && S.needsHomeScreen() ? 'For alarms on iPhone: tap Share, then Add to Home Screen, and open Mii from there.' : S.state.error ? `Not syncing: ${S.state.error}` : !S.state.online ? 'Offline. Changes save here and sync later.' : ''),
    can && h('button', { cls: 'btn main', type: 'button', onclick: async (e) => { e.target.disabled = true; try { await S.enablePush(); toast('Alarms are on for this device'); } catch (err) { toast(err.message); } render(); } }, 'Turn on alarms'),
    h('button', { cls: 'btn plain', type: 'button', onclick: () => setupSheet(false) }, 'Settings'));
}
function render() {
  const main = $('main'), a = document.activeElement;
  if (sheet.open || (main.contains(a) && /^(TEXTAREA|INPUT)$/.test(a.tagName) && a.value && a.type !== 'time' && settings())) return;
  if (!S.state.preview && !S.state.session) { $('nav').hidden = true; main.replaceChildren(gate()); return; }
  if (!settings()) { $('nav').hidden = true; main.replaceChildren(h('div', { cls: 'gate' }, h('h1', {}, 'Getting your routine'), h('p', { cls: 'soft' }, S.state.error || 'Your schedule has not arrived yet. This needs the internet the first time.'), h('button', { cls: 'btn main', type: 'button', onclick: () => S.sync() }, 'Try again'))); return; }
  $('nav').hidden = false; drawNav();
  main.replaceChildren(banner(), TABS[tab][1]());
}
let ticking = false;
function boot() {
  render();
  if (!settings()) return;
  if (settings().needsSetup) setupSheet(true);
  loadTables(); tick(); S.renewPush();
  if (!ticking) { ticking = true; setInterval(tick, 5000); setInterval(render, 30000); }
}
function openBlock(id) { if (!id || !settings()) return; const d = nowT().day, b = plan(d).blocks.find((x) => x.id === id); if (b && !['done', 'skip', 'start'].includes(b.st?.s)) showAlarm(b, d); }

addEventListener('pointerdown', () => A.arm(), { once: true });
S.onChange(() => { if (settings() && !ticking) boot(); else render(); });
if ('serviceWorker' in navigator) {
  if (!S.canPreview || new URLSearchParams(location.search).has('sw')) navigator.serviceWorker.register('sw.js');
  navigator.serviceWorker.addEventListener('message', (e) => openBlock(e.data?.open));
}
if (S.canPreview && localStorage.getItem('mgp:settings')) await S.startPreview(); else await S.start();
boot();
openBlock(new URLSearchParams(location.search).get('block'));
