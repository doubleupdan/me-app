/* Places people around "Me": every friend group is a slice, and lines join people who know each other. Pure functions. */
export const homeOf = (p) => (p.group === 'family' || !p.group ? 'Family' : p.circles?.[0] || 'Everyone else');
export const groupsOf = (p) => [...new Set([homeOf(p), ...(p.circles || [])])];
export const circleNames = (people) => [...new Set(people.flatMap((p) => p.circles || []))];
export function links(people) {
  const ids = new Set(people.map((p) => p.id)), out = new Map();
  for (const p of people) for (const id of p.knows || []) if (ids.has(id) && id !== p.id) { const [a, b] = [p.id, id].sort(); out.set(a + '|' + b, { a, b }); }
  return [...out.values()];
}
export function web(people) {
  const rank = (g) => (g === 'Family' ? 0 : g === 'Everyone else' ? 2 : 1), names = [...new Set(people.map(homeOf))].sort((a, b) => rank(a) - rank(b));
  for (const c of circleNames(people)) if (!names.includes(c)) names.splice(names.at(-1) === 'Everyone else' ? -1 : names.length, 0, c);
  const size = (g) => Math.max(2, people.filter((p) => homeOf(p) === g).length) + 1, total = names.reduce((n, g) => n + size(g), 0);
  const at = (turn, r) => ({ x: Math.round(r * Math.sin(turn * 2 * Math.PI)), y: Math.round(-r * Math.cos(turn * 2 * Math.PI)) });
  let from = names.length ? -size(names[0]) / total / 2 : 0, ring = 0; const groups = [], nodes = [];
  for (const g of names) {
    const share = size(g) / total, l = people.filter((p) => homeOf(p) === g);
    groups.push({ name: g, from, share, ...at(from + share / 2, 150) });
    l.forEach((p, i) => nodes.push({ id: p.id, name: p.name, group: g, ...at(from + (share * (i + 1)) / (l.length + 1), ring++ % 2 ? 405 : 285) }));
    from += share;
  }
  const also = people.flatMap((p) => groupsOf(p).slice(1).map((g) => ({ id: p.id, group: g })));
  return { groups, nodes, links: links(people), also };
}
