import * as P from './plan.js';
import * as S from './store.js';
import * as A from './alarm.js';
import * as V from './voice.js';
import * as B from './bank.js';
import { didOn, readDay, record, settle, stopOpen, unsettle } from './did.js';
import { readChange } from './change.js';
import { broDays, readUpdate } from './update.js';
import { addMonth, billCost, billTaken, byDate, dateIn, stillAhead, loanTaken, payState, tidy, slices, splitWeek, bookOf } from './tasks.js';
import { spending, periodOf, periods, breakdown } from './history.js';
import { patterns, tips, reasons } from './patterns.js';
import { tradeDays } from './inbox.js';
import { beganAt, setTime } from './times.js';
import { web, homeOf, groupsOf, circleNames, links } from './web.js';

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
  /* When it began is kept, so the day shows the real time and not the planned one. */
  editDay(day, (d) => { const was = d.status?.[id], from = s === 'start' ? nowT().min : s === 'done' ? was?.from ?? (was?.s === 'start' ? was.at : null) : null; d.status = { ...d.status, [id]: { s, at: nowT().min, ...(from != null && { from }), ...extra } }; });
  A.hush(); $('alarm').hidden = true;
}
const answer = (day, b) => { A.hush(); $('alarm').hidden = true; if (b.ask === 'week') weekSheet(day); else pickupSheet(day); };
function finish(day, b) {
  if (b.ask) { answer(day, b); return; }
  check(day, b.id, 'done');
  if (b.care) logCare(b.care);
  if (b.log) moneySheet({ kind: b.log, day, hours: b.log === 'lyft' ? Math.round((b.end - b.start) / 30) / 2 : '' });
  else if (b.id === 'checkin') closeOutSheet(day);
  else toast(`${b.title}: done`);
}
/* The circle beside each part of the day: fills in, or clears, without opening anything. */
function tickBlock(day, b) {
  if (b.st?.s === 'done') {
    if (b.st.care) editCare(null, (c) => { const l = c.log.find((x) => x.id === b.st.care); if (l) l.del = true; });
    editDay(day, (d) => { d.status[b.id] = null; }); return;
  }
  if (b.ask) { answer(day, b); return; }
  const n = nowT(), log = b.care && !care().log.some((l) => !l.del && l.item === b.care && l.day === day) ? uid() : null;
  if (log) editCare(null, (c) => c.log.push({ id: log, item: b.care, day }));
  /* Filled in later: no made-up time. */
  check(day, b.id, 'done', { at: day === n.day && n.min >= b.start && n.min <= b.end + 15 ? n.min : null, ...(log && { care: log }) });
  toast(b.log ? `${b.title}: done. Use Log money to add what you made.` : `${b.title}: done`);
}
/* A care list belongs to the dog or to one person. */
const care = (pid) => { const p = pid && S.get('people', { items: [] }).items.find((x) => x.id === pid); return pid ? { items: p?.care || [], log: p?.log || [] } : S.get('care', { items: [], log: [] }); };
const editCare = (pid, fn) => (pid ? S.update('people', { items: [] }, (d) => { const p = d.items.find((x) => x.id === pid); p.care ||= []; p.log ||= []; fn({ items: p.care, log: p.log }); }) : S.update('care', { items: [], log: [] }, fn));
const logCare = (item, pid) => { editCare(pid, (c) => c.log.push({ id: uid(), item, day: nowT().day })); toast('Logged for today'); };

/* ---------- folding sections, remembered on each device ---------- */
let folds = {};
try { folds = JSON.parse(localStorage.getItem('mii-folds')) || {}; } catch { /* start with everything as it comes */ }
function fold(id, title, body, { extra, shut = false, small = false } = {}) {
  const open = folds[id] ?? !shut, key = 'fold-' + id.replace(/\W+/g, '-');
  return h('section', { cls: 'stack' }, h('div', { cls: 'row' }, h(small ? 'h3' : 'h2', { cls: small === 'year' ? 'grow year' : 'grow' }, h('button', { cls: 'fold', id: key, type: 'button', 'aria-expanded': String(open), onclick: () => { folds = { ...folds, [id]: !open }; localStorage.setItem('mii-folds', JSON.stringify(folds)); render(); $(key)?.focus(); } }, h('span', { cls: 'chev', 'aria-hidden': 'true' }), h('span', {}, title))), extra), open && body);
}

/* ---------- sheets ---------- */
const sheet = $('sheet');
function openSheet(title, body, buttons, onsubmit, save = 'Save') {
  const form = h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); if (onsubmit(Object.fromEntries(new FormData(form)), e.submitter?.value) !== false) sheet.close(); } },
    h('h2', {}, title), body, h('div', { cls: 'row wrap' }, h('button', { cls: 'btn main grow', type: 'submit' }, save), buttons, h('button', { cls: 'btn plain', type: 'button', onclick: () => sheet.close() }, 'Cancel')));
  sheet.replaceChildren(form);
  if (!sheet.open) sheet.showModal();
  return form;
}
sheet.addEventListener('close', () => render());
const field = (label, name, value, props = {}, tag = 'input') => h('label', { cls: 'field' }, label, h(tag, { name, value: value ?? '', ...props }));
const choose = (label, name, value, options) => { const f = h('label', { cls: 'field' }, label, h('select', { name }, options.map(([v, t]) => h('option', { value: v }, t)))); f.querySelector('select').value = value; return f; };
const NUM = { type: 'number', step: 'any', inputmode: 'decimal' };

const KINDS = [['lyft', 'Lyft'], ['gas', 'Gas'], ['compound', 'Compound account'], ['personal', 'Personal trading account'], ['other', 'Other income'], ['spent', 'Spent']];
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
      spent: () => [h('div', { cls: 'two' }, field('Amount', 'amount', e.php ?? e.amount, { ...NUM, required: true, min: 0 }), choose('Money', 'cur', e.php != null || (!e.id && budget().limits.find((x) => x.id === e.cat)?.cur === 'PHP') ? 'PHP' : 'USD', CUR)), !e.extra && choose('On', 'cat', e.cat || '', [...budget().limits.map((x) => [x.id, x.title]), ['', 'Something else']])].filter(Boolean),
    }[k]());
  };
  kind.addEventListener('change', draw); draw();
  openSheet(e.id ? 'Change entry' : 'Log money', [kind, box, h('div', { cls: 'two' }, field('Day', 'day', day, { type: 'date', required: true }), field('Note', 'note', e.note))],
    e.id && h('button', { cls: 'btn', type: 'button', onclick: () => { S.update('money:' + day.slice(0, 7), [], (l) => { l.find((x) => x.id === e.id).del = true; }); if (e.extra) setExtra(e.extra, { got: '' }); sheet.close(); } }, 'Delete'),
    (v) => {
      const row = { id: e.id || uid(), day: v.day, kind: v.kind, note: v.note || '' };
      for (const k of ['amount', 'hours', 'price', 'miles', 'points']) if (v[k] !== undefined && v[k] !== '') row[k] = Number(v[k]);
      if (v.unit) row.unit = v.unit;
      if (v.cat) row.cat = v.cat;
      if (v.cur === 'PHP') { row.php = row.amount; row.amount = Math.round((row.amount / rate()) * 100) / 100; }
      if (e.extra) Object.assign(row, { extra: e.extra, book: e.book, biz: e.biz });
      if (e.id && v.day.slice(0, 7) !== day.slice(0, 7)) { S.update('money:' + day.slice(0, 7), [], (l) => { l.find((x) => x.id === e.id).del = true; }); row.id = uid(); }
      S.update('money:' + v.day.slice(0, 7), [], (l) => { const i = l.findIndex((x) => x.id === row.id); if (i < 0) l.push(row); else l[i] = row; });
      toast('Saved');
    });
}

const kindList = () => [['self', 'Me'], ['lyft', 'Lyft'], ['trade', 'Trading'], ['code', 'Code'], ['dog', NAME('dog')], ['love', NAME('love')], ['bro', NAME('bro')], ['biz', 'Business'], ['sleep', 'Sleep']];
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
      const at = P.toHM(P.toMin(v.t) + plan(day).drive);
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
      choose('Kind', 'kind', x.kind, kindList()),
      choose('Alarm', 'alarm', x.alarm || 'once', [['wake', 'Wake me: keeps going'], ['nag', 'Repeat until I answer'], ['once', 'Once'], ['off', 'None']])),
    field('Reminder text', 'note', x.note || x.say),
    choose('Change it for', 'scope', isNew ? 'today' : 'today', [['today', 'This day only'], ['always', `Every "${templates()[type].name}" day`]])],
  !isNew && h('button', { cls: 'btn', type: 'button', onclick: () => { save(Object.fromEntries(new FormData(form)), true); sheet.close(); } }, 'Remove'),
  (v) => { save(v); toast('Saved'); });
}

/* ---------- what he really did ---------- */
const didTime = (x) => (x.e == null ? `since ${clock(x.s)}` : `${clock(x.s)} to ${clock(x.e)}`);
const dropDid = (day, id) => editDay(day, (d) => { const x = d.did?.find((y) => y.id === id); if (x) x.del = true; unsettle(d, id); });
function addDid(day, x) { const entry = { id: uid(), title: x.title, kind: x.kind, s: x.s, e: x.e }, blocks = plan(day).blocks; editDay(day, (d) => record(d, entry, blocks)); return entry; }
/* Something still going on, from today or from before midnight. */
function openDid() { const n = nowT(); for (const [day, min] of [[n.day, n.min], [P.addDays(n.day, -1), n.min + 1440]]) if (didOn(dayDoc(day)).some((x) => x.e == null)) return { day, min }; return null; }
function endDid() { const o = openDid(); if (!o) return null; const blocks = plan(o.day).blocks; let x; editDay(o.day, (d) => { x = stopOpen(d, o.min, blocks); }); return x && { ...x, day: o.day }; }
function didSheet(day, x) {
  const n = nowT(), s = x ? x.s : Math.max(0, Math.floor(n.min / 15) * 15 - 60);
  openSheet(x ? x.title : 'Add what you did', [field('What you did', 'title', x?.title, { required: true }), h('div', { cls: 'two' }, field('Started', 's', P.toHM(s), { type: 'time', required: true }), field('Ended, blank if still going', 'e', x ? (x.e == null ? '' : P.toHM(x.e)) : P.toHM(s + 60), { type: 'time' })), choose('Kind', 'kind', x?.kind || 'self', kindList())],
    x && h('button', { cls: 'btn', type: 'button', onclick: () => { dropDid(day, x.id); sheet.close(); } }, 'Remove'),
    (v) => { const from = P.toMin(v.s), to = v.e ? P.toMin(v.e) : null, next = { title: v.title, kind: v.kind, s: from, e: to == null ? null : to <= from ? to + 1440 : to };
      if (!x) addDid(day, next); else { const blocks = plan(day).blocks; editDay(day, (d) => { const y = d.did.find((z) => z.id === x.id); unsettle(d, x.id); Object.assign(y, next); settle(d, y, blocks.map((b) => ({ ...b, st: d.status?.[b.id] || null }))); }); }
      toast('Saved'); });
}
/* Reads a message for things he did. Returns the answer and how to take it back, or null when it is a message for Maghbu. */
function noteDay(text) {
  const n = nowT(), got = readDay(text, { min: n.min, names: settings().names }), on = (day) => (day === n.day ? 'today' : day === P.addDays(n.day, -1) ? 'yesterday' : dateText(day));
  const shifts = broDays(text, { day: n.day, names: settings().names });
  if (shifts.length) {
    const was = shifts.map((x) => [x.date, dayDoc(x.date).bro ?? null]); for (const x of shifts) editDay(x.date, (d) => { d.bro = x.on; });
    const more = noteOwn(text, n, on); return { reply: `Updated ${NAME('bro')}’s days:\n${shifts.map((x) => `${dateText(x.date, { weekday: 'long', month: 'short', day: 'numeric' })}, ${x.on ? 'works' : 'off'}`).join('\n')}${more ? `\n${more.reply}` : ''}`, undo: () => { more?.undo?.(); for (const [d, v] of was) editDay(d, (y) => { y.bro = v; }); } };
  }
  return noteOwn(text, n, on, got);
}
const toldLine = (x) => (x.type === 'did' ? `${x.title}, ${didTime(x)}` : x.type === 'time' ? (x.how === 'up' ? `Woke up, ${clock(x.s)}` : x.how === 'start' ? `${x.title}, started ${clock(x.s)}` : `${x.title}, moved to ${clock(x.s)}`) : x.type === 'skip' ? `${x.title}, didn’t do` : x.type === 'add' ? `${x.title}, added at ${clock(x.s)}` : `${x.title}, done`);
function noteOwn(text, n, on, got = readDay(text, { min: n.min, names: settings().names })) {
  /* A whole stretch of the day told at once: all of it is saved, and the answer lists every line. */
  const whole = readChange(text, { min: n.min, names: settings().names, blocks: plan(n.day).blocks, did: didOn(dayDoc(n.day)) });
  if (whole.story) { const put = whole.items.filter((x) => x.type !== 'keep'), left = whole.left.filter((x) => x.split(' ').length > 3); if (put.length) { applyChange(n.day, put, { text }); const back = lastChange.undo; return { reply: `Updated your day:\n${put.map((x) => toldLine(x) + (x.note ? `. ${x.note}` : '')).join('\n')}${left.length ? `\nNot saved: ${left.join('; ')}` : ''}`, undo: () => back(true) }; } }
  /* Times for what is already in the plan move it, the same as in Change of plans. */
  const told = /\?/.test(text) ? [] : readChange(text, { min: n.min, names: settings().names, blocks: plan(n.day).blocks, did: didOn(dayDoc(n.day)) }).items, times = told.filter((x) => x.type === 'time');
  if (times.length) { applyChange(n.day, told.filter((x) => x.type === 'time' || (x.type === 'did' && !x.guess)), { text }); const back = lastChange.undo; return { reply: `Updated your day:\n${times.map((x) => `${x.title}, ${clock(x.s)}`).join('\n')}`, undo: () => back(true) }; }
  if (got.stop && !openDid()) {
    const b = plan(n.day).blocks.filter((x) => x.st?.s === 'start').pop(); if (!b) return null;
    const was = structuredClone(b.st); check(n.day, b.id, 'done'); return { reply: `Got it. ${b.title}, ${clock(beganAt(b) ?? b.start)} to ${clock(n.min)}.`, undo: () => editDay(n.day, (d) => { d.status[b.id] = was; }) };
  }
  if (told.some((x) => x.type === 'keep') && !told.some((x) => x.type === 'did')) { const x = told.find((y) => y.type === 'keep'); return { reply: `${x.title} is already going, since ${clock(x.s)}.` }; }
  if (got.stop) { const x = endDid(); return x && { reply: `Got it. ${x.title}, ${didTime(x)}.`, undo: () => dropDid(x.day, x.id) }; }
  if (!got.add.length) return null;
  const put = got.add.map((x) => { const day = P.addDays(n.day, -x.back); return { day, ...addDid(day, x) }; });
  const skipped = put.flatMap((x) => plan(x.day).blocks.filter((b) => b.st?.by === x.id && b.st.s === 'skip').map((b) => b.title));
  return { reply: `Updated your day:\n${put.map((x) => `${x.title}, ${didTime(x)}${x.day === n.day ? '' : ', ' + on(x.day)}`).join('\n')}${skipped.length ? `\nMarked as skipped: ${skipped.join(', ')}` : ''}${put.some((x) => x.e == null) ? '\nTell me “I’m done” when it ends.' : ''}`, undo: () => put.forEach((x) => dropDid(x.day, x.id)) };
}

/* ---------- change of plans: he talks, checks what was understood, then saves ---------- */
let lastChange = null;
const Hear = window.SpeechRecognition || window.webkitSpeechRecognition;
const NAMES = () => ['Maghbu', 'Mii', 'Lyft', 'Skyro', 'Apex OS', ...Object.values(settings()?.names || {})].filter((x) => typeof x === 'string').map((x) => new window.SpeechRecognitionPhrase(x, 5));
function micButton(box, say, inSheet = true) {
  if (!Hear) return null;
  const btn = h('button', { cls: 'btn talk', type: 'button', 'aria-pressed': 'false', onclick: () => { if (mic.isOn()) mic.stop(); else mic.go(); } }, 'Talk');
  const mic = V.listener({ Hear, say, here: () => box.isConnected, get: () => box.value, put: (t) => { box.value = t; box.scrollTop = box.scrollHeight; box.dispatchEvent(new Event('heard')); }, local: V.fastOn, phrases: NAMES,
    show: (on) => { btn.textContent = on ? 'Stop' : 'Talk'; btn.setAttribute('aria-pressed', String(on)); } });
  box.addEventListener('input', () => { if (mic.isOn()) { mic.stop(true); say('You are typing now. Tap Talk to go back to your voice.'); } });
  if (inSheet) sheet.addEventListener('close', () => mic.stop(true), { once: true });
  return { btn, ...mic };
}
/* Waits for the last words, then carries on, unless he closed the box meanwhile. */
const afterTalk = (mic, box, fn) => { const go = () => { if (box.isConnected && box.closest('dialog')?.open !== false) fn(box.value.trim()); }; if (mic) mic.finish().then(go); else go(); };
/* On-device voice: faster, and it downloads once, only when he asks. */
function voiceChoice() {
  const out = h('div', { cls: 'row wrap', hidden: true }); if (!Hear) return out;
  const draw = (state, note) => {
    if (state !== 'available' && state !== 'downloadable') { out.hidden = !note; out.replaceChildren(h('span', { cls: 'soft' }, note || '')); return; }
    const on = state === 'available' && V.fastOn(); out.hidden = false;
    const b = h('button', { cls: 'btn', type: 'button', onclick: async () => {
      if (on) { V.setFast(false); draw(state); return; }
      if (state === 'downloadable') { b.disabled = true; b.textContent = 'Downloading…'; if (!await V.getFast(Hear)) { draw(state, 'The download did not work. Your normal voice still does.'); return; } }
      V.setFast(true); draw('available');
    } }, on ? 'Go back to normal voice' : state === 'available' ? 'Use fast voice' : 'Download fast voice');
    out.replaceChildren(b, h('span', { cls: 'soft grow' }, note || (on ? 'Fast voice is on. What you say stays on this computer.' : 'Runs on this computer, so words show up sooner. It may mishear more, and you can switch back.')));
  };
  V.fastState(Hear).then((s) => draw(s)); return out;
}
function changeSheet(day, text = '') {
  const box = h('textarea', { name: 'text', rows: 5, value: text, required: true, 'aria-label': 'What changed', placeholder: `Didn’t drive, still coding. Walked ${NAME('dog')} and she’s been fed.` });
  const line = h('p', { cls: 'soft', role: 'status' }, Hear ? 'Tap Talk and say what really happened, or type it. Your browser’s voice service turns it into text.' : 'Say it with the microphone on your keyboard, or type it.');
  const mic = micButton(box, (t) => { line.textContent = t; });
  openSheet('Change of plans', [line, h('div', { cls: 'say' }, box)], mic?.btn, () => { afterTalk(mic, box, (text) => {
    const n = nowT(), got = readChange(text, { min: n.min, names: settings().names, blocks: plan(day).blocks, did: didOn(dayDoc(day)) });
    if (!got.items.length) { line.textContent = 'I could not tell what changed. Try naming the thing, like “didn’t drive” or “walked the dog at 8”.'; return; }
    checkSheet(day, text, got); }); return false;
  }, 'Next');
  box.focus();
}
const TIME_ASK = { up: 'Up at', start: 'Started', shift: 'New time' };
const timeWord = () => (x) => (x.how === 'up' ? 'When you really got up' : `${x.how === 'start' ? 'Started then' : 'Moves to then'}, instead of ${clock(x.was)}`);
/* Reads the times he corrected. The end he did not give is worked out when it is saved. */
const timed = (x, i, v) => { const s = P.toMin(v[`s-${i}`]); return { ...x, s, e: s === x.s ? x.e : undefined }; };
function checkSheet(day, text, { items, left }) {
  const word = { time: timeWord(), skip: 'Didn’t do', done: 'Done', did: 'What you did', add: 'Add to today', keep: 'Already there', stop: 'Finished' };
  const row = (x, i) => h('div', { cls: 'chg' }, h('label', { cls: 'row' }, h('input', { type: 'checkbox', name: `on-${i}`, checked: true }), h('span', { cls: 'grow' }, h('strong', {}, x.title), h('span', { cls: 'soft', style: 'display:block' }, [x.type === 'time' ? word.time(x) : word[x.type], x.back ? 'Yesterday' : '', x.note, x.type === 'keep' && `Since ${clock(x.s)}`, x.guess && 'The time is a guess, fix it here'].filter(Boolean).join('. ')))),
    x.type === 'time' && field(TIME_ASK[x.how], `s-${i}`, P.toHM(x.s), { type: 'time', required: true }), (x.type === 'did' || x.type === 'add') && h('div', { cls: 'two' }, field('Starts', `s-${i}`, P.toHM(x.s), { type: 'time', required: true }), field(x.type === 'did' ? 'Ended, blank if still going' : 'Ends', `e-${i}`, x.e == null ? '' : P.toHM(x.e), { type: 'time', required: x.type === 'add' })));
  openSheet('Is this right?', [h('p', { cls: 'soft' }, 'Uncheck anything that is wrong.'), h('div', { cls: 'stack' }, items.map(row)), left.length > 0 && h('p', { cls: 'soft' }, `Not used: ${left.join('; ')}.`), items.some((x) => x.type === 'skip') && choose('What got in the way? Only if you want to say', 'why', '', [['', 'Skip this'], ...WHY.map((x) => [x, x])])],
    h('button', { cls: 'btn', type: 'button', onclick: () => changeSheet(day, text) }, 'Back'),
    (v) => {
      const picked = items.map((x, i) => { if (!v[`on-${i}`]) return null; if (!v[`s-${i}`]) return x; if (x.type === 'time') return timed(x, i, v); const s = P.toMin(v[`s-${i}`]), e = v[`e-${i}`] ? P.toMin(v[`e-${i}`]) : null; return { ...x, s, e: e == null ? null : e <= s ? e + 1440 : e }; }).filter((x) => x && x.type !== 'keep');
      if (picked.length) { applyChange(day, picked, { text, why: v.why || '' }); toast('Your day is updated'); } else toast('Nothing changed');
    });
}
const WHY = ['Kept working on something else', 'Tired or needed rest', 'Family needed me', 'Ran out of time', 'Did not feel like it', 'Something came up', 'Changed my mind'];
const NO_LOG = { items: [] };
function applyChange(day, items, { text = '', why = '' } = {}) {
  const logId = uid(); S.update('changes', NO_LOG, (d) => { d.items.push({ id: logId, day, at: nowT().min, on: nowT().day, text, why, items: items.map(({ type, title, kind, s, e, note, back }) => ({ type, title, kind, s, e, note, back })) }); });
  const before = {}, undo = [], mark = (id, st) => editDay(day, (d) => { if (!(id in before)) before[id] = structuredClone(d.status?.[id] ?? null); d.status = { ...d.status, [id]: st(d.status?.[id]) }; });
  for (const x of items.filter((y) => y.type === 'skip')) mark(x.block, () => ({ s: 'skip', at: null, ...(x.moved && { moved: true }), ...(x.note && { note: x.note }) }));
  for (const x of items.filter((y) => y.type === 'done')) mark(x.block, (o) => ({ ...(o?.s === 'done' ? o : { s: 'done', at: null }), ...(x.note && { note: x.note }) }));
  for (const x of items.filter((y) => y.type === 'time')) {
    const p = plan(day), b = p.blocks.find((y) => y.id === x.block); if (!b) continue;
    const old = structuredClone(dayDoc(day).status?.[x.block] ?? null); let was = null; if (!(x.block in before)) before[x.block] = old;
    editDay(day, (d) => { d.status ||= {}; const row = ownBlocks(d, day).find((y) => y.id === x.block); if (row) was = { t: row.t, e: row.e }; if (row) setTime(d, p.blocks, x, day === nowT().day ? nowT().min : 1440); });
    if (was) undo.push(() => editDay(day, (d) => { const row = d.blocks.find((y) => y.id === x.block); if (row) Object.assign(row, was); }));
  }
  if (items.some((x) => x.type === 'stop')) { const o = endDid(); if (o) undo.push(() => editDay(o.day, (d) => { unsettle(d, o.id); d.did.find((y) => y.id === o.id).e = null; })); }
  /* Finished things first, so the one still going on stays open. */
  for (const x of items.filter((y) => y.type === 'did').sort((a, b) => (a.e == null) - (b.e == null))) {
    const on = P.addDays(day, -(x.back || 0)), open = x.e == null ? didOn(dayDoc(on)).filter((y) => y.e == null && y.s <= x.s).map((y) => y.id) : [], keep = x.e == null ? [] : didOn(dayDoc(on)).filter((y) => y.e == null).map((y) => y.id);
    const made = addDid(on, x);
    /* A short thing in the middle does not end what he is still doing. */
    if (keep.length) editDay(on, (d) => { for (const y of d.did) if (keep.includes(y.id)) { unsettle(d, y.id); y.e = null; } });
    if (x.note) editDay(on, (d) => { d.did.find((y) => y.id === made.id).note = x.note; });
    undo.push(() => { dropDid(on, made.id); editDay(on, (d) => { for (const y of d.did) if (open.includes(y.id)) { unsettle(d, y.id); y.e = null; } }); });
  }
  for (const x of items.filter((y) => y.type === 'add')) {
    const id = uid(), type = plan(day).facts.type;
    editDay(day, (d) => { if (!d.blocks || d.blocksType !== type) { d.blocks = structuredClone(templates()[type].blocks); d.blocksType = type; } d.blocks.push({ id, title: x.title, kind: x.kind, alarm: 'nag', t: P.toHM(x.s), e: P.toHM(x.e) }); });
    undo.push(() => editDay(day, (d) => { const b = d.blocks.find((y) => y.id === id); if (b) b.del = true; }));
  }
  undo.push(() => S.update('changes', NO_LOG, (d) => { const x = d.items.find((y) => y.id === logId); if (x) x.del = true; }));
  lastChange = { day, undo: (quiet) => { for (const f of undo.reverse()) f(); editDay(day, (d) => { for (const [id, st] of Object.entries(before)) d.status[id] = st; }); lastChange = null; if (quiet === true) return; render(); toast('Taken back'); } };
}

/* Planned against real, over the last four weeks. */
let allPatterns = false;
function patternsPart() {
  const n = nowT(), days = lastDays(28).map((d) => ({ day: d, doc: dayDoc(d), blocks: plan(d).blocks, min: d === n.day ? n.min : 1440 })), usual = new Set(Object.values(templates()).flatMap((t) => t.blocks.map((b) => b.id))), p = patterns(days, usual), log = HAVE(S.get('changes', NO_LOG).items).slice().reverse(), why = reasons(log), told = tips(p.list), shown = allPatterns ? p.list : p.list.filter((r) => r.skipped || r.quiet || r.moved).slice(0, 5);
  const word = { skip: 'Didn’t do', done: 'Did', did: 'Did', add: 'Added', stop: 'Finished' };
  const said = (c) => c.items.map((x) => `${x.moved || /^Moved/.test(x.note || '') ? 'Moved' : word[x.type]}: ${x.title}${x.s != null ? ` at ${clock(x.s % 1440)}` : /^Moved/.test(x.note || '') ? x.note.slice(5) : ''}`).join(', ');
  return fold('patterns', 'Your patterns', [
    h('p', { cls: 'soft' }, p.days < 3 ? `${p.days} ${p.days === 1 ? 'day' : 'days'} logged so far. Mii starts pointing out habits after 3, and gets better with every day you log.` : `From the last ${p.days} days you logged.${p.closed ? ` Your energy averages ${p.energy.toFixed(1)} of 5.` : ''}`),
    told.length > 0 && h('div', { cls: 'list' }, told.map((x) => h('p', {}, x))),
    shown.length > 0 && h('div', { cls: 'list' }, shown.map((r) => h('div', { cls: 'item' }, h('span', { cls: 'top' }, h('span', {}, r.title), h('span', { cls: 'num soft' }, `${r.kept} of ${r.planned} kept`)), meter(r.kept, r.planned, r.kind), h('span', { cls: 'soft' }, [r.skipped && `Skipped ${r.skipped}`, r.moved && `moved ${r.moved}`, r.quiet && `${r.quiet} with no answer`, r.instead && `usually ${r.instead} instead`].filter(Boolean).join(', ') || 'Never missed')))),
    p.list.length > shown.length || allPatterns ? h('button', { cls: 'btn plain', type: 'button', onclick: () => { allPatterns = !allPatterns; render(); } }, allPatterns ? 'Show less' : `See all ${p.list.length}`) : null,
    why.length > 0 && h('p', { cls: 'soft' }, `What got in the way: ${why.map(([k, c]) => `${k.toLowerCase()} (${c})`).join(', ')}.`),
    log.length > 0 && fold('changelog', `Changes of plans, ${log.length}`, h('div', { cls: 'list' }, log.slice(0, 20).map((c) => h('div', { cls: 'item' }, h('span', { cls: 'soft num' }, `${dateText(c.day, { weekday: 'short', month: 'short', day: 'numeric' })}, ${clock(c.at)}${c.why ? `. ${c.why}` : ''}`), c.text && h('span', {}, `“${c.text}”`), h('span', { cls: c.text ? 'soft' : '' }, said(c))))), { shut: true, small: true })]);
}
/* The start and the end of the day. One box takes everything he says, he checks it, and it goes where it belongs. */
const TALK = {
  close: { title: 'Close out the day', ask: 'How did today go?', hint: 'Say everything: what you did, what you didn’t, your energy, a win, a miss, money, and anything for tomorrow, this week or later.', eg: 'Energy was a 4. Didn’t drive, coded from 12 to 5. Spent $40 on groceries. Tomorrow I need to call the bank at 10. My win was…' },
  start: { title: 'Start the day', ask: 'What’s the plan today?', hint: 'Say how you feel, the main thing for today, and anything you need to do today or later.', eg: 'I feel good. Main thing is finishing the site. I need to call the bank at 10 and buy dog food.' },
};
function closePart(day, min) {
  const c = dayDoc(day).checkin, late = min >= 1140, today = day === nowT().day;
  if (c) return h('button', { cls: 'close done', type: 'button', onclick: () => closeOutSheet(day) }, h('strong', {}, `Day closed, energy ${c.energy} of 5`), c.win && h('span', {}, `Win: ${c.win}`), c.miss && h('span', {}, `Miss: ${c.miss}`), dayNotes(day), h('span', { cls: 'soft' }, 'Tap to change it or add more'));
  return h('section', { cls: `close ${late ? 'late' : ''}` }, h('h2', {}, today ? 'Close out the day' : `Close out ${dateText(day, { weekday: 'long' })}`), h('p', { cls: 'soft' }, late ? 'Talk or type your whole day. Mii fills in the rest.' : 'Do this before bed. Talk or type your whole day, and Mii fills in the rest.'), h('button', { cls: `btn ${late ? 'main' : ''}`, type: 'button', onclick: () => closeOutSheet(day) }, late ? 'Close out the day' : 'Do it now'));
}
function startPart(day) {
  const c = dayDoc(day).start;
  if (c) return h('button', { cls: 'close done', type: 'button', onclick: () => talkSheet(day, 'start') }, h('strong', {}, c.focus ? `Today: ${c.focus}` : 'Day started'), h('span', { cls: 'soft' }, `Energy ${c.energy} of 5 this morning. Tap to add more`));
  return h('section', { cls: 'close late' }, h('h2', {}, 'Start the day'), h('p', { cls: 'soft' }, 'Talk or type what is on for today. Mii puts it in your plan.'), h('button', { cls: 'btn main', type: 'button', onclick: () => talkSheet(day, 'start') }, 'Start the day'));
}
const dayNotes = (day) => HAVE(dayDoc(day).notes).map((n) => h('span', {}, `Note: ${n.text}`));
const ENERGY = [['1', '1, empty'], ['2', '2, low'], ['3', '3, okay'], ['4', '4, good'], ['5', '5, great']];
/* Closed already: change the answers, or say more. */
function closeOutSheet(day) {
  const c = dayDoc(day).checkin; if (!c) { talkSheet(day, 'close'); return; }
  openSheet('Close out the day', [choose('Energy today', 'energy', String(c.energy || 3), ENERGY), field('One win', 'win', c.win, { rows: 2 }, 'textarea'), field('One miss, and what gets in the way', 'miss', c.miss, { rows: 2 }, 'textarea')],
    h('button', { cls: 'btn', type: 'button', onclick: () => talkSheet(day, 'close') }, 'Say more'),
    (v) => { editDay(day, (d) => { d.checkin = { ...d.checkin, energy: Number(v.energy), win: v.win, miss: v.miss }; }); toast('Saved'); });
}
function talkSheet(day, mode, text = '') {
  const w = TALK[mode], box = h('textarea', { name: 'text', rows: 9, value: text, 'aria-label': w.ask, placeholder: w.eg });
  const line = h('p', { cls: 'soft', role: 'status' }, Hear ? 'Tap Talk, or type it.' : 'Type it, or use the microphone on your keyboard.');
  const mic = micButton(box, (t) => { line.textContent = t; });
  openSheet(w.title, [h('p', {}, w.hint), h('div', { cls: 'say big' }, box), line, Hear && h('p', { cls: 'soft' }, 'Your browser’s voice service turns what you say into text.')], mic?.btn, () => { afterTalk(mic, box, (t) => reviewSheet(day, mode, t)); return false; }, 'Next');
  box.focus(); if (!text) mic?.go();
}
const WHERE = [['task', 'Task list'], ['week', 'This week, any day'], ['plan', 'That day’s plan'], ['date', 'Dates coming up'], ['goal', 'What we’re working on'], ['note', 'Just a note']];
const nearDay = (d) => { const n = nowT().day; return d === n ? 'today' : d === P.addDays(n, 1) ? 'tomorrow' : dateText(d, { weekday: 'short', month: 'short', day: 'numeric' }); };
const whenSaid = (d) => (!d ? 'no date yet' : d.length === 4 ? `any time in ${d}` : d.length === 7 ? dateText(d + '-15', { month: 'long', year: 'numeric' }) : nearDay(d));
function reviewSheet(day, mode, text) {
  const n = nowT(), min = day === n.day ? n.min : 1439, live = budget(), old = dayDoc(day)[mode === 'close' ? 'checkin' : 'start'] || {};
  const got = readUpdate(text, { day, min, mode, names: settings().names, blocks: plan(day).blocks, did: didOn(dayDoc(day)), blocksOn: (d) => plan(d).blocks, tasks: openTasks(), bills: live.bills, owed: live.owed, funds: HAVE(S.get('funds', { items: [] }).items), limits: live.limits, milestones: HAVE(S.get('milestones', { items: [] }).items), projects: HAVE(S.get('projects', { items: [] }).items) });
  const cur = (x) => money(x.amount, x.cur), what = { time: timeWord(), skip: () => 'Didn’t do', done: () => 'Done', did: () => 'What you did', add: () => 'Add to today', keep: () => 'Already there', stop: () => 'Finished', finish: () => 'Check off your task list', project: () => 'Mark finished in what we’re working on', bill: (x) => `Mark paid for ${monthName(payState(live.bills.find((b) => b.id === x.id)?.paid, monthOf(day)).next, { month: 'long' })}${x.amount ? `, really cost ${money(x.amount, live.bills.find((b) => b.id === x.id)?.cur)}` : ''}`, save: (x) => `Add ${cur(x)} to what you saved`, money: (x) => (x.kind === 'compound' ? 'Log on the compound account' : `Log ${cur(x)}, ${KINDS.find(([k]) => k === x.kind)[1].toLowerCase()}`), bro: (x) => `${x.on ? 'Works' : 'Off'} ${nearDay(x.date)}`, pickup: (x) => `${cap(nearDay(x.date))} at ${clock(x.s)}`, wake: (x) => `Alarm ${nearDay(x.date)} at ${clock(x.s)}`, redate: (x) => `Move the date to ${whenSaid(x.date)}`, off: (x) => `Skip it ${nearDay(x.date)}`,
    task: (x) => (x.week ? 'Task, any day this week' : `Task, ${whenSaid(x.date)}`), plan: (x) => `In the plan ${nearDay(x.date)}, ${clock(x.s)}`, date: (x) => `Dates coming up, ${whenSaid(x.date)}`, goal: (x) => `What we’re working on, ${whenSaid(x.date)}`, note: () => 'Kept as a note on this day' };
  /* Talk that is not a job is shown, folded and unchecked, so he can still file it. */
  const items = [...got.items.filter((x) => x.type !== 'keep'), ...got.talk.map((t) => ({ type: 'note', title: t, talk: true }))], known = got.items.filter((x) => x.type === 'keep' && x.note), soon = mode === 'close' ? P.addDays(day, 1) : day;
  const row = (x, i) => {
    const line = h('span', { cls: 'soft', style: 'display:block' }), name = h('strong', {}, x.title), tell = (y) => { line.textContent = [what[y.type](y), y.back ? 'Yesterday' : '', y.note, y.guess && 'The time is a guess, fix it here'].filter(Boolean).join('. '); if (x.talk && !line.closest('.chg')?.querySelector('input').checked) line.textContent = 'Not saved. Check it to keep it'; };
    tell(x);
    const body = [h('label', { cls: 'row' }, h('input', { type: 'checkbox', name: `on-${i}`, checked: !x.talk }), h('span', { cls: 'grow' }, name, line))];
    if (x.type === 'time') body.push(field(TIME_ASK[x.how], `s-${i}`, P.toHM(x.s), { type: 'time', required: true }));
    if (x.type === 'did' || x.type === 'add') body.push(h('div', { cls: 'two' }, field('Starts', `s-${i}`, P.toHM(x.s), { type: 'time', required: true }), field(x.type === 'did' ? 'Ended, blank if still going' : 'Ends', `e-${i}`, x.e == null ? '' : P.toHM(x.e), { type: 'time', required: x.type === 'add' })));
    if (WHERE.some(([k]) => k === x.type)) {
      const time = h('div', { cls: 'two' }, field('Starts', `s-${i}`, P.toHM(x.s ?? 720), { type: 'time' }), field('Ends', `e-${i}`, P.toHM(x.e ?? 750), { type: 'time' })), at = field(x.date && x.date.length < 10 ? `Exact day, or leave blank for ${whenSaid(x.date)}` : 'Day', `day-${i}`, x.date?.length === 10 ? x.date : '', { type: 'date' });
      const more = h('details', {}, h('summary', {}, 'Change'), h('div', { cls: 'stack' }, field('What', `title-${i}`, x.title), choose('Put it in', `type-${i}`, x.week ? 'week' : x.type, WHERE), at, time));
      const draw = () => { const y = moved(x, i, Object.fromEntries(new FormData(more.closest('form'))), soon); name.textContent = y.title; at.hidden = y.type === 'note' || Boolean(y.week); time.hidden = y.type !== 'plan'; tell(y); };
      more.addEventListener('input', draw); at.hidden = x.type === 'note' || Boolean(x.week); time.hidden = x.type !== 'plan'; body.push(more); if (x.talk) body[0].querySelector('input').addEventListener('change', draw);
    }
    return h('div', { cls: 'chg' }, body);
  };
  const skips = Boolean(got.why) || items.some((x) => x.type === 'skip' && !x.moved), sure = items.filter((x) => !x.talk).length, energy = String(got.energy || old.energy || 3);
  openSheet('Is this right?', [
    choose(mode === 'close' ? 'Energy today' : 'Energy this morning', 'energy', energy, ENERGY), !got.energy && !old.energy && h('p', { cls: 'soft' }, 'You did not say your energy, so pick it here.'), got.guess && h('p', { cls: 'soft' }, 'Your energy is a guess from how you said it felt.'),
    mode === 'close' ? [field('One win', 'win', got.win || old.win, { rows: 2 }, 'textarea'), field('One miss, and what gets in the way', 'miss', got.miss || old.miss, { rows: 2 }, 'textarea')] : field('The main thing today', 'focus', got.focus || old.focus || items.find((x) => (x.type === 'plan' || x.type === 'task') && x.date === day)?.title, {}),
    skips && choose('What got in the way', 'why', got.why || '', [['', 'Skip this'], ...WHY.map((x) => [x, x])]),
    sure > 0 ? [h('h3', {}, 'What I’ll fill in'), h('p', { cls: 'soft' }, 'Uncheck anything that is wrong.'), h('div', { cls: 'stack' }, items.slice(0, sure).map(row))] : text && h('p', { cls: 'soft' }, 'Nothing else to fill in from what you said.'),
    known.length > 0 && h('p', { cls: 'soft' }, `Already in Mii: ${[...new Set(known.map((x) => x.title))].join(', ')}.`),
    items.length > sure && h('details', { cls: 'talk' }, h('summary', {}, `Just talking, not saved as anything, ${items.length - sure}`), h('div', { cls: 'stack' }, items.slice(sure).map((x, i) => row(x, sure + i))))],
    h('button', { cls: 'btn', type: 'button', onclick: () => talkSheet(day, mode, text) }, 'Back'),
    (v) => {
      const picked = items.map((x, i) => {
        if (!v[`on-${i}`] || x.type === 'keep') return null;
        if (v[`type-${i}`]) return moved(x, i, v, soon);
        if (!v[`s-${i}`]) return x;
        if (x.type === 'time') return timed(x, i, v);
        const s = P.toMin(v[`s-${i}`]), e = v[`e-${i}`] ? P.toMin(v[`e-${i}`]) : null; return { ...x, s, e: e == null ? null : e <= s ? e + 1440 : e };
      }).filter(Boolean);
      applyUpdate(day, mode, picked, { text, why: v.why || '', energy: Number(v.energy), win: v.win?.trim(), miss: v.miss?.trim(), focus: v.focus?.trim() });
      toast(mode === 'close' ? 'Day closed. Good night.' : 'Day started. Go get it.');
    }, mode === 'close' ? 'Close the day' : 'Start the day');
}
/* What he changed under "Change". A plan needs a day; without one it is a task. */
function moved(x, i, v, soon) {
  if (v[`type-${i}`] === 'week') return { type: 'task', week: true, title: v[`title-${i}`].trim() || x.title, kind: x.kind || 'self', date: P.addDays(P.weekOf(soon), 6) };
  const type = v[`type-${i}`], title = v[`title-${i}`].trim() || x.title, date = v[`day-${i}`] || (x.date?.length < 10 && (type === 'date' || type === 'goal') ? x.date : ''), s = P.toMin(v[`s-${i}`] || '12:00'), e = P.toMin(v[`e-${i}`] || '12:30');
  return { type, title, kind: x.kind || 'self', date: type === 'goal' ? date : date || soon, ...(type === 'plan' && { s, e: e <= s ? e + 1440 : e }) };
}
const ownBlocks = (d, day) => { const type = plan(day).facts.type; if (!d.blocks || d.blocksType !== type) { d.blocks = structuredClone(templates()[type].blocks); d.blocksType = type; } return d.blocks; };
function applyUpdate(day, mode, items, { text, why, energy, win, miss, focus }) {
  const undo = [], n = nowT(), put = (key, fallback, list, row) => { S.update(key, fallback, (d) => { (d[list] ||= []).push(row); }); undo.push(() => S.update(key, fallback, (d) => { const x = d[list].find((y) => y.id === row.id); if (x) x.del = true; })); };
  const change = (key, fallback, list, id, fn) => { let was; S.update(key, fallback, (d) => { const x = d[list].find((y) => y.id === id); if (!x) return; was = structuredClone(x); fn(x, d); }); if (was) undo.push(() => S.update(key, fallback, (d) => { const x = d[list].find((y) => y.id === id); for (const k of Object.keys(x)) if (!(k in was)) x[k] = null; Object.assign(x, was); })); };
  const dayField = (on, key, value) => { const was = dayDoc(on)[key] ?? null; editDay(on, (d) => { d[key] = value; }); undo.push(() => editDay(on, (d) => { d[key] = was; })); };
  /* Days that change type (his brother working or not) go first, so plans land in the right one. */
  for (const x of items.filter((y) => y.type === 'bro')) dayField(x.date, 'bro', x.on);
  /* Closing out after midnight: "add to today" means the day that just began. */
  const past = day < n.day, own = items.filter((x) => ['time', 'skip', 'done', 'did', 'stop'].includes(x.type) || (x.type === 'add' && !past));
  if (own.length) { applyChange(day, own, { text, why }); const back = lastChange.undo; undo.push(() => back(true)); }
  for (const x of items) {
    if (x.type === 'task') { if (!openTasks().some((t) => t.title.toLowerCase() === x.title.toLowerCase())) put('taskNotes', NO_NOTES, 'mine', { id: uid(), title: x.title, due_date: x.date, status: 'pending', day: n.day, ...(x.week && { week: true }) }); }
    else if (x.type === 'plan' || (x.type === 'add' && past)) { const on = x.date || n.day, id = uid(); editDay(on, (d) => { ownBlocks(d, on).push({ id, title: x.title, kind: x.kind || 'self', alarm: 'nag', t: P.toHM(x.s), e: P.toHM(x.e) }); }); undo.push(() => editDay(on, (d) => { const b = d.blocks?.find((y) => y.id === id); if (b) b.del = true; })); }
    else if (x.type === 'date') put('milestones', { items: [] }, 'items', { id: uid(), title: x.title, date: x.date, note: '' });
    else if (x.type === 'goal') put('projects', { items: [] }, 'items', { id: uid(), title: x.title, area: 'Personal', status: 'todo', owner: 'me', next: '', by: x.date });
    else if (x.type === 'note') put('day:' + day, {}, 'notes', { id: uid(), text: x.title });
    else if (x.type === 'redate') change('milestones', { items: [] }, 'items', x.id, (m) => { m.date = x.date; });
    else if (x.type === 'project') change('projects', { items: [] }, 'items', x.id, (m) => { m.status = 'done'; });
    else if (x.type === 'save') change('funds', { items: [] }, 'items', x.id, (f, d) => { const r = d.rate || 64, a = x.cur === (f.cur || 'USD') ? x.amount : x.cur === 'PHP' ? x.amount / r : x.amount * r; f.saved = Math.round(((f.saved || 0) + a) * 100) / 100; });
    else if (x.type === 'bill') change('budget', NO_BUDGET, 'bills', x.id, (b) => { const k = payState(b.paid, monthOf(day)).next; b.paid = { ...b.paid, [k]: k === monthOf(day) ? true : monthOf(day) }; b.on = { ...b.on, [k]: day }; if (x.amount) b.cost = { ...b.cost, [k]: x.amount }; });
    else if (x.type === 'money') { const key = 'money:' + monthOf(day), row = { id: uid(), day, kind: x.kind, note: x.kind === 'spent' || x.kind === 'other' ? x.title : '', ...(x.points != null ? { points: x.points, unit: x.unit } : { amount: x.cur === 'PHP' ? Math.round((x.amount / rate()) * 100) / 100 : x.amount }), ...(x.cur === 'PHP' && { php: x.amount }), ...(x.cat && { cat: x.cat }) }; S.update(key, [], (l) => { l.push(row); }); undo.push(() => S.update(key, [], (l) => { l.find((y) => y.id === row.id).del = true; })); }
    else if (x.type === 'pickup') dayField(x.date, 'pickup', P.toHM(x.s));
    else if (x.type === 'wake') { const id = uid(); let was = null; editDay(x.date, (d) => { const l = ownBlocks(d, x.date), b = l.find((y) => y.id === 'wake' && !y.del); if (b) { was = { t: b.t, e: b.e }; b.t = P.toHM(x.s); b.e = P.toHM(x.s + 5); } else l.push({ id, title: 'Wake up', kind: 'self', alarm: 'wake', t: P.toHM(x.s), e: P.toHM(x.s + 5) }); }); undo.push(() => editDay(x.date, (d) => { const b = d.blocks.find((y) => y.id === (was ? 'wake' : id)); if (was) Object.assign(b, was); else b.del = true; })); }
    else if (x.type === 'off') { const was = Object.fromEntries(x.blocks.map((id) => [id, dayDoc(x.date).status?.[id] ?? null])); editDay(x.date, (d) => { d.status = { ...d.status, ...Object.fromEntries(x.blocks.map((id) => [id, { s: 'skip', at: null }])) }; }); undo.push(() => editDay(x.date, (d) => { d.status = { ...d.status, ...was }; })); }
    else if (x.type === 'finish') { finishTask(x.id); undo.push(async () => { await setTasks([x.id], 'pending'); loadTables(); }); }
  }
  /* Closing the day ends whatever was still running, unless he said it goes on. */
  if (mode === 'close' && !/\b(?:still|keep) (?:coding|working|driving)\b/i.test(text)) { const o = didOn(dayDoc(day)).find((x) => x.e == null); if (o) { editDay(day, (d) => { stopOpen(d, past ? 1440 : n.min, plan(day).blocks); }); undo.push(() => editDay(day, (d) => { const x = d.did.find((y) => y.id === o.id); unsettle(d, o.id); x.e = null; })); } }
  const said = [dayDoc(day)[mode === 'close' ? 'checkin' : 'start']?.text, text].filter(Boolean).join('\n');
  if (mode === 'close') { dayField(day, 'checkin', { energy, win: win || '', miss: miss || '', why, text: said }); const was = dayDoc(day).status?.checkin ?? null; editDay(day, (d) => { d.status = { ...d.status, checkin: { s: 'done', at: day === n.day ? n.min : null } }; }); undo.push(() => editDay(day, (d) => { d.status = { ...d.status, checkin: was }; })); }
  else dayField(day, 'start', { energy, focus: focus || '', text: said, at: n.min });
  lastChange = { day, word: 'Undo that whole update', undo: () => { for (const f of undo.reverse()) f(); lastChange = null; render(); toast('Taken back'); } };
}

function dayChips(days) {
  const picks = new Set(days);
  return [picks, h('div', { cls: 'row wrap' }, DAYS.map((d, i) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(picks.has(i)), onclick: (e) => { picks.has(i) ? picks.delete(i) : picks.add(i); e.target.setAttribute('aria-pressed', String(picks.has(i))); } }, d)))];
}
const weekDays = (day) => settings().broWeeks?.[P.weekOf(day)] || settings().broDays;
function weekSheet(day) {
  const wk = P.weekOf(day), short = { month: 'short', day: 'numeric' };
  const [picks, chips] = dayChips(weekDays(day));
  openSheet(`Days ${NAME('bro')} works this week`, [h('p', { cls: 'soft' }, `${dateText(wk, short)} to ${dateText(P.addDays(wk, 6), short)}. Tap the days he works.`), chips], null, () => {
    S.update('settings', {}, (s) => { s.broWeeks = { ...s.broWeeks, [wk]: [...picks].sort() }; });
    for (let i = 0, d = wk; i < 7; i++, d = P.addDays(wk, i)) if (d >= nowT().day && typeof dayDoc(d).bro === 'boolean') editDay(d, (x) => { x.bro = picks.has(P.weekday(d)); });
    toast('Week saved');
  });
}
function pickupSheet(day) {
  const p = plan(day), line = h('p', { cls: 'soft num', role: 'status' });
  const time = field('Pick him up at', 'pickup', p.pickup, { type: 'time', required: true }), drive = field('Drive there, minutes', 'drive', p.drive, { ...NUM, min: 0, max: 180, required: true });
  const [ti, di] = [time, drive].map((x) => x.querySelector('input'));
  const draw = () => {
    if (ti.value) { const at = P.toMin(ti.value), d = Number(di.value) || 0; line.textContent = `Leave at ${clock(at - d)}, back home around ${clock(at + d)}.`; }
    box.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.value === (c.name === 't' ? ti.value : di.value))));
  };
  const chip = (name, value, label, el) => h('button', { cls: 'chip', type: 'button', name, value, onclick: () => { el.value = value; draw(); } }, label);
  const box = h('div', { cls: 'stack' }, h('div', { cls: 'row wrap' }, ['20:30', '20:45', '21:00', '21:15', '21:30', '22:00'].map((t) => chip('t', t, clock(P.toMin(t)).replace(' PM', ''), ti))), time,
    h('div', { cls: 'row wrap' }, [10, 15, 20, 30, 45].map((m) => chip('d', String(m), `${m} min`, di))), drive, line);
  box.addEventListener('input', draw); draw();
  openSheet(`Getting ${NAME('bro')} ${day === nowT().day ? 'tonight' : dateText(day, { weekday: 'long' })}`, box, null, (v) => { editDay(day, (d) => { d.pickup = v.pickup; d.drive = Number(v.drive) || 0; }); toast(`Leave at ${clock(P.toMin(v.pickup) - (Number(v.drive) || 0))}`); });
}
function setupSheet(first) {
  const s = settings();
  const [picks, chips] = dayChips(s.broDays);
  openSheet(first ? 'Two quick things' : 'Settings', [
    h('div', { cls: 'field' }, `Days ${NAME('bro')} usually works`, chips, h('span', {}, 'Just a starting point. Mii asks for the real days every Sunday, and the pickup time each night he works.')),
    h('div', { cls: 'two' }, field('Usual pickup time', 'pickup', s.pickup, { type: 'time' }), field('Usual drive to him, minutes', 'driveMins', s.driveMins, NUM)),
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
    !f.ph && h('div', { cls: 'row wrap' }, flip('bro', `${NAME('bro')} works`), flip('market', 'Markets open'), f.bro && h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(f.car), onclick: () => editDay(day, (d) => { d.car = !f.car; if (f.car) d.night = false; }) }, `${NAME('bro')} takes the car`),
      (f.car || f.night) && flip('night', 'I worked overnight')),
    !f.ph && h('div', { cls: 'row' }, h('span', { cls: 'soft grow' }, `${NAME('bro')} this week: ${weekDays(day).map((i) => DAYS[i]).join(', ') || 'off'}${f.weekSet ? '' : ' (usual days)'}`), h('button', { cls: 'btn', type: 'button', onclick: () => weekSheet(day) }, f.weekSet ? 'Change' : 'Set week')),
    p.blocks.some((b) => b.id === 'pickup') && h('div', { cls: 'row' }, h('span', { cls: 'soft grow num' }, `Pick ${NAME('bro')} up at ${clock(P.toMin(p.pickup))}, ${p.drive} min drive${doc.pickup ? '' : ' (usual)'}`), h('button', { cls: 'btn', type: 'button', onclick: () => pickupSheet(day) }, doc.pickup ? 'Change' : 'Set time'))];
  const lyftGoal = ((f.car || f.night) && p.blocks.reduce((n, b) => n + (b.kind === 'lyft' ? b.goal || 0 : 0), 0)) || g.lyftDay;

  const card = cur ? nowCard(day, cur, n.min) : isToday && h('section', { cls: 'now' }, h('p', { cls: 'big' }, 'That is the whole day.'), h('p', { cls: 'soft' }, 'Everything is answered. Get some sleep.'));

  const numbers = !f.ph && h('section', { cls: 'trio', 'aria-label': 'Numbers today' },
    cell(money(t.net), `Lyft after gas, goal ${money(lyftGoal)}`, t.net, lyftGoal, 'lyft', 'lyft'),
    cell(String(t.points), `points or pips, goal ${g.points}`, t.points, g.points, 'trade', 'compound'),
    cell(money(t.personal), `personal account, goal ${money(g.personal)}`, t.personal, g.personal, 'trade', 'personal'));

  const sleep = P.sleepBefore(p, plan(P.addDays(day, 1)));
  const did = didOn(doc), byDid = (b) => b.st?.by && did.find((x) => x.id === b.st.by);
  const didRow = (x) => { const going = x.e == null && isToday; return h('li', { cls: `done did ${going ? 'is-now' : ''}`, c: x.kind }, h('time', {}, clock(x.s).replace(' ', '\u00a0')), h('span', { cls: 'tick', 'aria-hidden': 'true' }, h('span', { cls: 'dot' })), h('button', { type: 'button', onclick: () => didSheet(day, x) }, h('strong', {}, x.title), h('span', { cls: 'tag num' }, x.e == null ? 'What you did · Still going' : `What you did · ${didTime(x)} · ${span(x.e - x.s)}${x.note ? ` · ${x.note}` : ''}`))); };
  const rows = [...p.blocks.filter((b) => !(b.st?.s === 'done' && byDid(b))).map((b) => [beganAt(b) ?? b.start, b]), ...did.map((x) => [x.s, x, true])].sort((a, b) => a[0] - b[0]);
  const line = h('ol', { cls: 'day' }, rows.map(([, b, real]) => {
    if (real) return didRow(b);
    const s = b.st && b.st.s, live = isToday && b.start <= n.min && n.min < b.end && s !== 'done' && s !== 'skip';
    const missed = !s && b.end <= min, from = beganAt(b), to = s === 'done' && b.id !== 'wake' && from != null && b.st.at > from ? b.st.at : null;
    const word = { done: `Done${b.st && b.st.at != null ? ' at ' + clock(b.st.at) : ''}`, skip: byDid(b) ? `Skipped, ${byDid(b).title}` : 'Skipped', start: b.end <= min ? 'Started. Tap the circle if you finished' : 'In progress', snooze: 'Snoozed' }[s] || (missed ? 'No check-in' : live ? 'Now' : '');
    const extra = [from != null && Math.abs(from - b.start) >= 5 && `planned ${clock(b.start)}`, b.st?.note, b.goal && `goal ${money(b.goal)}`, b.kind === 'sleep' && sleep && b.id === 'bed' && !f.night && `${span(sleep)} until the alarm`, b.optional && !b.ask && 'optional'].filter(Boolean).join(', ');
    return h('li', { cls: `${s === 'done' ? 'done' : s === 'skip' ? 'skip' : s === 'start' ? 'begun' : missed ? 'missed' : ''} ${live ? 'is-now' : ''}`, c: b.kind },
      h('time', {}, clock(from ?? b.start).replace(' ', ' ')), h('button', { cls: 'tick', type: 'button', disabled: day > n.day, 'aria-pressed': String(s === 'done'), 'aria-label': `${b.title}, done`, onclick: () => tickBlock(day, b) }, h('span', { cls: 'dot', 'aria-hidden': 'true' })),
      h('button', { type: 'button', onclick: () => (b.ask ? answer(day, b) : blockSheet(day, b, f.type)) }, h('strong', {}, b.title), h('span', { cls: 'tag num' }, [to != null ? span(to - from) : b.id === 'wake' && from != null ? null : span(Math.max(5, b.end - (from != null && from < b.end ? from : b.start))), extra, word].filter(Boolean).join(' · '))));
  }));

  /* Up past midnight: yesterday is the day to close. */
  const before = dayDoc(P.addDays(day, -1)), lateNight = isToday && n.min < 240 && !before.checkin && Boolean(before.start || before.did?.length || Object.values(before.status || {}).some(Boolean));
  const due = careDue().filter((c) => c.left !== null && c.left <= 2), reach = peopleDue().filter((c) => c.left !== null && c.left <= 0), pay = payDue();
  return h('div', { cls: 'split' },
    h('div', { cls: 'cols' }, head, lateNight && closePart(P.addDays(day, -1), 1439), isToday && n.min >= 180 && (n.min < 720 || doc.start) && startPart(day), isToday && n.min >= 1140 && closePart(day, n.min), card, numbers, isToday && !lateNight && n.min < 1140 && closePart(day, n.min), !isToday && doc.checkin && closePart(day, 0),
      isToday && due.length > 0 && fold('dog', `${NAME('dog')} needs, ${due.length}`, h('div', { cls: 'list' }, due.map((c) => careRow(c)))),
      isToday && reach.length > 0 && fold('reach', `People to reach, ${reach.length}`, h('div', { cls: 'list' }, reach.map((c) => careRow(c, c.pid, c.who)))),
      isToday && pay.length > 0 && fold('due', `Money due, ${pay.length}`, h('div', { cls: 'list' }, pay)),
      isToday && taskList(),
      isToday && datesPart(),
      isToday && patternsPart()),
    h('section', { cls: 'stack' },
      h('div', { cls: 'row' }, h('h2', { cls: 'grow' }, templates()[f.type]?.name || 'Your day'), h('span', { cls: 'soft num' }, sc.of ? `${sc.done} of ${sc.of} kept` : '')),
      switches, line, h('button', { cls: 'btn', type: 'button', onclick: () => blockSheet(day, null, f.type) }, 'Add something'), day <= n.day && h('button', { cls: 'btn', type: 'button', onclick: () => didSheet(day) }, 'Add what you did'), isToday && h('button', { cls: 'btn', type: 'button', onclick: () => changeSheet(day) }, 'Change of plans'), isToday && lastChange && h('button', { cls: 'btn plain', type: 'button', onclick: () => lastChange.undo() }, lastChange.word || 'Undo that change')));
}

function nowCard(day, { block: b, when }, min) {
  const s = b.st && b.st.s, len = b.end - b.start;
  const long = len >= 45 && b.kind !== 'sleep';
  const next = when === 'next', far = next && b.start - min > 30;
  return h('section', { cls: 'now', c: b.kind },
    h('p', { cls: 'soft num' }, next ? `Next, in ${span(b.start - min)}` : `${clock(beganAt(b) ?? b.start)} to ${clock(b.end)}, ${span(b.end - min)} left`),
    h('p', { cls: 'big' }, b.title),
    (b.note || b.say) && h('p', { cls: 'soft' }, b.note || b.say),
    !next && h('div', { cls: 'left', 'aria-hidden': 'true' }, h('i', { w: ((min - b.start) / len) * 100 })),
    h('div', { cls: 'row wrap' },
      long && s !== 'start'
        ? h('button', { cls: 'btn main', type: 'button', onclick: () => { check(day, b.id, 'start'); toast('Go.'); } }, next ? 'Start early' : 'Start')
        : h('button', { cls: far ? 'btn' : 'btn main', type: 'button', onclick: () => finish(day, b) }, b.ask ? 'Answer' : far ? 'Already did it' : b.id === 'wake' ? 'I’m up' : 'Done'),
      !next && s !== 'start' && h('button', { cls: 'btn', type: 'button', onclick: () => { check(day, b.id, 'snooze', { until: min + 10 }); toast('I’ll ask again in 10 minutes'); } }, 'In 10 min'),
      h('button', { cls: 'btn plain', type: 'button', onclick: () => check(day, b.id, 'skip') }, 'Skip')));
}

let tasks = null, goals = null, tableError = '';
const NO_NOTES = { items: [] };
const taskDoc = () => S.get('taskNotes', NO_NOTES);
const myTasks = () => (taskDoc().mine || []).filter((t) => !t.del && t.status === 'pending');
const openTasks = () => [...(tasks || []), ...myTasks()].sort((a, b) => b.due_date.localeCompare(a.due_date));
const setTasks = async (ids, status) => {
  const own = new Set((taskDoc().mine || []).map((t) => t.id).filter((id) => ids.includes(id)));
  if (own.size) { S.update('taskNotes', NO_NOTES, (d) => { for (const t of d.mine) if (own.has(t.id)) t.status = status; }); ids = ids.filter((id) => !own.has(id)); if (!ids.length) return true; }
  if (S.state.preview) return true;
  const { data, error } = await S.client.from('tasks').update({ status, completed_at: status === 'done' ? new Date().toISOString() : null }).in('id', ids).select('id');
  return !error && data.length > 0;
};
async function loadTables() {
  if (!S.state.session && !S.state.preview) return;
  try {
    const d = nowT().day;
    if (S.state.preview) tasks = S.get('demoTasks', []);
    else [tasks, goals] = await Promise.all([
      S.readTable('tasks', (q) => q.select('id,title,due_date,horizon,status').eq('status', 'pending').order('due_date', { ascending: false }).limit(200)),
      S.readTable('goals', (q) => q.select('id,title,target_metric,horizon,period_start,period_end').eq('status', 'active').gte('period_end', d).order('period_end')),
    ]);
    tableError = '';
    const doc = taskDoc(), { left, clear } = tidy(tasks, d, new Set([...doc.items.map((x) => x.id), ...(doc.kept || []).map((x) => x.id)]));
    if (clear.length && await setTasks(clear.map((x) => x.id), 'skipped')) {
      tasks = left;
      S.update('taskNotes', NO_NOTES, (n) => { const ids = new Set(clear.map((x) => x.id)); n.cleared = [...(n.cleared || []).filter((x) => !ids.has(x.id)), ...clear.map((x) => ({ ...x, day: d }))].slice(-60); });
    }
  } catch (e) { tableError = e.message; }
  render();
}
/* The trade coach says he traded: check off Trade, once, unless he already marked it himself. */
async function loadInbox() {
  if (document.hidden || (!S.state.session && !S.state.preview)) return;
  try {
    const today = nowT().day, rows = S.state.preview ? S.get('demoInbox', []) : await S.readTable('agent_inbox', (q) => q.select('id,from_agent,kind,for_date,traded').gte('for_date', P.addDays(today, -7)));
    for (const x of tradeDays(rows, { today, blocksOn: (d) => plan(d).blocks, docOn: dayDoc })) editDay(x.day, (d) => { d.told = { ...d.told, [x.id]: true }; if (x.mark) d.status = { ...d.status, [x.block]: { s: 'done', at: null, note: 'Your trade coach saw it' } }; });
  } catch { /* The next look tries again. */ }
}
async function putBack(x) {
  if (!await setTasks([x.id], 'pending')) { toast('That did not save. Check your connection and try again.'); return; }
  S.update('taskNotes', NO_NOTES, (n) => { (n.kept ||= []).push({ id: x.id }); const c = (n.cleared || []).find((y) => y.id === x.id); if (c) c.back = true; });
  loadTables();
}
async function finishTask(id) {
  if (!await setTasks([id], 'done')) { toast('That did not save. Check your connection and try again.'); return false; }
  tasks = tasks?.filter((x) => x.id !== id); render(); return true;
}
const notesFor = (id) => (taskDoc().items.find((x) => x.id === id)?.notes || []);
const OWE_KIND = [['card', 'Credit card'], ['loan', 'Loan'], ['collection', 'In collections'], ['closed', 'Old closed account'], ['other', 'Something else']];
/* Old debts count in what he owes, but not in what has to be ready before the flight. */
const oldDebt = (x) => x.kind === 'collection' || x.kind === 'closed';
function taskNote(t) {
  const has = budget().owed.find((x) => x.task === t.id || x.title === t.title), found = t.title.match(/\$([\d,]+(?:\.\d+)?)/)?.[1].replace(/,/g, '');
  const owe = h('input', { type: 'checkbox', name: 'owe' }), more = h('div', { cls: 'stack', hidden: true }, h('div', { cls: 'two' }, field('How much', 'amount', has?.amount || found || '', { ...NUM, min: 0 }), choose('Money', 'cur', has?.cur || 'USD', CUR)), h('div', { cls: 'two' }, choose('What it is', 'kind', has?.kind || (/card|visa|mastercard/i.test(t.title) ? 'card' : 'other'), OWE_KIND), field('Pay by', 'due', has?.due || '', { type: 'date' })));
  owe.addEventListener('change', () => { more.hidden = !owe.checked; });
  const old = notesFor(t.id);
  openSheet('Add a note', [h('p', {}, t.title), old.length > 0 && h('div', { cls: 'stack' }, old.map((n) => h('p', { cls: 'soft' }, `${dateText(n.day, { month: 'short', day: 'numeric' })}: ${n.text}`))),
    field('What is going on with it?', 'text', '', { rows: 3, required: true }, 'textarea'), has && h('p', { cls: 'soft num' }, `Already in what you owe, ${money(oweLeft(has), has.cur)} left.`), h('label', { cls: 'row' }, owe, has ? 'Change it in what I owe' : 'Add it to what I owe'), more],
  h('button', { cls: 'btn', type: 'submit', value: 'done', formnovalidate: true }, 'Done'), (v, how) => {
    const text = v.text.trim();
    if (text) S.update('taskNotes', NO_NOTES, (d) => { let x = d.items.find((y) => y.id === t.id); if (!x) d.items.push(x = { id: t.id, title: t.title, notes: [] }); x.notes.push({ id: uid(), text, day: nowT().day }); });
    if (v.owe) S.update('budget', NO_BUDGET, (d) => { const l = (d.owed ||= []); let x = has && l.find((y) => y.id === has.id); if (!x) l.push(x = { id: uid(), title: t.title, paid: 0 }); Object.assign(x, { amount: Number(v.amount) || 0, cur: v.cur, kind: v.kind, due: v.due || '', task: t.id }); if (text) x.note = text; });
    const said = [text && 'Note saved', v.owe && 'in what you owe'].filter(Boolean).join(', ');
    if (how === 'done') finishTask(t.id).then((ok) => { if (ok) toast(['Done', said && said[0].toLowerCase() + said.slice(1)].filter(Boolean).join(', ')); });
    else toast(said);
  });
}
const taskRow = (t) => h('div', { cls: 'row' }, h('span', { cls: 'grow' }, t.title, h('span', { cls: 'soft' }, t.week ? ' any day this week' : ` ${dateText(t.due_date, { month: 'short', day: 'numeric' })}`), notesFor(t.id).slice(-1).map((n) => h('span', { cls: 'soft', style: 'display:block' }, `Note: ${n.text}`))),
  h('button', { cls: 'btn plain', type: 'button', onclick: () => taskNote(t) }, 'Note'), h('button', { cls: 'btn', type: 'button', onclick: async (e) => { const b = e.target; b.disabled = true; if (!await finishTask(t.id)) b.disabled = false; } }, 'Done'));
function taskList(all) {
  if (!S.state.session && !S.state.preview) return null;
  if (!tasks && !myTasks().length) return tableError ? h('p', { cls: 'soft' }, `Tasks did not load: ${tableError}`) : null;
  const list = openTasks(), d = nowT().day, soon = (t) => t.week && t.due_date > d && P.weekOf(t.due_date) === P.weekOf(d), now = list.filter((t) => soon(t) || t.due_date <= d && t.due_date >= P.addDays(d, -3)), rows = (l) => h('div', { cls: 'list' }, l.map(taskRow));
  if (!all) return fold('tasks', `Tasks, ${now.length}`, now.length ? [rows(now.slice(0, 5)), list.length > Math.min(5, now.length) && h('div', {}, h('button', { cls: 'btn plain', type: 'button', style: 'padding-inline:0', onclick: () => { tab = 'goals'; folds = { ...folds, alltasks: true }; render(); $('fold-alltasks')?.scrollIntoView(); } }, `See all ${list.length}`))] : h('p', { cls: 'soft' }, 'Nothing due today.'));
  const next = list.filter((t) => t.due_date > d && !soon(t)).reverse(), older = list.filter((t) => t.due_date < P.addDays(d, -3)), gone = (taskDoc().cleared || []).filter((x) => !x.back && x.day >= P.addDays(d, -30)).reverse();
  return fold('alltasks', `Every open task, ${list.length}`, [
    [['now', 'Due now', now], ['next', 'Coming up', next], ['older', 'Older', older, true]].filter(([, , l]) => l.length).map(([id, name, l, shut]) => fold('task-' + id, `${name}, ${l.length}`, rows(l), { small: true, shut })),
    gone.length > 0 && fold('task-gone', `Cleared by itself, ${gone.length}`, h('div', { cls: 'list' }, gone.map((x) => h('div', { cls: 'row' }, h('span', { cls: 'grow' }, x.title, h('span', { cls: 'soft', style: 'display:block' }, x.why)), h('button', { cls: 'btn', type: 'button', onclick: (e) => { e.target.disabled = true; putBack(x); } }, 'Put back')))), { small: true, shut: true }),
    h('p', { cls: 'soft' }, 'New ones come in every morning. Repeats and anything two weeks late clear by themselves, unless you wrote a note on it.')]);
}

/* ---------- Budget ---------- */
const NO_BUDGET = { bills: [], limits: [], owed: [] };
const HAVE = (l) => (l || []).filter((x) => !x.del);
const budget = () => { const b = S.get('budget', NO_BUDGET), live = (l) => (l || []).filter((x) => !x.del); const bills = live(b.bills).sort((x, y) => (x.due || 99) - (y.due || 99)); return { bills: bills.filter((x) => !x.later), later: bills.filter((x) => x.later), limits: live(b.limits).filter((x) => !x.later), limitsLater: live(b.limits).filter((x) => x.later), owed: live(b.owed), extras: live(b.extras), biz: live(b.biz) }; };
const monthOf = (day) => day.slice(0, 7);
const CUR = [['USD', 'US dollars'], ['PHP', 'Pesos']];
const rate = () => S.get('funds')?.rate || 64;
const inUsd = (x) => usd(x.amount || 0, x.cur, rate());
/* Pesos always come with the dollars beside them. */
const both = (n, cur) => money(n, cur) + (cur === 'PHP' && n ? ` (${n / rate() < 1 ? 'under $1' : money(Math.round(n / rate()))})` : '');
function rateSheet() {
  const now = h('p', { cls: 'soft' }, 'Checking today’s rate'), form = openSheet('Pesos to a dollar', [field('How many pesos you get for $1', 'rate', rate(), { ...NUM, required: true, min: 1 }), now, h('p', { cls: 'soft' }, h('a', { href: 'https://www.exchangerate-api.com', target: '_blank', rel: 'noopener noreferrer' }, 'Rates By Exchange Rate API'))], null, (v) => { S.update('funds', { items: [] }, (d) => { d.rate = Number(v.rate); }); });
  fetch('https://open.er-api.com/v6/latest/USD').then((r) => r.json()).then((d) => { const n = Math.round(d.rates.PHP * 100) / 100; now.replaceChildren(`Today’s market rate is ₱${n}. What you really get can be a little different. `, h('button', { cls: 'btn plain', type: 'button', style: 'padding-inline:0', onclick: () => { form.elements.namedItem('rate').value = n; } }, 'Use today’s')); }).catch(() => { now.textContent = 'Today’s rate did not load. Type the one you get.'; });
}
const dueDay = (bill, month) => { const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate(); return `${month}-${String(Math.min(bill.due || 1, last)).padStart(2, '0')}`; };
const until = (day) => { const n = P.daysBetween(nowT().day, day); return n < 0 ? `${-n} days late` : n === 0 ? 'due today' : n === 1 ? 'due tomorrow' : `due ${dateText(day, { month: 'short', day: 'numeric' })}`; };
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const monthName = (k, o = { month: 'short' }) => dateText(k + '-15', o);
/* Paid marks the next month that is open, so tapping again pays ahead. Undo takes back the last one. */
const payButtons = (st, m, pay, undo) => [st.last && h('button', { cls: 'btn plain', type: 'button', onclick: undo }, 'Undo'), pay && h('button', { cls: 'btn', type: 'button', onclick: pay }, st.next === m ? 'Paid' : `Pay ${monthName(st.next)}`)];
const billRow = (b) => {
  const m = monthOf(nowT().day), st = payState(b.paid, m), paid = st.next > m, at = b.due ? dueDay(b, m) : '';
  const mark = (k, v) => () => S.update('budget', NO_BUDGET, (d) => { const x = d.bills.find((y) => y.id === b.id); x.paid = { ...x.paid, [k]: v }; x.on = { ...x.on, [k]: v ? nowT().day : '' }; if (!v) x.cost = { ...x.cost, [k]: null }; });
  const real = st.last && b.cost?.[st.last] != null && `${both(b.cost[st.last], b.cur)} for ${monthName(st.last, { month: 'long' })}`;
  return h('div', { cls: 'row' }, h('button', { cls: 'btn plain grow', type: 'button', style: 'text-align:left;color:inherit;padding-inline:0', onclick: () => billSheet(b) }, b.amount ? `${b.title}, ${both(b.amount, b.cur)}` : b.title, h('span', { cls: !paid && at && at < nowT().day ? 'bad' : 'soft', style: 'display:block;font-weight:400' }, [!b.amount ? 'No amount yet' : paid ? (st.last > m ? h('span', { cls: 'good' }, `Paid ahead through ${monthName(st.last, { month: 'long' })}`) : `Paid this month${b.due ? `, next one ${until(dueDay(b, st.next))}` : ''}`) : at ? cap(until(at)) : 'No due day yet', real && `. Really paid ${real}`, b.note && `. ${b.note}`])),
    b.amount > 0 && payButtons(st, m, b.varies ? () => paySheet(b, st.next, m) : mark(st.next, m), mark(st.last, false)));
};
/* Bills that change every month ask what it really came to. */
const paySheet = (b, k, m) => openSheet(`${b.title}, ${monthName(k, { month: 'long' })}`, [field(`What it came to${b.cur === 'PHP' ? ' (₱)' : ' ($)'}`, 'cost', b.amount, { ...NUM, required: true, min: 0 }), h('p', { cls: 'soft' }, `Usually up to ${money(b.amount, b.cur)}.`)], null,
  (v) => { S.update('budget', NO_BUDGET, (d) => { const x = d.bills.find((y) => y.id === b.id); x.paid = { ...x.paid, [k]: m }; x.on = { ...x.on, [k]: nowT().day }; x.cost = { ...x.cost, [k]: Number(v.cost) }; }); toast(`${b.title}: paid`); }, 'Paid');
const laterRow = (b) => h('div', { cls: 'row' }, h('button', { cls: 'btn plain grow', type: 'button', style: 'text-align:left;color:inherit;padding-inline:0', onclick: () => billSheet(b) }, b.amount ? `${b.title}, ${both(b.amount, b.cur)}` : `${b.title}, no amount yet`, b.note && h('span', { cls: 'soft', style: 'display:block;font-weight:400' }, b.note)), h('button', { cls: 'btn', type: 'button', onclick: () => { S.update('budget', NO_BUDGET, (d) => { d.bills.find((y) => y.id === b.id).later = false; }); toast(`${b.title} is in your monthly bills now`); } }, 'Start'));
const oweLeft = (x) => Math.max(0, (x.amount || 0) - (x.paid || 0));
const oweUsd = (x) => usd(oweLeft(x), x.cur, rate());
const loanMonth = (x, m) => { const t = loanTaken(x, m); return usd(t.done + t.open, x.cur, rate()); };
const paidOff = (x) => { if (x.task && x.amount && !oweLeft(x) && tasks?.some((t) => t.id === x.task)) finishTask(x.task); };
const nextPay = (x) => { const st = payState(x.months, monthOf(nowT().day), x.start); return { ...st, at: x.monthly && x.day && oweLeft(x) ? dueDay({ due: x.day }, st.next) : '' }; };
const isLoan = (x) => x.kind === 'loan' || x.monthly > 0;
const oweRow = (x, i, l, off = false) => {
  const m = monthOf(nowT().day), left = oweLeft(x), st = nextPay(x), late = st.at && st.at < nowT().day;
  const item = h('button', { cls: 'item', type: 'button', onclick: () => oweSheet(x) }, h('span', { cls: 'top' }, h('span', {}, x.title), h('span', { cls: 'num' }, x.amount ? (left ? `${both(left, x.cur)} left` : 'Paid off') : 'Set the amount')), x.amount > 0 && meter(x.paid || 0, x.amount, 'sun'),
    (x.due || x.note || x.monthly) && h('span', { cls: late ? 'bad' : 'soft' }, [left > 0 && x.monthly && `${both(x.monthly, x.cur)} a month${st.at ? `, next ${until(st.at)}` : ''}`, (left > 0 || !x.amount) && x.due && (x.monthly || !x.amount ? `Pay off by ${dateText(x.due, { month: 'short', day: 'numeric' })}` : cap(until(x.due))), x.note].filter(Boolean).join('. ')));
  const change = (fn) => () => S.update('budget', NO_BUDGET, (d) => { const y = d.owed.find((z) => z.id === x.id); y.months ||= {}; y.early ||= {}; y.on ||= {}; fn(y); }), end = (x.log || []).find((p) => p.final);
  if (!left && end) return h('div', { cls: 'row' }, item, h('button', { cls: 'btn plain', type: 'button', onclick: change((y) => { y.paid = end.was; y.log = y.log.filter((p) => !p.final); }) }, 'Undo'));
  const done = off && isLoan(x) && left > 0 && h('button', { cls: 'btn plain', type: 'button', onclick: () => doneSheet(x) }, 'Paid off');
  if (!x.monthly || (!left && !st.last)) return done ? h('div', { cls: 'row' }, item, done) : item;
  return h('div', { cls: 'stack' }, item, h('div', { cls: 'row wrap' }, payButtons(st, m, left > 0 && change((y) => { const now = Math.min(x.monthly, left); y.paid = (y.paid || 0) + now; y.months[st.next] = now; y.early[st.next] = m; y.on[st.next] = nowT().day; }), change((y) => { y.paid = Math.max(0, (y.paid || 0) - (y.months[st.last] || 0)); y.months[st.last] = 0; })), done));
};
const oweRowOff = (x) => oweRow(x, 0, null, true);
/* The last payment is kept, so the months still add up after the loan leaves the budget. */
const doneSheet = (x) => openSheet(`${x.title}, paid off`, [field(`Last payment${x.cur === 'PHP' ? ' (₱)' : ' ($)'}`, 'amount', oweLeft(x), { ...NUM, required: true, min: 0 }), h('p', { cls: 'soft' }, 'Put 0 if you had already paid it all. It comes off your budget and moves to Paid off under Debt, where you can undo it.')], null,
  (v) => { S.update('budget', NO_BUDGET, (d) => { const y = d.owed.find((z) => z.id === x.id); y.log = [...(y.log || []), { day: nowT().day, amount: Number(v.amount), final: true, was: y.paid || 0 }]; y.paid = y.amount; }); paidOff({ ...x, paid: x.amount }); toast(`${x.title} is paid off`); }, 'Paid off');
const loanPlan = (x) => usd(Math.min(x.monthly || 0, oweLeft(x)), x.cur, rate());
/* Everything to save before the flight. */
function trip() {
  const f = S.get('funds'), items = f.items.filter((x) => !x.del && !x.later), target = items.reduce((n, x) => n + usd(x.target, x.cur, f.rate), 0), saved = items.reduce((n, x) => n + usd(Math.min(x.saved, x.target || x.saved), x.cur, f.rate), 0);
  return { f, target, saved, left: Math.max(0, target - saved), days: Math.max(1, P.daysBetween(nowT().day, f.deadline)), owed: budget().owed.filter((x) => !oldDebt(x)).reduce((n, x) => n + oweUsd(x), 0) };
}
function payDue() {
  const day = nowT().day, soon = P.addDays(day, 3), early = P.addDays(day, 5), b = budget(), m = monthOf(day);
  return [...b.bills.filter((x) => x.due && x.amount && dueDay(x, payState(x.paid, m).next) <= early).map(billRow), ...b.owed.filter((x) => (x.due && x.due <= soon && (oweLeft(x) > 0 || !x.amount)) || (nextPay(x).at && nextPay(x).at <= soon)).map((x) => oweRow(x))];
}
const BOOKS = [['ph', 'Philippines'], ['us', 'American'], ['biz', 'Business']];
let book = 'all', biz = '';
const bizOf = (x) => x.biz || budget().biz[0]?.id || '';
const inBook = (x) => book === 'all' || (bookOf(x) === book && (book !== 'biz' || !biz || bizOf(x) === biz));
const bookPick = (v) => { const [b, z = ''] = v.book.split(':'); return { book: b, biz: z }; };
const bizSheet = (x = {}) => listSheet('budget', x, x.title || 'Add a business', [field('Name', 'title', x.title, { required: true })], (v) => ({ title: v.title }), 'biz');
const bookField = (x) => { const all = budget().biz, at = (b, z) => (b === 'biz' && all.length ? `biz:${all.some((y) => y.id === z) ? z : all[0].id}` : b); return choose('Which budget', 'book', x.id ? at(bookOf(x), bizOf(x)) : book === 'all' ? 'us' : at(book, biz), [...BOOKS.filter(([k]) => k !== 'biz' || !all.length), ...all.map((y) => ['biz:' + y.id, `Business: ${y.title}`])]); };
const costFields = (x, name = 'Amount a month', value = x.amount) => h('div', { cls: 'two' }, field(name, 'amount', value, { ...NUM, required: true, min: 0 }), choose('Money', 'cur', x.cur || 'USD', CUR));
const billSheet = (x = {}) => { const k = payState(x.paid, monthOf(nowT().day)).last; return listSheet('budget', x, x.title || 'Add a monthly bill', [field('Name', 'title', x.title, { required: true }), costFields(x), bookField(x), field('Day of the month it is due, if you know it', 'due', x.due, { ...NUM, min: 1, max: 31 }), choose('Are you paying it yet?', 'when', x.later ? 'later' : 'now', [['now', 'Yes, every month'], ['later', 'Not yet, it starts later']]), h('label', { cls: 'row' }, h('input', { type: 'checkbox', name: 'varies', checked: Boolean(x.varies), style: 'width:22px;height:22px' }), h('span', {}, 'The amount changes every month')), k && field(`What you really paid for ${monthName(k, { month: 'long' })}, if different`, 'cost', x.cost?.[k], { ...NUM, min: 0 }), field('Note', 'note', x.note)], (v) => ({ title: v.title, later: v.when === 'later', amount: Number(v.amount), cur: v.cur, ...bookPick(v), due: Number(v.due) || 0, note: v.note, varies: Boolean(v.varies), ...(k && { cost: { ...x.cost, [k]: v.cost === '' ? null : Number(v.cost) } }) }), 'bills'); };
/* Everyday spending is counted per week, Sunday to Saturday. Entries from before that kept a monthly amount. */
const weekly = (x) => x.week ?? Math.round(((x.amount || 0) * 12) / 52);
function limitSheet(x = {}) {
  const parts = partsOf(x), gone = new Set();
  const rows = parts.map((p) => { const row = h('div', { cls: 'part' }, h('span', { cls: 'grow' }, p.title), h('input', { name: 'week-' + p.id, value: p.week || '', 'aria-label': `${p.title}, amount a week`, placeholder: 'A week', ...NUM, min: 0 }), h('button', { cls: 'btn plain', type: 'button', 'aria-label': `Remove ${p.title}`, onclick: () => { gone.add(p.id); row.remove(); } }, '×')); return row; });
  return listSheet('budget', x, x.title || 'Add weekly spending', [field('What for, like groceries', 'title', x.title, { required: true }),
    parts.length ? [h('div', { cls: 'stack' }, h('p', { cls: 'soft' }, 'What it is made of, each week. The total adds itself up.'), rows), choose('Money', 'cur', x.cur || 'USD', CUR)] : costFields(x, 'Amount a week', x.id ? weekly(x) : ''),
    h('div', { cls: 'two' }, field(parts.length ? 'Add another part' : 'Break it down, first part', 'newPart', '', { placeholder: 'Treats' }), field('Its amount a week', 'newWeek', '', { ...NUM, min: 0 })),
    bookField(x), choose('Are you spending on it yet?', 'when', x.later ? 'later' : 'now', [['now', 'Yes, every week'], ['later', 'Not yet, it starts later']]), field('Note', 'note', x.note)],
  (v) => {
    const kept = (x.parts || []).map((p) => (gone.has(p.id) ? { ...p, del: true } : p.del ? p : { ...p, week: Number(v['week-' + p.id]) || 0 })), out = splitWeek(v.amount === undefined ? weekly(x) : Number(v.amount), kept, v.newPart.trim() && { id: uid(), title: v.newPart.trim(), week: Number(v.newWeek) || 0 });
    return { title: v.title, later: v.when === 'later', ...out, amount: Math.round((out.week * 52) / 12), cur: v.cur, ...bookPick(v), note: v.note };
  }, 'limits');
}
const oweSheet = (x = {}) => listSheet('budget', x, x.title || 'Something you owe', [field('Name', 'title', x.title, { required: true }), h('div', { cls: 'two' }, choose('What it is', 'kind', x.kind || 'other', OWE_KIND), choose('Money', 'cur', x.cur || 'USD', CUR)), h('div', { cls: 'two' }, field('Total', 'amount', x.amount, { ...NUM, min: 0 }), field('Paid so far', 'paid', x.paid ?? 0, { ...NUM, min: 0 })), h('div', { cls: 'two' }, field('Paying now', 'add', '', NUM), field('Payment each month, if any', 'monthly', x.monthly || '', { ...NUM, min: 0 })), h('div', { cls: 'two' }, field('Day of the month that payment is due', 'day', x.day || '', { ...NUM, step: 1, min: 1, max: 31 }), field('Pay it all off by', 'due', x.due, { type: 'date' })), field('Note', 'note', x.note)],
  (v) => { const next = { title: v.title, kind: v.kind, cur: v.cur, amount: Number(v.amount) || 0, paid: (Number(v.paid) || 0) + (Number(v.add) || 0), monthly: Number(v.monthly) || 0, day: Number(v.day) || 0, due: v.due, note: v.note, ...(Number(v.add) && { log: [...(x.log || []), { day: nowT().day, amount: Number(v.add) }] }) }; paidOff({ ...x, ...next }); return next; }, 'owed');
/* Why a week went off the plan. Words only: nothing is added to spending. */
const weekNotes = () => (S.get('budget', NO_BUDGET).weekNotes || []).filter((x) => !x.del);
const weekName = (wk) => { const n = P.daysBetween(P.weekOf(nowT().day), wk) / 7; return n === 0 ? 'This week' : n === 1 ? 'Next week' : n === -1 ? 'Last week' : `Week of ${dateText(wk, { month: 'short', day: 'numeric', ...(wk.slice(0, 4) !== nowT().day.slice(0, 4) && { year: 'numeric' }) })}`; };
const weekNoteSheet = (x = {}) => { const now = P.weekOf(nowT().day), wks = [...new Set([x.week || now, now, P.addDays(now, 7), P.addDays(now, 14), P.addDays(now, -7), P.addDays(now, -14)])].sort(); return listSheet('budget', x, x.id ? 'Note for the week' : 'Add a note', [choose('Which week', 'week', x.week || now, wks.map((wk) => [wk, weekName(wk)])), field('What is different, and why', 'text', x.text, { rows: 3, required: true, placeholder: 'New Year’s Eve, spending more on food' }, 'textarea'), h('p', { cls: 'soft' }, 'This is only a note. It does not log any money.')], (v) => ({ week: v.week, text: v.text }), 'weekNotes'); };
function weekNotePart(day) {
  const now = P.weekOf(day), all = weekNotes().sort((a, b) => b.week.localeCompare(a.week)), row = (x) => h('button', { cls: 'item', type: 'button', onclick: () => weekNoteSheet(x) }, h('span', { cls: 'soft' }, weekName(x.week)), h('span', {}, x.text));
  const cur = all.filter((x) => x.week >= now).reverse(), old = all.filter((x) => x.week < now);
  return [h('div', { cls: 'row' }, h('p', { cls: 'soft grow' }, `This week started ${dateText(now, { weekday: 'long', month: 'short', day: 'numeric' })}.`), h('button', { cls: 'btn', type: 'button', onclick: () => weekNoteSheet() }, 'Add a note')),
    cur.length > 0 && h('div', { cls: 'list' }, cur.map(row)), old.length > 0 && fold('oldnotes', `Notes from past weeks, ${old.length}`, h('div', { cls: 'list' }, old.map(row)), { shut: true, small: true })];
}
/* One-time buys that are not part of a normal week. Buying one logs the money. */
const setExtra = (id, change) => S.update('budget', NO_BUDGET, (d) => { Object.assign(d.extras.find((y) => y.id === id), change); });
const extraSheet = (x = {}) => { const now = P.weekOf(nowT().day), wks = [...new Set([x.week || now, ...[0, 1, 2, 3, 4].map((n) => P.addDays(now, n * 7))])].sort(); return listSheet('budget', x, x.title || 'Add a one-time buy', [field('What do you need to buy?', 'title', x.title, { required: true, placeholder: 'Kitchen table' }), h('div', { cls: 'two' }, field('About how much, if you know', 'amount', x.amount || '', { ...NUM, min: 0 }), choose('Money', 'cur', x.cur || (book === 'ph' ? 'PHP' : 'USD'), CUR)), choose('Which week', 'week', x.week || now, wks.map((wk) => [wk, weekName(wk)])), bookField(x), field('Note', 'note', x.note)], (v) => ({ title: v.title, amount: Number(v.amount) || 0, cur: v.cur, week: v.week, ...bookPick(v), note: v.note }), 'extras'); };
const buySheet = (x) => openSheet(`${x.title}, bought`, [field(`What it cost${x.cur === 'PHP' ? ' (₱)' : ' ($)'}`, 'cost', x.amount || '', { ...NUM, required: true, min: 0 })], null, (v) => {
  const day = nowT().day, id = uid(), n = Number(v.cost), php = x.cur === 'PHP';
  S.update('money:' + monthOf(day), [], (l) => l.push({ id, day, kind: 'spent', amount: php ? Math.round((n / rate()) * 100) / 100 : n, ...(php && { php: n }), note: x.title, extra: x.id, book: bookOf(x), biz: x.biz || '' }));
  setExtra(x.id, { got: day, entry: id, cost: n }); toast(`${x.title}: bought`);
}, 'Bought it');
const unbuy = (x) => { S.update('money:' + monthOf(x.got), [], (l) => { const e = l.find((y) => y.id === x.entry); if (e) e.del = true; }); setExtra(x.id, { got: '', entry: '' }); };
function extraPart(list) {
  const now = P.weekOf(nowT().day), show = list.filter((x) => !x.got || P.weekOf(x.got) === now).sort((a, b) => a.week.localeCompare(b.week)), open = show.filter((x) => !x.got && x.week <= now), cost = sum(open, inUsd);
  return h('section', { cls: 'stack' }, h('div', { cls: 'row' }, h('h3', { cls: 'grow' }, `One-time buys${cost ? `, ${money(Math.round(cost))} to go this week` : ''}`), h('button', { cls: 'btn', type: 'button', onclick: () => extraSheet() }, 'Add a buy')),
    show.length ? h('div', { cls: 'list' }, show.map((x) => h('div', { cls: 'row' }, h('button', { cls: 'item', type: 'button', onclick: () => extraSheet(x) }, h('span', {}, x.title + (x.got ? `, ${both(x.cost, x.cur)}` : x.amount ? `, ${both(x.amount, x.cur)}` : '')), h('span', { cls: x.got ? 'good' : 'soft' }, [x.got ? `Bought ${dateText(x.got, { weekday: 'long' })}` : x.week < now ? 'Still to buy, from an earlier week' : weekName(x.week), !x.got && !x.amount && 'no price yet', x.note].filter(Boolean).join(', '))),
      x.got ? h('button', { cls: 'btn plain', type: 'button', onclick: () => unbuy(x) }, 'Undo') : h('button', { cls: 'btn', type: 'button', onclick: () => buySheet(x) }, 'Bought it')))) : h('p', { cls: 'soft' }, 'Things outside a normal week, like a kitchen table.'));
}
const limitLater = (x) => h('div', { cls: 'row' }, h('button', { cls: 'item', type: 'button', onclick: () => limitSheet(x) }, h('span', {}, `${x.title}, ${both(weekly(x), x.cur)} a week`), x.note && h('span', { cls: 'soft' }, x.note)), h('button', { cls: 'btn', type: 'button', onclick: () => { S.update('budget', NO_BUDGET, (d) => { d.limits.find((y) => y.id === x.id).later = false; }); toast(`${x.title} is in your weekly spending now`); } }, 'Start'));
/* One tap says he spent less this week, and the difference counts as kept. */
function limitRow(x, spentIn) {
  const wk = P.weekOf(nowT().day), on = Boolean(x.weeks?.[wk]), spent = spentIn(x, wk), own = x.cur === 'PHP' ? spent * rate() : spent, kept = keptIn(x, wk, spentIn);
  const parts = partsOf(x), key = 'parts-' + x.id, open = parts.length > 0 && folds[key] === true;
  const flip = () => { folds = { ...folds, [key]: !open }; localStorage.setItem('mii-folds', JSON.stringify(folds)); render(); $(key)?.focus(); };
  return h('div', { cls: 'stack' }, h('button', { cls: 'item', id: key, type: 'button', 'aria-expanded': parts.length ? String(open) : null, onclick: parts.length ? flip : () => limitSheet(x) }, h('span', { cls: 'top' }, h('span', {}, parts.length > 0 && h('span', { cls: 'chev in', 'aria-hidden': 'true' }), x.title), h('span', { cls: own > weekly(x) ? 'num bad' : 'num soft' }, `${money(own, x.cur)} of ${both(weekly(x), x.cur)}`)), meter(own, weekly(x), 'trade'), x.note && h('span', { cls: 'soft' }, x.note)),
    open && h('div', { cls: 'inside' }, parts.map((p) => h('div', { cls: 'top' }, h('span', {}, p.title), h('span', { cls: 'num soft' }, `${both(p.week, x.cur)} a week`))), h('button', { cls: 'btn', type: 'button', onclick: () => limitSheet(x) }, 'Edit')),
    h('div', { cls: 'row wrap' }, h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(on), onclick: () => S.update('budget', NO_BUDGET, (d) => { const y = d.limits.find((z) => z.id === x.id); y.weeks = { ...y.weeks, [wk]: !on }; }) }, spent ? 'That’s all this week' : 'Didn’t spend this week'),
      h('button', { cls: 'btn plain', type: 'button', onclick: () => moneySheet({ kind: 'spent', cat: x.id }) }, 'Log what I spent'), on && h('span', { cls: 'good num' }, kept ? `${both(Math.round(kept), x.cur)} kept` : 'Nothing kept this week')));
}
const keptIn = (x, wk, spentIn) => { const s = spentIn(x, wk); return Math.max(0, weekly(x) - (x.cur === 'PHP' ? s * rate() : s)); };
const sum = (l, f = (x) => x.amount || 0) => l.reduce((n, x) => n + f(x), 0);
/* ---------- pie charts ---------- */
const svg = (tag, props, ...kids) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, v); el.append(...kids); return el; };
/* The list beside it carries every name and amount, so color is never the only clue. Point at or tap a part to pick it out. */
const paint = (list) => {
  const raw = S.get('budget', NO_BUDGET), ids = [...raw.bills, ...raw.limits, ...raw.owed, ...(raw.extras || [])].map((x) => x.id), used = new Set();
  return list.map((x, i) => { if (x.color) return x; let c = x.key && ids.includes(x.key) ? ids.indexOf(x.key) % 16 : i % 16; for (let n = 0; used.has(c) && n < 16; n++) c = (c + 1) % 16; used.add(c); return { ...x, color: `p${c + 1}` }; });
};
function pie(title, note, list, show$ = (v) => money(Math.round(v)), under) {
  const parts = slices(paint(list)); if (!parts.length) return null;
  const xy = (t) => `${(100 * Math.sin(t * 2 * Math.PI)).toFixed(2)} ${(-100 * Math.cos(t * 2 * Math.PI)).toFixed(2)}`, pct = (x) => (x.share < 0.01 ? 'under 1%' : `${Math.round(x.share * 100)}%`);
  const shapes = parts.map((x) => { const el = x.share > 0.9999 ? svg('circle', { r: 100 }) : svg('path', { d: `M0 0L${xy(x.from)}A100 100 0 ${x.share > 0.5 ? 1 : 0} 1 ${xy(x.from + x.share)}Z` }); el.style.setProperty('--c', `var(--${x.color})`); return el; });
  const rows = parts.map((x) => h('button', { type: 'button', c: x.color, 'aria-pressed': 'false' }, h('i', { 'aria-hidden': 'true' }), h('span', {}, x.name), h('span', { cls: 'num' }, show$(x.value)), h('span', { cls: 'num soft' }, pct(x))));
  let held = -1;
  const show = (n) => { box.classList.toggle('picked', n >= 0); [shapes, rows].forEach((l) => l.forEach((el, i) => el.classList.toggle('on', i === n))); };
  const hold = (n) => { held = held === n ? -1 : n; rows.forEach((r, i) => r.setAttribute('aria-pressed', String(i === held))); show(held); };
  const box = h('section', { cls: 'pie' }, h('h2', {}, title), h('p', { cls: 'soft' }, note), svg('svg', { viewBox: '-103 -103 206 206', role: 'img', 'aria-label': `${title}: ${parts.map((x) => `${x.name} ${pct(x)}`).join(', ')}` }, ...shapes), h('div', { cls: 'key' }, rows), under && h('p', { cls: 'soft' }, under));
  [shapes, rows].forEach((l) => l.forEach((el, i) => { el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(i); }); el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(held); }); el.addEventListener('click', () => hold(i)); }));
  return box;
}
/* ---------- Debt ---------- */
const OWE_PIE = [['card', 'Credit cards'], ['loan', 'Loans'], ['other', 'Everything else'], ['collection', 'Collections'], ['closed', 'Old closed accounts']];
const gone = (x) => x.amount > 0 && !oweLeft(x);
function debtView() {
  const b = budget(), owed = sum(b.owed, oweUsd), paid = sum(b.owed, (x) => usd(Math.min(x.paid || 0, x.amount || 0), x.cur, rate())), go = trip(), loans = sum(b.owed, (x) => (oweLeft(x) ? usd(Math.min(x.monthly || 0, oweLeft(x)), x.cur, rate()) : 0)), blank = b.owed.filter((x) => !x.amount).length;
  const groups = OWE_PIE.map(([k, name]) => [k, name, b.owed.filter((x) => (x.kind || 'other') === k && !gone(x))]).filter(([, , l]) => l.length), over = b.owed.filter(gone);
  return h('div', { cls: 'split' }, h('div', { cls: 'cols' }, h('section', { cls: 'now', c: 'sun' }, h('p', { cls: 'soft' }, 'What you owe right now'), h('p', { cls: 'big num' }, money(Math.round(owed))), h('div', { cls: 'left' }, h('i', { w: owed + paid ? (paid / (owed + paid)) * 100 : 0 })),
    h('p', { cls: 'soft num' }, `${money(Math.round(paid))} paid off so far.${loans ? ` Loan payments take ${money(Math.round(loans))} a month.` : ''}${blank ? ` ${blank} still ${blank > 1 ? 'need' : 'needs'} an amount.` : ''}`),
    h('p', { cls: 'soft num' }, `With the ${money(Math.round(go.left))} to save before ${dateText(go.f.deadline, { month: 'long', day: 'numeric' })}, ${owed - go.owed >= 1 ? `and the ${money(Math.round(go.owed))} to pay by then, it comes` : 'both come'} to ${money(Math.round(go.owed + go.left))}.${owed - go.owed >= 1 ? ` The other ${money(Math.round(owed - go.owed))} is collections and old accounts, with no date set.` : ''}`)),
    pie('Where your debt is', 'What is left to pay, in dollars.', OWE_PIE.map(([k, name], i) => ({ name, color: `p${i + 1}`, value: sum(b.owed.filter((x) => (x.kind || 'other') === k), oweUsd) })))),
  h('div', { cls: 'cols' }, h('div', { cls: 'row' }, h('h2', { cls: 'grow' }, 'What you owe'), h('button', { cls: 'btn', type: 'button', onclick: () => oweSheet() }, 'Add')),
    groups.length ? groups.map(([k, name, l]) => fold('owe-' + k, `${name}, ${money(Math.round(sum(l, oweUsd)))}`, h('div', { cls: 'list' }, l.map(oweRowOff)))) : h('p', { cls: 'soft' }, 'Debts and one-time things to pay. Task notes can land here too.'), over.length > 0 && fold('owe-done', `Paid off, ${over.length}`, h('div', { cls: 'list' }, over.map(oweRowOff)), { shut: true })));
}
/* ---------- what was really spent ---------- */
let histBy = 'month', histBack = 0, histAt = '';
const HIST = [['week', 'Weeks', 6], ['month', 'Months', 6], ['year', 'Years', 3]];
function historyPart(say) {
  const day = nowT().day, raw = S.get('budget', NO_BUDGET), count = HIST.find(([k]) => k === histBy)[2], keys = periods(day, histBy, count, histBack), first = histBy === 'year' ? keys[0] + '-01' : keys[0].slice(0, 7), last = histBy === 'year' ? keys.at(-1) + '-12' : histBy === 'month' ? keys.at(-1) : P.addDays(keys.at(-1), 6).slice(0, 7);
  const months = []; for (let m = first; m <= last && m <= monthOf(day); m = addMonth(m)) months.push(m);
  const live = Boolean(bank?.on && bank.synced_at), tx = live ? bankTx() : [], from = tx.map((t) => t.day).sort()[0] || '~', logged = months.flatMap((m) => S.get('money:' + m, [])).filter((e) => !live || e.day < from);
  const lyft = HAVE(raw.biz).find((x) => /lyft/i.test(x.title))?.id || '', all = spending({ bills: HAVE(raw.bills), owed: HAVE(raw.owed), limits: raw.limits }, [...logged, ...tx.filter((t) => t.amount < 0 && t.cat !== 'skip' && !t.cat.startsWith('bill:')).map((t) => ({ kind: t.cat === 'gas' ? 'gas' : 'spent', cat: t.cat, amount: -t.amount, day: t.day }))], rate(), lyft).filter(inBook);
  const at = keys.includes(histAt) ? histAt : keys.at(-1), of = (k) => all.filter((x) => periodOf(x, histBy) === k), totals = keys.map((k) => sum(of(k), (x) => x.value)), top = Math.max(...totals, 1);
  const name = (k, long) => (histBy === 'year' ? k : histBy === 'month' ? monthName(k, long ? { month: 'long', year: 'numeric' } : { month: 'short' }) : long ? weekName(k) : dateText(k, { month: 'short', day: 'numeric' }));
  const chosen = breakdown(of(at)), total = sum(chosen, (x) => x.value), loose = histBy === 'week' ? all.filter((x) => !x.day && (x.month === at.slice(0, 7) || x.month === P.addDays(at, 6).slice(0, 7))) : [];
  const move = (n) => () => { histBack = Math.max(0, histBack + n); histAt = ''; render(); };
  return fold('history', 'What you really spent', [h('div', { cls: 'row wrap', role: 'group', 'aria-label': 'Group by' }, HIST.map(([k, label]) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(histBy === k), onclick: () => { histBy = k; histBack = 0; histAt = ''; render(); } }, label))),
    h('div', { cls: 'bars', role: 'group', 'aria-label': `Spending by ${histBy}` }, keys.map((k, i) => h('button', { type: 'button', 'aria-pressed': String(k === at), 'aria-label': `${name(k, true)}: ${say(totals[i])}`, onclick: () => { histAt = k; render(); } }, h('span', { cls: 'num' }, totals[i] ? (book === 'ph' ? money(Math.round(totals[i] * rate()), 'PHP') : money(Math.round(totals[i]))) : '–'), h('span', { cls: 'bar' }, h('i', { style: `height:${totals[i] ? Math.max(2, (totals[i] / top) * 100) : 0}%` })), h('span', { cls: 'soft' }, name(k))))),
    h('div', { cls: 'row' }, h('button', { cls: 'btn plain', type: 'button', onclick: move(count) }, '‹ Earlier'), h('span', { cls: 'grow' }), histBack > 0 && h('button', { cls: 'btn plain', type: 'button', onclick: move(-count) }, 'Later ›')),
    chosen.length ? pie(name(at, true), `${say(total)} spent, on what:`, chosen, say) : h('p', { cls: 'soft' }, `Nothing marked paid or logged for ${name(at, true).replace(/^(This|Last|Next|Week)/, (w) => w.toLowerCase())} yet.`),
    loose.length > 0 && h('p', { cls: 'soft' }, `Not in the weeks, because the day was not kept: ${[...new Set(loose.map((x) => x.name))].join(', ')}. Look under Months. From now on Mii keeps the day.`)]);
}
function budgetView() {
  const day = nowT().day, m = monthOf(day), b = budget(), all = S.get('money:' + m, []).filter((e) => !e.del), t = P.totals(all);
  const loans = sum(b.owed, (x) => loanMonth(x, m)), bills = sum(b.bills, inUsd), taken = sum(b.bills, (x) => usd(billTaken(x, m), x.cur, rate())), unpaid = sum(b.bills.filter((x) => !x.paid?.[m]), inUsd) + sum(b.owed, (x) => usd(loanTaken(x, m).open, x.cur, rate())), perWeek = sum(b.limits, (x) => usd(weekly(x), x.cur, rate()));
  /* With a bank connected, its numbers replace the ones logged by hand, so nothing counts twice. */
  const live = Boolean(bank?.on && bank.synced_at), sorted = live ? bankTx() : [], s = live && B.monthSums(sorted, m), gas = live ? s.by.gas || 0 : t.gas, spent = live ? s.spent - gas : t.spent, made = live ? s.made : t.lyft + t.other;
  const spentIn = (x, wk) => { const end = P.addDays(wk, 6); return live ? sum(sorted.filter((e) => e.cat === x.id && e.day >= wk && e.day <= end), (e) => -e.amount) : sum(Array.from({ length: 7 }, (_, i) => P.addDays(wk, i)).flatMap(ledger).filter((e) => e.kind === 'spent' && e.cat === x.id)); };
  const kept = sum(b.limits, (x) => usd(sum(Object.keys(x.weeks || {}).filter((wk) => x.weeks[wk] && monthOf(wk) === m), (wk) => keptIn(x, wk, spentIn)), x.cur, rate())), plan = bills + sum(b.owed, loanPlan) + (perWeek * 52) / 12;
  const mine = inBook, bookName = (book === 'biz' && b.biz.find((x) => x.id === biz)?.title) || BOOKS.find(([id]) => id === book)?.[1], own = b.bills.filter(mine), later = b.later.filter(mine), weeks = b.limits.filter(mine), ownBills = sum(own, inUsd), ownWeek = sum(weeks, (x) => usd(weekly(x), x.cur, rate())), ownOwed = b.owed.filter((x) => isLoan(x) && !oldDebt(x) && (oweLeft(x) > 0 || !x.amount) && mine(x)), ownLoans = sum(ownOwed, loanPlan), weeksLater = b.limitsLater.filter(mine);
  const say = (v) => (book === 'ph' ? both(Math.round(v * rate()), 'PHP') : v > 0 && v < 1 ? 'under $1' : money(Math.round(v)));
  const pieces = [...own.map((x) => ({ key: x.id, name: x.title, value: inUsd(x) })), ...ownOwed.map((x) => ({ key: x.id, name: x.title, value: loanPlan(x) })), ...weeks.map((x) => ({ key: x.id, name: x.title, value: (usd(weekly(x), x.cur, rate()) * 52) / 12 }))].sort((x, y) => y.value - x.value);
  const blank = own.filter((x) => !x.amount).map((x) => x.title), noPrice = blank.length ? `Not in the chart until you add the amount: ${blank.join(', ')}.` : '';
  const part = (id, title, add, rows, empty, more) => fold(id, title, [more, rows.length ? h('div', { cls: 'list' }, rows) : h('p', { cls: 'soft' }, empty)], { extra: h('button', { cls: 'btn', type: 'button', onclick: () => add() }, 'Add') });
  return h('div', { cls: 'split' }, h('div', { cls: 'cols' },
    h('section', { cls: 'now', c: 'sun' }, h('p', { cls: 'soft' }, `${dateText(day, { month: 'long' })}, after gas, spending and every bill`), h('p', { cls: 'big num' }, `${money(Math.round(made - gas - spent - taken - loans))} left`),
      h('p', { cls: 'soft num' }, `Made ${money(made)}. Gas ${money(gas)}, spending ${money(spent)}, bills and loans ${money(Math.round(taken + loans))}${unpaid ? ` with ${money(Math.round(unpaid))} still to pay` : ''}. ${live ? 'This comes from your bank, so what you log by hand is not added.' : 'Trading is left out.'}`)),
    plan > 0 && h('p', { cls: 'soft num' }, `Bills, loans and weekly spending come to about ${money(Math.round(plan))} a month, with pesos counted at ₱${rate()} to $1.${kept >= 1 ? ` You kept ${money(Math.round(kept))} of it this month by spending less.` : ''} `, h('button', { cls: 'btn plain', type: 'button', style: 'padding:0;min-height:0', onclick: rateSheet }, 'Change the rate')),
    h('div', { cls: 'row wrap', role: 'group', 'aria-label': 'Which budget' }, [['all', 'Everything'], ...BOOKS].map(([id, label]) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(book === id), onclick: () => { book = id; biz = ''; render(); } }, label))),
    book === 'biz' && h('div', { cls: 'row wrap', role: 'group', 'aria-label': 'Which business' }, b.biz.length > 1 && [{ id: '', title: 'All of them' }, ...b.biz].map((x) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(biz === x.id), onclick: () => { biz = x.id; render(); } }, x.title)), biz && h('button', { cls: 'btn plain', type: 'button', onclick: () => bizSheet(b.biz.find((x) => x.id === biz)) }, 'Edit name'), h('button', { cls: 'btn plain', type: 'button', onclick: () => bizSheet() }, 'Add a business')),
    pieces.some((x) => x.value > 0) ? pie(book === 'all' ? 'Where your month goes' : `Your ${bookName} budget`, `${say(sum(pieces, (x) => x.value))} a month for planned bills, loans and weekly spending.`, pieces, say, noPrice) : h('section', { cls: 'pie' }, h('h2', {}, `Your ${bookName} budget`), h('p', { cls: 'soft' }, noPrice || 'Nothing here yet. Add a bill or weekly spending and pick this budget.')),
    historyPart(say),
    live && txPart(sorted, m),
    part('bills', ownBills ? `Monthly bills, ${say(ownBills)}` : 'Monthly bills', billSheet, own.map(billRow), 'Add rent, phone, insurance and the rest. Mii shows each one on Today when it is close.', null),
    ownOwed.length > 0 && fold('loans', ownLoans ? `Loans, ${say(ownLoans)} a month` : 'Loans', h('div', { cls: 'list' }, ownOwed.map(oweRowOff))),
    later.length > 0 && fold('laterbills', `Future monthly bills, ${later.length}`, [h('div', { cls: 'list' }, later.map(laterRow)), h('p', { cls: 'soft' }, 'Not counted yet. Tap Start when you begin paying it.')])),
  h('div', { cls: 'cols' },
    part('limits', ownWeek ? `Weekly spending, ${say(ownWeek)} a week` : 'Weekly spending', limitSheet, weeks.map((x) => limitRow(x, spentIn)), 'Set an amount a week for food, fun and so on. Log what you spend with Log money.', [weekNotePart(day), extraPart(b.extras.filter(mine))]),
    weeksLater.length > 0 && fold('laterweeks', `Future weekly spending, ${weeksLater.length}`, [h('div', { cls: 'list' }, weeksLater.map(limitLater)), h('p', { cls: 'soft' }, 'Not counted yet. Tap Start when you begin spending on it.')]),
    fundPart('Saving up for'),
    bankPart()));
}

/* ---------- Bank ---------- */
let bank = null, bankError = '', bankAll = false;
async function loadBank() {
  if (!S.state.session) return;
  try {
    const day = nowT().day, m = monthOf(day);
    bank = await S.readBank(P.addDays(m + '-01', -5)); bankError = '';
    /* A transaction sorted as a bill marks that bill paid, unless he already said otherwise. */
    const seen = Object.keys(B.monthSums(bankTx(), m).bills).filter((id) => budget().bills.some((x) => x.id === id && x.paid?.[m] === undefined));
    if (seen.length) S.update('budget', NO_BUDGET, (d) => d.bills.forEach((x) => { if (seen.includes(x.id)) x.paid = { ...x.paid, [m]: true }; }));
  } catch (e) { bankError = navigator.onLine ? e.message : 'this needs the internet'; }
  render();
}
/* Only dollar accounts go into the budget. */
const bankTx = () => { const usd = new Set(bank.accounts.filter((a) => a.currency === 'USD').map((a) => a.id)); return B.sortTx(bank.tx.filter((t) => usd.has(t.account_id)), S.get('bankTags', {})); };
const catName = (c) => (c.startsWith('bill:') ? budget().bills.find((x) => x.id === c.slice(5))?.title : { income: 'Money in', gas: 'Gas', other: 'Something else', skip: 'Not counted' }[c] || budget().limits.find((x) => x.id === c)?.title) || 'Needs sorting';
const txRow = (t) => h('button', { cls: 'item', type: 'button', onclick: () => txSheet(t) }, h('span', { cls: 'top' }, h('span', { style: 'overflow-wrap:anywhere' }, t.description), h('span', { cls: t.amount > 0 ? 'num good' : 'num' }, (t.amount > 0 ? '+' : '−') + money(Math.abs(t.amount)))), h('span', { cls: 'soft' }, `${dateText(t.day, { month: 'short', day: 'numeric' })}, ${catName(t.cat)}`));
function txSheet(t) {
  const b = budget(), shop = B.merchant(t.description), kinds = [...b.limits.map((x) => [x.id, x.title]), ['gas', 'Gas'], ...b.bills.map((x) => ['bill:' + x.id, `Bill: ${x.title}`]), ['other', 'Something else'], ['income', 'Money in'], ['skip', 'Do not count it (moved between my accounts)']];
  openSheet('What was this?', [h('p', {}, t.description), h('p', { cls: 'soft num' }, `${money(t.amount)}, ${dateText(t.day)}`), choose('Put it under', 'cat', kinds.some(([k]) => k === t.cat) ? t.cat : t.amount > 0 ? 'income' : kinds[0][0], kinds),
    shop && h('label', { cls: 'row' }, h('input', { type: 'checkbox', name: 'rule' }), h('span', {}, `Always do this for ${shop}`))], null, (v) => {
    S.update('bankTags', {}, (d) => {
      const put = (list, id) => { const l = (d[list] ||= []), x = l.find((y) => y.id === id); if (x) x.cat = v.cat; else l.push({ id, cat: v.cat }); };
      put('tx', t.id); if (v.rule) put('rules', shop + (t.amount > 0 ? '+' : '-'));
    });
    if (v.cat.startsWith('bill:')) S.update('budget', NO_BUDGET, (d) => { const x = d.bills.find((y) => y.id === v.cat.slice(5)); x.paid = { ...x.paid, [monthOf(t.day)]: true }; x.on = { ...x.on, [monthOf(t.day)]: t.day }; });
  });
}
async function bankRun(action, token, done) {
  const out = await S.bankDo(action, token);
  await loadBank();
  toast(out.fresh ? 'Already checked within the last hour' : out.messages?.[0] || done);
}
function connectSheet() {
  const msg = h('p', { cls: 'bad', role: 'alert' });
  let busy = false;
  const form = openSheet('Connect your bank', [
    h('ol', { cls: 'steps' }, h('li', {}, h('a', { href: 'https://bridge.simplefin.org/simplefin/create', target: '_blank', rel: 'noopener noreferrer' }, 'Open SimpleFIN'), ' and make your account. They charge $1.50 a month or $15 a year.'), h('li', {}, 'Connect your bank there. Mii never sees your bank password.'), h('li', {}, 'On their My Accounts page, under Apps, click New Connection and create a setup token. It is one long line of letters and numbers, and it works once.'), h('li', {}, 'Copy the whole token and paste it here.')),
    field('Setup token', 'token', '', { rows: 3, required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }, 'textarea'),
    h('p', { cls: 'soft' }, 'Mii can only read balances and transactions. It cannot move money.'), msg], null, (v) => {
    if (busy) return false;
    const go = form.querySelector('[type=submit]'); busy = go.disabled = true; go.textContent = 'Connecting'; msg.textContent = '';
    bankRun('connect', v.token, 'Your bank is connected').then(() => sheet.close(), (e) => { msg.textContent = e.name === 'TimeoutError' ? 'This is taking too long. Close this and look at Budget again in a minute.' : e.message; busy = go.disabled = false; go.textContent = 'Connect'; });
    return false;
  }, 'Connect');
}
const disconnectSheet = () => openSheet('Disconnect your bank?', [h('p', {}, 'Mii forgets the connection and deletes the balances and transactions it brought in. Your bills, limits and what you owe stay.'), h('p', { cls: 'soft' }, 'To stop paying for SimpleFIN, cancel it on their site too.')], null, () => { bankRun('disconnect', null, 'Your bank is disconnected').catch((e) => toast(e.message)); }, 'Disconnect');
function bankPart() {
  if (!S.state.session) return null;
  const top = (...kids) => fold('bank', 'Your bank', kids);
  if (!bank) return top(h('p', { cls: 'soft' }, bankError ? `Your bank did not load: ${bankError}` : 'Loading'));
  if (!bank.on) return top(h('p', { cls: 'soft' }, 'Connect it and Mii fills in what you make and spend by itself. Read only.'), h('div', {}, h('button', { cls: 'btn', type: 'button', onclick: connectSheet }, 'Connect your bank')));
  const at = bank.synced_at && new Date(bank.synced_at).toLocaleString('en-US', { timeZone: settings().tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return top(bank.accounts.length > 0 && h('div', { cls: 'list' }, bank.accounts.map((a) => h('div', { cls: 'row' }, h('span', { cls: 'grow' }, a.name, h('span', { cls: 'soft', style: 'display:block' }, a.bank)), h('b', { cls: 'num' }, a.currency === 'USD' ? money(a.balance) : `${a.balance} ${/^[A-Z]{3}$/.test(a.currency) ? a.currency : 'points'}`)))),
    (bank.messages || []).map((x) => h('p', { cls: 'bad' }, x)), h('p', { cls: 'soft' }, bankError ? `Could not refresh: ${bankError}` : at ? `Updated ${at}. Mii checks three times a day.` : 'No update has come in yet.'),
    h('div', { cls: 'row wrap' }, h('button', { cls: 'btn', type: 'button', onclick: async (e) => { e.target.disabled = true; try { await bankRun('sync', null, 'Your bank is up to date'); } catch (err) { toast(err.message); } render(); } }, 'Update now'), h('button', { cls: 'btn plain', type: 'button', onclick: disconnectSheet }, 'Disconnect')));
}
function txPart(sorted, m) {
  const mine = sorted.filter((t) => monthOf(t.day) === m), open = mine.filter((t) => !t.cat), shown = bankAll ? mine : open.slice(0, 8);
  return h('section', { cls: 'stack' }, h('div', { cls: 'row' }, h('h2', { cls: 'grow' }, bankAll ? 'Everything this month' : open.length ? `Needs sorting, ${open.length}` : 'Bank transactions'), h('button', { cls: 'btn', type: 'button', onclick: () => { bankAll = !bankAll; render(); } }, bankAll ? 'Show less' : 'See all')),
    shown.length ? h('div', { cls: 'list' }, shown.map(txRow)) : h('p', { cls: 'soft' }, mine.length ? 'Everything is sorted.' : 'Nothing from your bank this month yet.'));
}

/* ---------- Money ---------- */
let moneyView = 'made';
function moneyTab() {
  const pick = (id, label) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(moneyView === id), onclick: () => { moneyView = id; render(); if (id === 'budget') loadBank(); } }, label);
  return h('div', { cls: 'cols' }, h('header', { cls: 'row' }, h('h1', { cls: 'grow' }, 'Money'), h('button', { cls: 'btn main', type: 'button', onclick: () => moneySheet({ kind: moneyView === 'made' ? 'lyft' : 'spent' }) }, 'Log money')), h('div', { cls: 'row wrap' }, pick('made', 'Lyft and trading'), pick('budget', 'Budget'), pick('debt', 'Debt')), moneyView === 'budget' ? budgetView() : moneyView === 'debt' ? debtView() : madeView());
}
function madeView() {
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
    h('span', { cls: 'top' }, h('span', {}, KINDS.find(([k]) => k === e.kind)[1]), h('span', { cls: 'num' }, e.kind === 'compound' ? `${e.points} ${e.unit === 'forex' ? 'pips' : 'points'}${e.amount ? `, ${money(e.amount)}` : ''}` : (e.kind === 'gas' || e.kind === 'spent' ? '−' : '') + money(e.amount))),
    h('span', { cls: 'soft' }, [dateText(e.day, { weekday: 'short', month: 'short', day: 'numeric' }), e.hours && `${e.hours} hours`, e.price && `$${e.price} a gallon`, e.cat && budget().limits.find((x) => x.id === e.cat)?.title, e.note].filter(Boolean).join(', '))))) : h('p', { cls: 'soft' }, 'Nothing logged yet. Finishing a Lyft run asks for the amount by itself.')));
}

/* ---------- Goals ---------- */
const usd = (n, cur, rate) => (cur === 'PHP' ? n / rate : n);
const OWNER = { me: 'You', claude: 'Claude', love: 'Partner', later: 'Later' };
const STAT = { todo: 'Not started', doing: 'Working on it', done: 'Finished' };
function goalsTab() {
  const { f, target, saved, left, days, owed } = trip();
  return h('div', { cls: 'split' }, h('div', { cls: 'cols' },
    h('header', {}, h('h1', {}, 'Goals')),
    h('section', { cls: 'now', c: 'sun' }, h('p', { cls: 'soft num' }, `Before ${dateText(f.deadline, { month: 'long', day: 'numeric' })}, ${days} days away`), h('p', { cls: 'big num' }, `${money(Math.round(left))} to go`), h('div', { cls: 'left' }, h('i', { w: (saved / target) * 100 })),
      h('p', { cls: 'soft num' }, `${money(Math.ceil(left / days))} put away each day gets there, on top of rent, food and gas. ${money(Math.round(saved))} saved of ${money(Math.round(target))}.`),
      owed > 0 && h('p', { cls: 'soft num' }, `Paying off the ${money(Math.round(owed))} you owe as well makes it ${money(Math.round(left + owed))}, or ${money(Math.ceil((left + owed) / days))} a day.`)),
    fundPart('What the money is for')),
  h('div', { cls: 'cols' },
    goals && goals.length > 0 && fold('goals27', `${goals.map((x) => x.period_end.slice(0, 4)).sort().pop()} goals`, h('div', { cls: 'list' }, goals.map((x) => h('div', {}, h('strong', {}, x.title), h('p', { cls: 'soft' }, x.target_metric))))),
    workingOn(),
    taskList(true)));
}
const listSheet = (key, x, title, body, read, list = 'items') => openSheet(title, body, x.id && h('button', { cls: 'btn', type: 'button', onclick: () => { S.update(key, {}, (d) => { d[list].find((y) => y.id === x.id).del = true; }); sheet.close(); } }, 'Remove'),
  (v) => S.update(key, {}, (d) => { const l = (d[list] ||= []), next = { ...x, ...read(v), id: x.id || uid() }, i = l.findIndex((y) => y.id === next.id); if (i < 0) l.push(next); else l[i] = next; }));
const partsOf = (x) => (x.parts || []).filter((p) => !p.del);
const fundRow = (x) => { const parts = partsOf(x), got = parts.filter((p) => p.got).length; return h('button', { cls: 'item', type: 'button', onclick: () => fundSheet(x) }, h('span', { cls: 'top' }, h('span', {}, x.title), h('span', { cls: 'num soft' }, x.target ? `${money(x.saved, x.cur)} of ${money(x.target, x.cur)}` : 'Set a target')), x.target > 0 && meter(x.saved, x.target, 'sun'), (parts.length > 0 || x.note) && h('span', { cls: 'soft' }, [parts.length > 0 && `${got} of ${parts.length} bought`, x.note].filter(Boolean).join('. '))); };
function fundPart(title) {
  const all = S.get('funds').items.filter((x) => !x.del), later = all.filter((x) => x.later);
  return fold('funds', title, [h('div', { cls: 'list' }, all.filter((x) => !x.later).map(fundRow)),
    [['ph', 'Later, for the Philippines'], ['us', 'Later, camping in America']].map(([k, name]) => [k, name, later.filter((x) => (x.place || 'ph') === k)]).filter(([, , l]) => l.length).map(([, name, l]) => fold('funds-' + name, name, [h('div', { cls: 'list' }, l.map(fundRow)), h('p', { cls: 'soft' }, 'Not counted before the trip.')], { small: true })), h('p', { cls: 'soft num' }, `Pesos counted at ₱${rate()} to $1.`)], { extra: h('button', { cls: 'btn', type: 'button', onclick: () => fundSheet() }, 'Add') });
}
let allDates = false;
function datesPart() {
  const day = nowT().day, l = S.get('milestones').items.filter((m) => !m.del && stillAhead(m.date, day)).sort((a, b) => (a.date + '-99-99').slice(0, 10).localeCompare((b.date + '-99-99').slice(0, 10)));
  return fold('dates', 'Dates coming up', [h('div', { cls: 'list' }, (allDates ? l : l.slice(0, 4)).map((m) => h('button', { cls: 'item', type: 'button', onclick: () => dateSheet(m) }, h('span', { cls: 'top' }, h('span', {}, m.title), h('span', { cls: 'soft num' }, m.date.length < 10 ? dateIn(m.date, day) : `${P.daysBetween(day, m.date).toLocaleString()} days`)), h('span', { cls: 'soft' }, [m.date.length === 4 ? `Any time in ${m.date}` : m.date.length === 7 ? `Any day in ${dateText(m.date + '-15', { month: 'long', year: 'numeric' })}` : dateText(m.date, { month: 'long', day: 'numeric', year: 'numeric' }), m.note].filter(Boolean).join('. '))))),
    l.length > 4 && h('div', {}, h('button', { cls: 'btn plain', type: 'button', style: 'padding-inline:0', onclick: () => { allDates = !allDates; render(); } }, allDates ? 'Show fewer' : `See all ${l.length}`))], { extra: h('button', { cls: 'btn', type: 'button', onclick: () => dateSheet() }, 'Add') });
}
/* A savings goal can hold a shopping list. */
function fundSheet(x = {}) {
  const parts = partsOf(x), gone = new Set(), priced = parts.reduce((n, p) => n + (p.price || 0), 0);
  const rows = parts.map((p) => { const row = h('div', { cls: 'part' }, h('input', { type: 'checkbox', name: 'got-' + p.id, checked: Boolean(p.got), 'aria-label': `Bought ${p.title}` }), h('span', { cls: 'grow' }, p.title), h('input', { name: 'price-' + p.id, value: p.price || '', 'aria-label': `Price of ${p.title}`, placeholder: 'Price', ...NUM, min: 0 }), h('button', { cls: 'btn plain', type: 'button', 'aria-label': `Remove ${p.title}`, onclick: () => { gone.add(p.id); row.remove(); } }, '×')); return row; });
  listSheet('funds', x, x.title || 'Save for something', [field('Name', 'title', x.title, { required: true }), h('div', { cls: 'two' }, field('Target', 'target', x.target, NUM), choose('Money', 'cur', x.cur || 'USD', CUR)), h('div', { cls: 'two' }, field('Saved so far', 'saved', x.saved ?? 0, NUM), field('Add to it now', 'add', '', NUM)),
    choose('When', 'when', x.later ? x.place || 'ph' : 'trip', [['trip', 'Before the trip'], ['ph', 'Later, for the Philippines'], ['us', 'Later, camping in America']]), field('Note', 'note', x.note),
    parts.length > 0 && h('div', { cls: 'stack' }, h('p', { cls: 'soft num' }, `Check off what you have bought.${priced ? ` The prices add up to ${money(priced, x.cur)}.` : ''}`), rows), h('div', { cls: 'two' }, field('Add a thing to buy', 'newPart', ''), field('Its price, if you know it', 'newPrice', '', { ...NUM, min: 0 }))],
  (v) => ({ title: v.title, target: Number(v.target) || 0, cur: v.cur, saved: (Number(v.saved) || 0) + (Number(v.add) || 0), later: v.when !== 'trip', place: v.when === 'us' ? 'us' : 'ph', note: v.note,
    parts: [...(x.parts || []).map((p) => (gone.has(p.id) ? { ...p, del: true } : p.del ? p : { ...p, got: Boolean(v['got-' + p.id]), price: Number(v['price-' + p.id]) || 0 })), ...(v.newPart.trim() ? [{ id: uid(), title: v.newPart.trim(), price: Number(v.newPrice) || 0 }] : [])] }));
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/* A date that can be a full day, only a month, or only a year. */
const whenFields = (at = '', label = 'When, year', none = false) => {
  const [y = '', m = '', d = ''] = at.split('-'), first = +nowT().day.slice(0, 4), years = [...new Set([...Array.from({ length: 11 }, (_, i) => String(first + i)), y])].filter(Boolean).sort();
  return h('div', { cls: 'three' }, choose(label, 'y', y || (none ? '' : String(first)), [...(none ? [['', 'No date']] : []), ...years.map((v) => [v, v])]), choose('Month', 'm', m, [['', 'Any time'], ...MONTHS.map((n, i) => [String(i + 1).padStart(2, '0'), n])]), choose('Day', 'd', d ? String(+d) : '', [['', 'Not sure'], ...Array.from({ length: 31 }, (_, i) => [String(i + 1), String(i + 1)])]));
};
const whenValue = ({ y, m, d }) => (!y ? '' : !m ? y : !Number(d) ? `${y}-${m}` : `${y}-${m}-${String(Math.min(Number(d), new Date(Date.UTC(+y, +m, 0)).getUTCDate())).padStart(2, '0')}`);
const dateSheet = (x = {}) => listSheet('milestones', x, x.title || 'Add a date', [field('What happens', 'title', x.title, { required: true }), whenFields(x.date), field('Note', 'note', x.note)], (v) => ({ title: v.title, date: whenValue(v), note: v.note }));
const projectSheet = (x = {}) => {
  return listSheet('projects', x, x.title || 'Something to work on', [field('Name', 'title', x.title, { required: true }), h('div', { cls: 'two' }, field('Part of', 'area', x.area, { required: true }), choose('Where it stands', 'status', x.status || 'todo', Object.entries(STAT))),
    whenFields(x.by, 'Done by, year', true),
    x.guess && h('p', { cls: 'soft' }, 'This date is a guess. Saving keeps it as yours.'),
    choose('Who does it', 'owner', x.owner || 'me', Object.entries({ ...OWNER, love: NAME('love') })), field('Next step', 'next', x.next)],
  ({ y, m, d, ...v }) => ({ ...v, guess: false, by: whenValue({ y, m, d }) }));
};
/* What he is working on, in date order: this month first, then the months and years ahead. */
function workingOn() {
  const day = nowT().day, now = day.slice(0, 7), next = P.addDays(now + '-28', 7).slice(0, 7), all = S.get('projects').items.filter((x) => !x.del), g = byDate(all, day);
  const name = (k) => (k.length === 4 ? `Any time in ${k}` : MONTHS[+k.slice(5) - 1] + (k === now ? ', this month' : ''));
  const was = (by) => (by.length === 10 ? dateText(by, { month: 'short', day: 'numeric' }) : by.length === 7 ? MONTHS[+by.slice(5) - 1] : by);
  const row = (x) => h('button', { cls: 'item', type: 'button', onclick: () => projectSheet(all.find((y) => y.id === x.id)) }, h('span', { cls: 'top' }, h('span', {}, x.title), h('span', { cls: x.status === 'done' ? 'good' : 'soft' }, STAT[x.status])),
    h('span', { cls: 'soft' }, [x.late ? h('span', { cls: 'bad' }, `Was set for ${was(x.by)}. `) : x.by?.length === 10 && `By ${was(x.by)}. `, [x.area, x.owner === 'love' ? NAME('love') : OWNER[x.owner], x.next, x.guess && 'Date is a guess'].filter(Boolean).join('. ')]));
  const list = (l) => h('div', { cls: 'list' }, l.map(row));
  return fold('building', 'What we’re working on', [
    g.years.map(({ year, months }) => fold('work-' + year, year, months.length === 1 && months[0].key === year ? list(months[0].items) : months.map(({ key, items }) => fold('work-in-' + key, `${name(key)}, ${items.length}`, list(items), { small: true, shut: key !== now && key !== next })), { small: 'year' })),
    g.none.length > 0 && fold('work-none', `No date yet, ${g.none.length}`, list(g.none), { small: true }), g.done.length > 0 && fold('work-done', `Finished, ${g.done.length}`, list(g.done), { small: true, shut: true }),
    all.some((x) => x.guess && x.status !== 'done') && h('p', { cls: 'soft' }, 'Some dates are guesses. Tap one to set your own.')], { extra: h('button', { cls: 'btn', type: 'button', onclick: () => projectSheet() }, 'Add') });
}

/* ---------- Family ---------- */
function careDue(pid) {
  const c = care(pid), day = nowT().day;
  return c.items.filter((x) => !x.del).map((x) => { const last = c.log.filter((l) => l.item === x.id && !l.del).map((l) => l.day).sort().pop() || null; return { ...x, last, left: last ? P.daysBetween(day, P.addDays(last, x.every)) : null }; }).sort((a, b) => (a.left ?? 999) - (b.left ?? 999));
}
const careRow = (c, pid, who) => h('div', { cls: 'row' }, h('button', { cls: 'btn plain grow', type: 'button', style: 'text-align:left;color:inherit;padding-inline:0', onclick: () => careSheet(c, pid) }, who ? `${who}: ${c.title}` : c.title, h('span', { cls: c.left !== null && c.left < 0 ? 'bad' : 'soft', style: 'display:block;font-weight:400' },
  c.left === null ? `Every ${c.every} days. When was the last one?` : c.left < 0 ? `${-c.left} days late` : c.left === 0 ? 'Due today' : `Due in ${c.left} days`)), h('button', { cls: 'btn', type: 'button', onclick: () => logCare(c.id, pid) }, 'Did it today'));
const careSheet = (c = {}, pid) => openSheet(c.title || 'Add to keep up with', [field('Name', 'title', c.title, { required: true }), h('div', { cls: 'two' }, field('Every how many days', 'every', c.every, { ...NUM, required: true, min: 1 }), field('Last done', 'last', c.last, { type: 'date', max: nowT().day })), field('Note', 'note', c.note)],
  c.id && h('button', { cls: 'btn', type: 'button', onclick: () => { editCare(pid, (d) => { d.items.find((y) => y.id === c.id).del = true; }); sheet.close(); } }, 'Remove'),
  (v) => editCare(pid, (d) => { const x = { id: c.id || uid(), title: v.title, every: Number(v.every), note: v.note }, i = d.items.findIndex((y) => y.id === x.id); if (i < 0) d.items.push(x); else d.items[i] = x; if (v.last && v.last !== c.last) d.log.push({ id: uid(), item: x.id, day: v.last }); }));
function dogTab() {
  const list = careDue(), days = lastDays(7);
  const walks = days.map((d) => plan(d).blocks.filter((b) => b.kind === 'dog' && b.st?.s === 'done').length);
  const parks = S.get('care').log.filter((l) => l.item === 'park' && days.includes(l.day)).length;
  return h('div', { cls: 'cols', style: 'max-width:640px' }, backToFamily(), h('header', { cls: 'row' }, h('h1', { cls: 'grow' }, NAME('dog')), h('button', { cls: 'btn', type: 'button', onclick: () => careSheet() }, 'Add care')),
    h('section', { cls: 'trio' }, h('div', { cls: 'cell' }, h('b', {}, String(walks[0])), h('span', { cls: 'soft' }, 'times out today')), h('div', { cls: 'cell' }, h('b', {}, String(walks.reduce((a, b) => a + b, 0))), h('span', { cls: 'soft' }, 'times out in 7 days')), h('div', { cls: 'cell' }, h('b', {}, `${parks} of 2`), h('span', { cls: 'soft' }, 'dog park trips in 7 days'))),
    h('section', { cls: 'stack' }, h('h2', {}, 'What is due'), h('div', { cls: 'list' }, list.map((c) => careRow(c))), list.some((c) => c.guess) && h('p', { cls: 'soft' }, 'Bath, nails, ears and teeth are starting guesses. Tap one to set how often.')));
}

const people = () => S.get('people', { items: [] }).items.filter((x) => !x.del);
const peopleDue = () => people().flatMap((p) => careDue(p.id).map((c) => ({ ...c, pid: p.id, who: p.name }))).sort((a, b) => (a.left ?? 999) - (b.left ?? 999));
let person = null;
const go = (id) => { person = id; scrollTo(0, 0); render(); };
const backToFamily = () => h('div', {}, h('button', { cls: 'btn plain', type: 'button', style: 'padding-inline:0', onclick: () => go(null) }, '‹ Family'));
const birthday = (p) => { if (!p.birthday) return null; const day = nowT().day, on = (y) => y + p.birthday.slice(4); const next = on(day.slice(0, 4)) >= day ? on(day.slice(0, 4)) : on(String(+day.slice(0, 4) + 1)); const n = P.daysBetween(day, next); return n === 0 ? 'Birthday is today' : `Birthday in ${n} days, ${dateText(next, { month: 'long', day: 'numeric' })}`; };
const personSheet = (p = {}) => {
  const all = people(), tick = (name, label, on) => h('label', { cls: 'row' }, h('input', { type: 'checkbox', name, checked: on }), h('span', {}, label)), mine = new Set(links(all).filter((l) => l.a === p.id || l.b === p.id).map((l) => (l.a === p.id ? l.b : l.a)));
  return listSheet('people', p, p.name || 'Add someone', [h('div', { cls: 'two' }, field('Name', 'name', p.name, { required: true }), field('Who they are to you', 'rel', p.rel)), h('div', { cls: 'two' }, choose('Branch', 'group', p.group || 'family', [['family', 'Family'], ['peers', 'Friends and peers']]), field('Birthday', 'birthday', p.birthday, { type: 'date' })),
    h('fieldset', { cls: 'ticks' }, h('legend', {}, 'Friend groups'), circleNames(all).map((c) => tick('c:' + c, c, Boolean(p.circles?.includes(c)))), field('New group', 'newCircle', '', { placeholder: 'Name a new group' })),
    all.length > 1 && h('details', {}, h('summary', {}, `Who they know${mine.size ? `, ${mine.size}` : ''}`), h('div', { cls: 'ticks' }, all.filter((x) => x.id !== p.id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => tick('k:' + x.id, x.name, mine.has(x.id))))),
    field('Things to remember about them', 'note', p.note, { rows: 3 }, 'textarea')],
  (v) => {
    const on = (k) => Object.keys(v).filter((n) => n.startsWith(k)).map((n) => n.slice(2)), knows = on('k:'), circles = [...new Set([...(p.circles || []).filter((c) => v['c:' + c]), ...on('c:'), v.newCircle.trim()])].filter(Boolean), dropped = [...mine].filter((id) => !knows.includes(id));
    if (p.id && dropped.length) S.update('people', { items: [] }, (d) => d.items.forEach((x) => { if (dropped.includes(x.id)) x.knows = (x.knows || []).filter((id) => id !== p.id); }));
    return { name: v.name, rel: v.rel, group: v.group, birthday: v.birthday, note: v.note, circles, knows, care: p.care || [{ id: uid(), title: 'Check in', every: 14, guess: true }], log: p.log || [] };
  });
};
const knownBy = (p) => { const all = people(); return links(all).filter((l) => l.a === p.id || l.b === p.id).map((l) => all.find((x) => x.id === (l.a === p.id ? l.b : l.a))); };
function personView(p) {
  const list = careDue(p.id), log = care(p.id).log.filter((l) => !l.del).sort((a, b) => b.day.localeCompare(a.day)).slice(0, 8), names = Object.fromEntries(care(p.id).items.map((c) => [c.id, c.title]));
  return h('div', { cls: 'cols', style: 'max-width:640px' }, backToFamily(), h('header', { cls: 'row' }, h('div', { cls: 'grow' }, h('h1', {}, p.name), h('p', { cls: 'soft' }, [p.rel, birthday(p)].filter(Boolean).join('. '))), h('button', { cls: 'btn', type: 'button', onclick: () => personSheet(p) }, 'Edit')),
    p.note && h('p', {}, p.note),
    (p.circles?.length > 0 || knownBy(p).length > 0) && h('p', { cls: 'soft' }, [p.circles?.length > 0 && `Part of ${p.circles.join(', ')}`, knownBy(p).length > 0 && `Knows ${knownBy(p).map((x) => x.name).join(', ')}`].filter(Boolean).join('. ') + '.'),
    h('section', { cls: 'stack' }, h('div', { cls: 'row' }, h('h2', { cls: 'grow' }, 'Keeping up'), h('button', { cls: 'btn', type: 'button', onclick: () => careSheet({}, p.id) }, 'Add')), list.length ? h('div', { cls: 'list' }, list.map((c) => careRow(c, p.id))) : h('p', { cls: 'soft' }, 'Add calls, visits or anything you want to keep doing.'), list.some((c) => c.guess) && h('p', { cls: 'soft' }, 'These are starting guesses. Tap one to set how often.')),
    log.length > 0 && h('section', { cls: 'stack' }, h('h2', {}, 'Lately'), h('div', { cls: 'list' }, log.map((l) => h('div', { cls: 'row' }, h('span', { cls: 'grow' }, names[l.item] || 'Something'), h('span', { cls: 'soft' }, dateText(l.day, { month: 'short', day: 'numeric' })))))));
}
/* The web: Me in the middle, a slice for every group, and lines between people who know each other. */
let peopleView = 'web', picked = null, webScroll = null;
function webPart(state) {
  const all = people(), dog = { id: 'dog', name: NAME('dog'), group: 'family' }, list = [...all, dog], w = web(list), at = Object.fromEntries(w.nodes.map((n) => [n.id, n])), hub = Object.fromEntries(w.groups.map((g) => [g.name, g])), color = Object.fromEntries(w.groups.map((g, i) => [g.name, `var(--p${(i % 16) + 1})`]));
  const who = list.find((p) => p.id === picked), near = new Set(who ? [who.id, ...w.links.filter((l) => l.a === who.id || l.b === who.id).flatMap((l) => [l.a, l.b])] : picked ? list.filter((p) => groupsOf(p).includes(picked)).map((p) => p.id) : []), groups = new Set(who ? groupsOf(who) : picked ? [picked] : []);
  const choosing = (id) => () => { picked = picked === id ? null : id; const n = picked && (at[id] || hub[id]); if (n) webScroll = ((n.x + 480) / 960) * box.scrollWidth - box.clientWidth / 2; render(); };
  const tap = (el, label, id) => { el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0'); el.setAttribute('aria-label', label); el.setAttribute('aria-pressed', String(picked === id)); const go = choosing(id); el.addEventListener('click', go); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }); return el; };
  const text = (t, x, y, cls) => { const l = t.length > 10 && t.includes(' ') ? [t.slice(0, t.indexOf(' ', t.length > 14 ? 5 : 0)), t.slice(t.indexOf(' ', t.length > 14 ? 5 : 0) + 1)] : [t]; return svg('text', { x, y, class: cls }, ...l.map((s, i) => { const e = svg('tspan', { x, dy: i ? 16 : 0 }); e.textContent = s; return e; })); };
  const xy = (t, r) => `${(r * Math.sin(t * 2 * Math.PI)).toFixed(1)} ${(-r * Math.cos(t * 2 * Math.PI)).toFixed(1)}`, tint = (el, g) => { el.style.setProperty('--c', color[g]); return el; }, dim = (on) => (picked && !on ? ' dim' : '');
  const wedges = w.groups.map((g) => tint(svg('path', { class: 'wedge' + dim(groups.has(g.name)), d: g.share > .999 ? 'M0 -470A470 470 0 1 1 -1 -470Z' : `M0 0L${xy(g.from, 470)}A470 470 0 ${g.share > .5 ? 1 : 0} 1 ${xy(g.from + g.share, 470)}Z` }), g.name));
  const line = (a, b, cls, g) => { const el = svg('path', { class: cls, d: `M${a.x} ${a.y}L${b.x} ${b.y}` }); return g ? tint(el, g) : el; };
  const spokes = [...w.groups.map((g) => line({ x: 0, y: 0 }, g, 'spoke' + dim(groups.has(g.name)), g.name)), ...w.nodes.map((n) => line(hub[n.group], n, 'spoke' + dim(near.has(n.id) && groups.has(n.group)), n.group)), ...w.also.map((l) => line(hub[l.group], at[l.id], 'spoke also' + dim(near.has(l.id) && groups.has(l.group)), l.group))];
  const strings = w.links.map((l) => { const a = at[l.a], b = at[l.b], k = Math.hypot(a.x - b.x, a.y - b.y) > 330 ? .35 : .8; return svg('path', { class: 'string' + dim(who ? l.a === who.id || l.b === who.id : near.has(l.a) && near.has(l.b)), d: `M${a.x} ${a.y}Q${((a.x + b.x) / 2) * k} ${((a.y + b.y) / 2) * k} ${b.x} ${b.y}` }); });
  const hubs = w.groups.map((g) => tap(tint(svg('g', { class: 'hub' + dim(groups.has(g.name)) }, svg('circle', { cx: g.x, cy: g.y, r: 40 }), text(g.name, g.x, g.y + (g.name.length > 10 && g.name.includes(' ') ? -3 : 5), '')), g.name), `${g.name} group`, g.name));
  const dots = w.nodes.map((n) => tap(tint(svg('g', { class: 'dot2' + dim(near.has(n.id)) }, svg('circle', { cx: n.x, cy: n.y, r: 21 }), text(n.name.slice(0, 1).toUpperCase(), n.x, n.y + 6, 'in'), text(n.name, n.x, n.y + 38, 'name')), n.group), n.name, n.id));
  const me = svg('g', { class: 'me2' }, svg('circle', { r: 34 }), text('Me', 0, 7, 'in'));
  const box = h('div', { cls: 'web', tabindex: '-1' }, svg('svg', { viewBox: '-480 -480 960 960', role: 'group', 'aria-label': 'Everyone and how they connect' }, ...wedges, ...spokes, ...strings, me, ...hubs, ...dots));
  box.addEventListener('scroll', () => { webScroll = box.scrollLeft; }, { passive: true });
  queueMicrotask(() => { box.scrollLeft = webScroll ?? (box.scrollWidth - box.clientWidth) / 2; });
  const inGroup = !who && picked ? list.filter((p) => groupsOf(p).includes(picked)) : [], know = who && who.id !== 'dog' ? knownBy(who) : [];
  return h('section', { cls: 'stack' }, box, picked && (who || inGroup.length > 0) ? h('div', { cls: 'webcard' }, h('div', { cls: 'row' }, h('div', { cls: 'grow' }, h('strong', {}, who ? who.name : picked), h('p', { cls: 'soft' }, who ? [who.rel, groupsOf(who).join(', '), know.length > 0 && `Knows ${know.map((x) => x.name).join(', ')}`, state(who)[0]].filter(Boolean).join('. ') : inGroup.map((p) => p.name).join(', '))), who && h('button', { cls: 'btn main', type: 'button', onclick: () => go(who.id) }, 'Open'), h('button', { cls: 'btn plain', type: 'button', onclick: choosing(picked) }, 'Close'))) : h('p', { cls: 'soft' }, 'Tap a person or a group to see how they connect. Lines between people mean they know each other.'));
}
function familyTab() {
  if (person === 'dog') return dogTab();
  const open = people().find((p) => p.id === person); if (open) return personView(open);
  const word = (l) => { const c = l.find((x) => x.left !== null); return !c ? ['Not logged yet', ''] : c.left < 0 ? [`${c.title}: ${-c.left} days late`, 'late'] : c.left === 0 ? [`${c.title}: today`, 'late'] : [`${c.title}: ${c.left} days`, 'ok']; };
  const node = (name, list, onclick) => { const [text, state] = word(list); return h('button', { cls: `node ${state}`, type: 'button', onclick }, h('span', { cls: 'face', 'aria-hidden': 'true' }, name.slice(0, 1).toUpperCase()), h('strong', {}, name), h('span', { cls: 'soft' }, text)); };
  const branch = (title, extra) => h('section', { cls: 'branch' }, h('h2', {}, title), h('div', { cls: 'kids' }, people().filter((p) => homeOf(p) === title).map((p) => node(p.name, careDue(p.id), () => go(p.id))), extra));
  const due = peopleDue().filter((c) => c.left !== null && c.left <= 3);
  return h('div', { cls: 'cols' }, h('header', { cls: 'row' }, h('h1', { cls: 'grow' }, 'Family'), h('button', { cls: 'btn', type: 'button', onclick: () => personSheet() }, 'Add someone')),
    h('div', { cls: 'row wrap', role: 'group', 'aria-label': 'How to show everyone' }, [['web', 'Web'], ['tree', 'Family tree']].map(([id, label]) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(peopleView === id), onclick: () => { peopleView = id; render(); } }, label))),
    peopleView === 'web' ? webPart((p) => word(p.id === 'dog' ? careDue() : careDue(p.id))) : h('div', { cls: 'tree' }, h('div', { cls: 'node me' }, h('span', { cls: 'face', 'aria-hidden': 'true' }, 'Me')), branch('Family', node(NAME('dog'), careDue(), () => go('dog'))), web(people()).groups.map((g) => g.name).filter((n) => n !== 'Family').map((n) => branch(n))),
    due.length > 0 && h('section', { cls: 'stack' }, h('h2', {}, 'Coming up'), h('div', { cls: 'list' }, due.map((c) => careRow(c, c.pid, c.who)))));
}

/* ---------- Maghbu ---------- */
let who = 'maghbu', chatLog = [], thinking = false;
const MIC_ICON = 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6';
const CHAT_ICON = 'M4 5h16v11H9l-5 4z';
const canTalk = () => settings() && (S.state.preview || S.state.session);
const drafts = { maghbu: '', claude: '' };
let chatMic = null;
const talkTo = (id) => { chatMic?.stop(true); who = id; bubbleKey = ''; render(); };
const chatPick = () => h('div', { cls: 'row wrap' }, [['maghbu', 'Talk to Maghbu'], ['claude', 'Change the app']].map(([id, label]) => h('button', { cls: 'chip', type: 'button', 'aria-pressed': String(who === id), onclick: () => talkTo(id) }, label)));
const chatHelp = () => (who === 'claude' ? 'Notes wait here until you tell Claude Code “check my app notes”. Answers show up under each one.' : 'Say what you did and when, any time of day, and your schedule updates to match. “I’m driving now” starts something and “I’m done” ends it. You can ask Maghbu anything else too.');
const chatList = () => [who === 'claude' ? HAVE(S.get('notes', { items: [] }).items).slice(-20).map((n) => [h('div', { cls: 'msg me' }, n.text), h('div', { cls: 'msg' }, n.reply || (n.status === 'done' ? 'Done.' : 'Waiting for Claude Code.'))]) : chatLog.map((m) => h('div', { cls: `msg ${m[0] === 'me' ? 'me' : ''}` }, m[1], m[2] && h('button', { cls: 'btn plain', type: 'button', onclick: () => { m[2](); m[1] = 'Taken back. Your day is how it was.'; m[2] = null; render(); } }, 'Undo'))),
  thinking && who === 'maghbu' && h('div', { cls: 'msg soft' }, 'Thinking…')];
async function sendChat(text) {
  if (who === 'claude') { S.update('notes', { items: [] }, (d) => d.items.push({ id: uid(), text, day: nowT().day, status: 'new' })); toast('Saved for Claude Code'); return; }
  chatLog.push(['me', text]);
  const answer = (...m) => { chatLog.push(['bot', ...m]); if (!bubble && tab !== 'talk') unread = true; };
  const noted = noteDay(text); if (noted) { answer(noted.reply, noted.undo); render(); return; }
  thinking = true; render();
  try { answer(await S.chat(text)); loadTables(); } catch (e) { answer(`${e.message} Check your tasks before sending it again.`); }
  thinking = false; render();
}
function chatBox() {
  const mine = who, box = h('textarea', { value: drafts[mine], 'aria-label': who === 'claude' ? 'Message for Claude Code' : 'Message for Maghbu', placeholder: who === 'claude' ? 'What should change in the app or the routine?' : 'Took a nap from 12:30 to 5 PM' });
  const line = h('p', { cls: 'soft', role: 'status' }), keep = () => { drafts[mine] = box.value; };
  const mic = chatMic = micButton(box, (t) => { line.textContent = t; }, false);
  let sending = false;
  const send = () => { if (thinking || sending) return; sending = true; afterTalk(mic, box, (text) => { sending = false; if (!text) { line.textContent = 'Nothing to send yet.'; return; } box.value = drafts[mine] = line.textContent = ''; if (!bubble) box.blur(); sendChat(text); }); };
  box.addEventListener('input', keep); box.addEventListener('heard', keep);
  /* With a keyboard, Enter sends and Shift with Enter starts a new line. */
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); } });
  return h('div', { cls: 'say' }, box, line, h('div', { cls: 'row' }, mic?.btn, h('button', { cls: 'btn main grow send', type: 'button', onclick: send, disabled: thinking }, who === 'claude' ? 'Save note' : 'Send')));
}
const talkTab = () => h('div', { cls: 'cols', style: 'max-width:640px' }, h('h1', {}, 'Maghbu'), chatPick(), h('p', { cls: 'soft' }, chatHelp()), h('div', { cls: 'msgs' }, chatList()), chatBox(), voiceChoice());
/* The same chat in a bubble, on every other page. What he is typing stays put while the rest redraws. */
let bubble = false, unread = false, bubbleKey = '';
function popBubble(on, talk) { if (!on) chatMic?.stop(true); bubble = on; if (on) unread = false; bubbleKey = ''; drawBubble(); const el = $('bubble').querySelector(on ? 'textarea' : '.blob'); if (!on || matchMedia('(pointer: fine)').matches) el?.focus(); if (on && talk) chatMic?.go(); }
function drawBubble() {
  const el = $('bubble'), key = [bubble, unread, who].join(); el.hidden = !canTalk() || tab === 'talk'; if (el.hidden) { if (bubble) chatMic?.stop(true); bubble = false; bubbleKey = ''; el.replaceChildren(); return; }
  if (key !== bubbleKey) {
    const icon = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: bubble ? 'M6 6l12 12M18 6L6 18' : CHAT_ICON }));
    el.replaceChildren(...[bubble && h('section', { cls: 'pop', role: 'dialog', 'aria-label': 'Maghbu' }, h('h2', {}, 'Maghbu'), chatPick(), h('div', { cls: 'msgs' }), chatBox()), !bubble && Hear && h('button', { cls: 'blob mic', type: 'button', 'aria-label': 'Talk to Maghbu', onclick: () => { who = 'maghbu'; popBubble(true, true); } }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: MIC_ICON }))), h('button', { cls: 'blob', type: 'button', 'aria-expanded': String(bubble), 'aria-label': bubble ? 'Close Maghbu' : unread ? 'Open Maghbu, new answer' : 'Open Maghbu', onclick: () => popBubble(!bubble) }, icon, unread && h('i', { 'aria-hidden': 'true' }))].filter(Boolean));
    bubbleKey = key;
  }
  if (!bubble) return;
  const list = el.querySelector('.msgs'), items = chatList().flat(3).filter(Boolean), more = items.length !== +list.dataset.n;
  list.replaceChildren(...(items.length ? items : [h('p', { cls: 'soft' }, chatHelp())])); list.dataset.n = items.length;
  if (more) list.scrollTop = list.scrollHeight;
  el.querySelector('.say .send').disabled = thinking;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bubble && !sheet.open) popBubble(false); });

/* ---------- alarms while the app is open ---------- */
const rung = new Set();
function showAlarm(b, day) {
  const el = $('alarm'), quiet = h('p', { cls: 'soft', style: 'color:inherit', role: 'status' });
  A.ring().then((ok) => { quiet.textContent = ok || el.hidden ? '' : 'The browser is keeping Mii silent. Tap anywhere for sound.'; });
  const face = h('div', { cls: 'clock' }, clock(nowT().min).replace(/ .M/, ''));
  el.replaceChildren(face, h('h1', {}, b.title), h('p', {}, b.say || b.note || ''),
    h('button', { cls: 'btn', type: 'button', onclick: () => { bedside(false); if (b.kind === 'lyft' || b.kind === 'trade' || b.kind === 'code') { check(day, b.id, 'start'); toast('Go.'); } else finish(day, b); } }, b.ask ? 'Answer' : b.id === 'wake' ? 'I’m up' : 'On it'),
    h('button', { cls: 'btn plain', type: 'button', onclick: () => check(day, b.id, 'snooze', { until: nowT().min + (b.id === 'wake' ? 5 : 10) }) }, b.id === 'wake' ? '5 more minutes' : 'In 10 minutes'),
    quiet);
  el.hidden = false; el.querySelector('button').focus();
}
let ticked = null;
function tick() {
  if (!settings()) return;
  const n = nowT(), p = plan(n.day);
  /* A window in the background, or a computer that dozed off, can skip minutes. Ring for those too. */
  const gap = ticked?.day === n.day ? Math.min(30, Math.max(1, n.min - ticked.min)) : 1; ticked = { day: n.day, min: n.min };
  for (const x of P.duePings(p, n.min, gap).sort((a, b) => (a.level === 'wake') - (b.level === 'wake'))) {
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
  const heard = h('p', {}, ''), test = h('button', { cls: 'btn', type: 'button', onclick: async () => { const ok = await A.ring(); heard.textContent = ok ? 'If you hear this, the alarm will sound.' : 'The browser blocked the sound. Tap the button again.'; setTimeout(() => { if ($('alarm').hidden) A.hush(); }, 4000); } }, 'Hear the alarm');
  const n = nowT(), wakeToday = plan(n.day).blocks.find((b) => b.alarm === 'wake' && b.start > n.min), wake = wakeToday || plan(P.addDays(n.day, 1)).blocks.find((b) => b.alarm === 'wake');
  const status = h('p', {}, '');
  el.replaceChildren(h('div', { cls: 'clock' }, clock(n.min).replace(/ .M/, '')), h('p', {}, wake ? `Alarm at ${clock(wake.start)}` : 'No wake-up alarm on the next day'), status, heard,
    h('div', { cls: 'row wrap' }, test, wake && h('button', { cls: 'btn', type: 'button', onclick: () => { const on = wakeToday ? n.day : P.addDays(n.day, 1); blockSheet(on, wake, plan(on).facts.type); sheet.addEventListener('close', () => { if (!el.hidden) bedside(true); }, { once: true }); } }, 'Change the time'), h('button', { cls: 'btn', type: 'button', onclick: () => bedside(false) }, 'Close')));
  el.querySelector('.btn:last-child').focus();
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
  family: ['Family', familyTab, 'M12 3a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM12 8v4M5 16v-4h14v4M5 16a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400zM19 16a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400z'],
  talk: ['Maghbu', talkTab, CHAT_ICON],
  alarm: ['Alarm', null, 'M12 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 9.500v4l2.500 1.500M3.500 6.500l3-3M20.500 6.500l-3-3'],
};
let tab = 'today';
function drawNav() {
  $('nav').replaceChildren(...Object.entries(TABS).map(([id, [label, , d]]) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', d); svg.append(path);
    return h('button', { type: 'button', 'aria-current': tab === id ? 'page' : null, onclick: () => { chatMic?.stop(true); if (id === 'alarm') { bedside(true); return; } tab = id; dayShown = null; person = null; scrollTo(0, 0); render(); } }, svg, label);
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
  const can = !S.state.preview && S.state.session && S.pushState() === 'default', blocked = !S.state.preview && S.state.session && S.pushState() === 'denied';
  return h('div', { cls: 'row wrap' }, h('span', { cls: 'soft grow' }, S.state.preview ? 'Preview on this computer. Nothing here is saved online.' : !S.state.preview && S.needsHomeScreen() ? 'For alarms on iPhone: tap Share, then Add to Home Screen, and open Mii from there.' : S.state.error ? `Not syncing: ${S.state.error}` : !S.state.online ? 'Offline. Changes save here and sync later.' : blocked ? 'Reminders are blocked on this device. On iPhone, open Settings, Notifications, Mii, and turn on Allow Notifications.' : ''),
    can && h('button', { cls: 'btn main', type: 'button', onclick: async (e) => { e.target.disabled = true; try { await S.enablePush(); toast('Alarms are on for this device'); S.testPush().catch(() => {}); } catch (err) { toast(err.message); } render(); } }, 'Turn on alarms'),
    installer && h('button', { cls: 'btn', type: 'button', onclick: async () => { const x = installer; installer = null; await x.prompt(); render(); } }, 'Install Mii, so the alarm needs no tap'),
    h('button', { cls: 'btn plain', type: 'button', onclick: () => setupSheet(false) }, 'Settings'));
}
function render() {
  drawBubble();
  const main = $('main'), a = document.activeElement;
  if (sheet.open || (tab === 'talk' && V.listening()) || (main.contains(a) && /^(TEXTAREA|INPUT)$/.test(a.tagName) && a.value && a.type !== 'time' && settings())) return;
  if (!S.state.preview && !S.state.session) { $('nav').hidden = true; main.replaceChildren(gate()); return; }
  if (!settings()) { $('nav').hidden = true; main.replaceChildren(h('div', { cls: 'gate' }, h('h1', {}, 'Getting your routine'), h('p', { cls: 'soft' }, S.state.error || 'Your schedule has not arrived yet. This needs the internet the first time.'), h('button', { cls: 'btn main', type: 'button', onclick: () => S.sync() }, 'Try again'))); return; }
  $('nav').hidden = false; drawNav();
  main.replaceChildren(...[!A.ready() && h('button', { cls: 'mute', type: 'button' }, h('strong', {}, 'Alarm sound is off'), h('span', {}, 'Tap here once so your alarm can ring.')), banner()].filter(Boolean), TABS[tab][1]());
}
let ticking = false;
function boot() {
  render();
  if (!settings()) return;
  if (settings().needsSetup) setupSheet(true);
  A.check(); loadTables(); loadBank(); tick(); S.renewPush(); setTimeout(loadInbox, 15000);
  if (!ticking) { ticking = true; setInterval(tick, 5000); setInterval(render, 30000); setInterval(loadInbox, 300000); document.addEventListener('visibilitychange', () => setTimeout(loadInbox, 15000)); }
}
function openBlock(id) { if (!id || !settings()) return; const d = nowT().day, b = plan(d).blocks.find((x) => x.id === id); if (b && !['done', 'skip', 'start'].includes(b.st?.s)) showAlarm(b, d); }

for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, () => A.arm(), { passive: true, capture: true });
/* A moment later, so the page never shifts under the tap that switched the sound on. */
A.onReady(() => setTimeout(render, 700));
let installer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; render(); });
addEventListener('appinstalled', () => { installer = null; toast('Mii is installed. Open it from its own icon.'); render(); });
S.onChange(() => { if (settings() && !ticking) boot(); else render(); });
if ('serviceWorker' in navigator) {
  if (!S.canPreview || new URLSearchParams(location.search).has('sw')) navigator.serviceWorker.register('sw.js').then((r) => { const look = () => r.update().catch(() => {}); setInterval(look, 300000); document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); }); });
  /* A new version switches itself on, but never in the middle of something. */
  let had = Boolean(navigator.serviceWorker.controller), touched = Date.now(), waiting = null;
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = Date.now(); }, { passive: true });
  const busy = () => { const a = document.activeElement; return sheet.open || thinking || V.listening() || drafts.maghbu || drafts.claude || nightSoon() || !$('alarm').hidden || !$('bedside').hidden || (/^(TEXTAREA|INPUT)$/.test(a?.tagName) && a.value) || (!document.hidden && Date.now() - touched < 15000); };
  /* Restarting can mute the alarm, so never in the hours before it. */
  const nightSoon = () => { const n = nowT(), w = settings() && plan(n.min > 720 ? P.addDays(n.day, 1) : n.day).blocks.find((b) => b.alarm === 'wake'); if (!w) return false; const left = w.start - n.min + (n.min > 720 ? 1440 : 0); return left > -30 && left < 540; };
  const swap = () => { if (busy()) return; clearInterval(waiting); sessionStorage.setItem('mii-updated', JSON.stringify({ tab, moneyView })); location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) { had = true; return; } waiting ||= setInterval(swap, 3000); });
  navigator.serviceWorker.addEventListener('message', (e) => openBlock(e.data?.open));
}
if (S.canPreview && localStorage.getItem('mgp:settings')) await S.startPreview(); else await S.start();
const from = JSON.parse(sessionStorage.getItem('mii-updated') || 'null');
if (from) { sessionStorage.removeItem('mii-updated'); if (TABS[from.tab]?.[1]) tab = from.tab; if (from.moneyView) moneyView = from.moneyView; }
boot();
if (from) toast('Mii just updated itself');
openBlock(new URLSearchParams(location.search).get('block'));
