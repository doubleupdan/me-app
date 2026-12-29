/* Keeps the task list short by itself. Pure functions, so the tests run this same file. */
import { addDays } from './plan.js';

const SKIP = new Set('a an the for to of in on by from with and or your you via'.split(' '));
const words = (s) => new Set(s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\$?\d[\d.,]*/g, ' ').replace(/[’']/g, '').split(/[^a-z]+/).filter((w) => w.length > 1 && !SKIP.has(w)));
const shared = (a, b) => [...a].filter((w) => b.has(w)).length;
const tail = (s) => words(s.split('—').slice(1).join(' '));

/* The same reminder worded a little differently. A different company after the dash makes it a different task. */
export function same(a, b) {
  const x = words(a), y = words(b), n = shared(x, y), p = tail(a), q = tail(b);
  if (!n || (p.size && q.size && !shared(p, q))) return false;
  return n / (x.size + y.size - n) >= 0.7;
}
/* What to take off the list: an older copy of a newer task, or one two weeks past its date.
   Anything he wrote a note on, or put back, stays. */
export function tidy(tasks, day, keep = new Set()) {
  const order = [...tasks].sort((a, b) => (keep.has(b.id) - keep.has(a.id)) || b.due_date.localeCompare(a.due_date)), left = [], clear = [];
  for (const t of order) {
    if (keep.has(t.id)) left.push(t);
    else if (left.some((x) => same(x.title, t.title))) clear.push({ id: t.id, title: t.title, why: 'It was on the list twice' });
    else if (t.due_date < addDays(day, -14)) clear.push({ id: t.id, title: t.title, why: 'More than two weeks old' });
    else left.push(t);
  }
  return { left: left.sort((a, b) => b.due_date.localeCompare(a.due_date)), clear };
}
/* Projects in date order: years, then months. `by` is 2027, 2027-03 or 2027-03-28, or empty.
   Anything unfinished whose time has passed moves up into this month. */
export function byDate(items, day) {
  const now = day.slice(0, 7), years = new Map(), none = [], done = [];
  for (const x of items) {
    const by = x.by || '';
    if (x.status === 'done') { done.push(x); continue; }
    if (!by) { none.push(x); continue; }
    const late = by < day.slice(0, by.length), key = late ? now : by.slice(0, 7), y = key.slice(0, 4);
    if (!years.has(y)) years.set(y, new Map());
    const months = years.get(y); if (!months.has(key)) months.set(key, []);
    months.get(key).push({ ...x, late });
  }
  /* A whole year sorts after its months; a whole month after its days. */
  const order = (a, b) => (a + '~' < b + '~' ? -1 : a === b ? 0 : 1);
  return { none, done, years: [...years].sort(([a], [b]) => order(a, b)).map(([year, m]) => ({ year, months: [...m].sort(([a], [b]) => order(a, b)).map(([key, l]) => ({ key, items: l.sort((a, b) => (b.late - a.late) || order(a.by, b.by)) })) })) };
}
/* Monthly payments that can be made early. Months are 2027-01 and so on.
   A bill keeps the month it was paid in, so money paid ahead leaves the month it was really paid. */
export const addMonth = (m, n = 1) => { const t = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
export function payState(marks = {}, m, start = '') {
  let next = start > m ? start : m;
  while (marks[next]) next = addMonth(next);
  return { next, last: Object.keys(marks).filter((k) => marks[k] && k >= m).sort().pop() || null };
}
/* What a month's bill really cost, when he entered it; otherwise the usual amount. */
export const billCost = (x, k) => x.cost?.[k] ?? x.amount ?? 0;
/* Money a bill takes out of month m: its own month unless that was paid early, plus any later month paid in m. */
export function billTaken(x, m) {
  const paid = x.paid || {}, own = typeof paid[m] === 'string' && paid[m] !== m ? 0 : billCost(x, m);
  return Object.keys(paid).filter((k) => k !== m && paid[k] === m).reduce((n, k) => n + billCost(x, k), own);
}
/* Dates can be a day, a month (2027-01) or a year (2027). */
export const stillAhead = (date, day) => date >= day.slice(0, date.length);
export function dateIn(date, day) {
  const now = +day.slice(0, 4) * 12 + +day.slice(5, 7);
  if (date.length === 4) return date === day.slice(0, 4) ? 'this year' : date === String(+day.slice(0, 4) + 1) ? 'next year' : `${date - day.slice(0, 4)} years`;
  const n = +date.slice(0, 4) * 12 + +date.slice(5, 7) - now; return n <= 0 ? 'this month' : n === 1 ? 'next month' : `${n} months`;
}
export function loanTaken(x, m) {
  const left = Math.max(0, (x.amount || 0) - (x.paid || 0)), done = Object.keys(x.months || {}).filter((k) => (x.early?.[k] || k) === m).reduce((n, k) => n + (x.months[k] || 0), 0) + (x.log || []).filter((p) => p.day.slice(0, 7) === m).reduce((n, p) => n + p.amount, 0);
  const open = x.monthly && !x.months?.[m] && !(x.start > m) ? Math.min(x.monthly, left) : 0;
  return { done, open };
}

/* Slices for a pie: start and share of each, as parts of 1. Every item keeps its own slice. */
export function slices(list) {
  const all = list.filter((x) => x.value > 0), total = all.reduce((n, x) => n + x.value, 0);
  let at = 0; return all.map((x) => { const y = { ...x, from: at, share: x.value / total }; at += y.share; return y; });
}
/* Which budget something is in. Until he picks one, pesos are the Philippines and dollars are America. */
export const bookOf = (x) => x.book || (x.cur === 'PHP' ? 'ph' : 'us');
/* What a weekly line is made of. Adding the first part keeps the old total, with the rest under "Everything else". */
export function splitWeek(week, parts, added) {
  const live = parts.filter((p) => !p.del), all = added ? [...parts, added] : [...parts], rest = added && !live.length ? Math.max(0, week - added.week) : 0;
  if (rest) all.push({ id: added.id + '-rest', title: 'Everything else', week: rest });
  const on = all.filter((p) => !p.del); return { parts: all, week: on.length ? on.reduce((n, p) => n + (p.week || 0), 0) : week };
}
