/* Messages from other agents. They only inform: a "yes" can check off Trade once, and nothing here ever unchecks a thing. */
export function tradeDays(rows, { today, blocksOn, docOn }) {
  const out = [];
  for (const r of rows) {
    if (r.kind !== 'traded_today' || r.from_agent !== 'mike' || r.traded !== 'yes' || r.for_date > today) continue;
    const doc = docOn(r.for_date); if (doc.told?.[r.id]) continue;
    const b = blocksOn(r.for_date).find((x) => x.kind === 'trade' && !x.ask);
    if (b) out.push({ id: r.id, day: r.for_date, block: b.id, mark: !doc.status?.[b.id] });
  }
  return out;
}
