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
