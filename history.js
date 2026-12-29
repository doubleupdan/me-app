/* What was really spent, from bills marked paid, loan payments and logged money. Pure functions. */
import { addDays, weekOf } from './plan.js';
import { addMonth, billCost, bookOf } from './tasks.js';

/* One line per payment, in dollars. `day` is empty for bills marked paid before the day was kept. */
export function spending(b, entries, rate, lyftBiz = '') {
  const usd = (n, cur) => (cur === 'PHP' ? n / rate : n), out = [];
  const add = (x, name, value, month, day = '') => value > 0 && out.push({ key: x.id, name, value, month: day ? day.slice(0, 7) : month, day, book: bookOf(x), biz: x.biz || '' });
  for (const x of b.bills) for (const [k, v] of Object.entries(x.paid || {})) if (v) add(x, x.title, usd(billCost(x, k), x.cur), typeof v === 'string' ? v : k, x.on?.[k]);
  for (const x of b.owed) {
    for (const [k, n] of Object.entries(x.months || {})) if (n) add(x, x.title, usd(n, x.cur), x.early?.[k] || k, x.on?.[k]);
    for (const p of x.log || []) add(x, x.title, usd(p.amount, x.cur), '', p.day);
  }
  for (const e of entries) {
    if (e.del) continue;
    if (e.kind === 'gas') add({ id: 'gas', book: lyftBiz ? 'biz' : 'us', biz: lyftBiz }, 'Gas', e.amount, '', e.day);
    if (e.kind === 'spent') { const l = b.limits.find((x) => x.id === e.cat); add(l || { id: e.extra || 'other', book: e.book || 'us', biz: e.biz }, l ? l.title : e.extra ? e.note : 'Something else', e.amount, '', e.day); }
  }
  return out;
}
export const periodOf = (x, by) => (by === 'year' ? x.month.slice(0, 4) : by === 'month' ? x.month : x.day ? weekOf(x.day) : '');
/* The last few weeks, months or years, oldest first. `back` moves the whole window into the past. */
export function periods(day, by, count, back = 0) {
  return Array.from({ length: count }, (_, i) => { const n = -(back + count - 1 - i); return by === 'year' ? String(+day.slice(0, 4) + n) : by === 'month' ? addMonth(day.slice(0, 7), n) : addDays(weekOf(day), n * 7); });
}
export function breakdown(list) {
  const by = new Map();
  for (const x of list) { const y = by.get(x.key); if (y) y.value += x.value; else by.set(x.key, { key: x.key, name: x.name, value: x.value }); }
  return [...by.values()].sort((a, b) => b.value - a.value);
}
