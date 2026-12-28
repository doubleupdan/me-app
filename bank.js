/* Sorting bank transactions. Pure functions. Amounts below zero are money going out. */
export const merchant = (d) => d.toUpperCase().replace(/[^A-Z ]+/g, ' ').split(' ').filter((w) => w.length > 1).slice(0, 3).join(' ');

/* The same amount leaving one account and landing in another within four days is a move, not spending or income. */
function moves(tx) {
  const out = new Set(), ins = tx.filter((t) => t.amount > 0);
  for (const t of tx.filter((x) => x.amount < 0)) {
    const pair = ins.find((x) => !out.has(x.id) && x.account_id !== t.account_id && Math.abs(x.amount + t.amount) < 0.005 && Math.abs(Date.parse(x.day) - Date.parse(t.day)) <= 4 * 864e5);
    if (pair) { out.add(pair.id); out.add(t.id); }
  }
  return out;
}
/* His own choice wins, then the rule for that shop, then a move between accounts. */
export function sortTx(tx, tags = {}) {
  const one = new Map((tags.tx || []).map((x) => [x.id, x.cat])), rule = new Map((tags.rules || []).map((x) => [x.id, x.cat])), move = moves(tx);
  return tx.map((t) => ({ ...t, cat: one.get(t.id) || rule.get(merchant(t.description) + (t.amount > 0 ? '+' : '-')) || (move.has(t.id) ? 'skip' : t.amount > 0 ? 'income' : '') }));
}
export function monthSums(sorted, month) {
  const s = { made: 0, spent: 0, by: {}, bills: {} };
  for (const t of sorted) {
    if (t.cat === 'skip' || t.day.slice(0, 7) !== month) continue;
    if (t.cat === 'income') s.made += t.amount;
    else if (t.cat.startsWith('bill:')) s.bills[t.cat.slice(5)] = (s.bills[t.cat.slice(5)] || 0) - t.amount;
    else { s.spent -= t.amount; s.by[t.cat] = (s.by[t.cat] || 0) - t.amount; }
  }
  return s;
}
