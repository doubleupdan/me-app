/* What he planned against what he did, over many days. Pure functions. */
import { didOn } from './did.js';

/* days: [{ day, blocks (from planFor), doc, min }]. `min` is how far into the day it is; past days are 1440. */
export function patterns(days, usual) {
  const rows = new Map(), logged = days.filter((d) => Object.values(d.doc.status || {}).some(Boolean) || didOn(d.doc).length);
  for (const { blocks, doc, min } of logged) {
    const did = didOn(doc).map((x) => ({ ...x, e: x.e ?? Math.max(x.s, min) }));
    for (const b of blocks) {
      const s = b.st?.s, over = b.end <= min;
      if (b.ask || b.optional || b.id === 'checkin' || !usual.has(b.id) || !(s === 'done' || s === 'skip' || over)) continue;
      const r = rows.get(b.title) || { title: b.title, kind: b.kind, planned: 0, kept: 0, skipped: 0, quiet: 0, moved: 0, instead: {} }; rows.set(b.title, r); r.planned++;
      if (s === 'done') { r.kept++; continue; }
      if (b.st?.moved) { r.moved++; continue; }
      if (s === 'skip') r.skipped++; else { r.quiet++; continue; }
      const best = did.map((x) => ({ title: x.title, over: Math.min(b.end, x.e) - Math.max(b.start, x.s) })).filter((x) => x.over >= (b.end - b.start) / 4).sort((x, y) => y.over - x.over)[0];
      if (best) r.instead[best.title] = (r.instead[best.title] || 0) + 1;
    }
  }
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const list = [...rows.values()].map((r) => ({ ...r, instead: top(r.instead) })).sort((a, b) => b.skipped / b.planned - a.skipped / a.planned || b.skipped - a.skipped || a.kept / a.planned - b.kept / b.planned);
  const energy = logged.map((d) => d.doc.checkin?.energy).filter(Boolean);
  return { days: logged.length, list, energy: energy.length ? energy.reduce((n, x) => n + x, 0) / energy.length : 0, closed: energy.length };
}
/* Says nothing until something has happened on at least three days. */
export const tips = (list) => list.filter((r) => r.planned >= 3 && r.skipped / r.planned >= 0.5).slice(0, 3).map((r) => `You skipped “${r.title}” ${r.skipped} of ${r.planned} days.${r.instead ? ` You were usually on ${r.instead} instead, so think about giving that its own time.` : ' Try a shorter version, or another time of day.'}`);
export function reasons(changes) {
  const n = {}; for (const c of changes) if (c.why) n[c.why] = (n[c.why] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1]);
}
