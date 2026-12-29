/* When things really happened. "I finally woke up at 6:30" and "7:20 is when I started driving" move the
   part of the day that is already in the plan, so nothing is added twice. Pure functions, no browser needed. */
import { clean, kinds, reads, TIME } from './did.js';

/* Words his phone or browser mixes up. "Lifting" is Lyft, unless it is weights. */
const GYM = '(?! (?:weights|it|the|up|him|her|heavy|at the gym))';
export const fixWords = (raw) => raw.replace(/[’‘]/g, "'").replace(/\bnot coat\b/gi, ' ').replace(/\bcoat(?:ed)? it\b|\bcoated\b/gi, 'coded').replace(/\bcoating\b/gi, 'coding')
  .replace(new RegExp(`\\blifting\\b${GYM}`, 'gi'), 'driving Lyft').replace(new RegExp(`\\blifted\\b${GYM}`, 'gi'), 'drove Lyft').replace(new RegExp(`\\b(to|didn't|not|will|i|can|gonna|go|don't|start) lift\\b${GYM}`, 'gi'), '$1 drive Lyft')
  /* "7:15 7:20" is him correcting himself: the second one counts. */
  .replace(/\b\d{1,2}:\d\d(?: ?[ap]m)?,? (?:or )?(?=\d{1,2}:\d\d\b)/gi, '');

const NO = /\b(?:no (?:more )?(?:trad|driv|cod)ing|didn't|did not|never|haven't|not|won't|tomorrow|yesterday|should|wish|want|wanted|remind|need|have to)\b/;
const UP = /\b(?:woke(?: (?:myself|back))? up|woke|got (?:myself |my ass )?(?:up|out of bed)|been up since|(?:was|been) awake)\b/;
const BEGAN = /\b(?:started|start|starting|began|begin|beginning|got on the road|hit the road|been \w+ since|went (?:out )?(?:to )?(?:drive|driving))\b/;
const NOW = /\b(?:about to|just started|starting|heading out|headed out|on my way out|(?:i'm|i am) (?:now |just )?(?:driving|coding|trading)(?: lyft)? (?:right )?now)\b/;
const SPAN = new RegExp(`${TIME} ?(?:to|until|till|til|-|–) ?${TIME}|\\bfor (?:\\d+|an?|one|two|three|half an?) (?:hour|hr|min)`);
const said = (t) => { const m = [...t.matchAll(new RegExp(`(\\b(?:at|by|since) )?\\b${TIME}`, 'g'))].filter((x) => x[1] || /:|am|pm|noon|clock/.test(x[2])).pop() || (BEGAN.test(t) && t.match(new RegExp(` ()(${TIME})$`))); return m && m[2]; };
/* What he said after the time, when it is about something else: "up at 6:30 | took a shower". */
export const restOf = (t) => { const at = said(t), x = at ? t.slice(t.lastIndexOf(at) + at.length).replace(/^[ ,]*(?:and |then )*/, '').trim() : ''; return x.split(' ').length > 2 && !BEGAN.test(x) ? x : ''; };
export const GOAL = /\b(?:hit|reach|make) (?:our|my|the) (?:daily |lyft )?goal\b/;

/* The part of the plan he means: the one around that time, or the closest one that is still open. */
export function partAt(blocks, kind, s, far = 240) {
  const off = (b) => (s < b.start ? b.start - s : s >= b.end ? s - b.end : 0);
  return blocks.filter((b) => b.kind === kind && !b.ask && b.st?.s !== 'skip').map((b) => ({ b, n: off(b) })).filter((x) => x.n <= (kind === 'dog' ? 90 : far)).sort((x, y) => (x.b.st?.s === 'done') - (y.b.st?.s === 'done') || x.n - y.n)[0]?.b || null;
}
/* A later start keeps the planned end while there is still some of it left. */
export const endFor = (b, s) => (s >= b.start && s < b.end - 15 ? b.end : s + b.end - b.start);

/* One thing he said. Gives back { type: 'time', how: up | start | shift, block, s }, or null. */
export function timeItem(full, { min, names = {}, blocks = [], list = kinds(names) }) {
  const t = full.split(/ (?:which|but) /)[0].replace(/ ,$/, '');
  if (NO.test(t) || SPAN.test(t)) return null;
  const at = said(t), make = (how, b, s) => ({ type: 'time', how, block: b.id, kind: b.kind, title: b.title, s, was: b.start });
  if (at && UP.test(t)) { const b = blocks.find((x) => x.alarm === 'wake' || x.id === 'wake'), s = reads(at)[0]; return b && s <= min ? make('up', b, s) : null; }
  const kind = list.find((k) => k.re.test(t))?.kind; if (!['lyft', 'trade', 'code', 'dog', 'love'].includes(kind)) return null;
  if (at && BEGAN.test(t)) {
    const best = reads(at).map((s) => ({ s, b: partAt(blocks, kind, s) })).filter((x) => x.b).sort((x, y) => Math.abs(x.s - min) - Math.abs(y.s - min))[0];
    return best ? make(best.s <= min ? 'start' : 'shift', best.b, best.s) : null;
  }
  if (!at && NOW.test(t) && !/\b(?:again|later|tonight)\b/.test(t)) {
    const going = kind !== 'dog' && blocks.find((x) => x.kind === kind && x.st?.s === 'start' && x.end > min); if (going) return { type: 'keep', kind, title: going.title, s: beganAt(going) ?? going.start, note: 'Already started' };
    const open = blocks.filter((x) => x.kind === kind && !x.ask && !['done', 'start', 'skip'].includes(x.st?.s)), b = open.filter((x) => x.start <= min && x.end > min - 180).pop() || partAt(open, kind, min);
    return b && b.start <= min + 60 ? make(kind === 'dog' ? 'shift' : 'start', b, kind === 'dog' ? Math.ceil((min + 1) / 5) * 5 : min) : null;
  }
  return null;
}
/* The last thing said about each part is the one that counts. */
export const keepLast = (items) => items.filter((x, i) => x.type !== 'time' || !items.slice(i + 1).some((y) => y.type === 'time' && y.block === x.block));

/* What saving one of these changes in the day's own record. */
export function setTime(doc, blocks, x, now) {
  const b = blocks.find((y) => y.id === x.block), old = doc.status?.[x.block]; if (!b) return;
  if (x.how !== 'up' && x.s > now) { const row = doc.blocks.find((y) => y.id === x.block); const hm = (n) => `${String(Math.floor((n % 1440) / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; const e = x.e ?? endFor(b, x.s); row.t = hm(x.s); row.e = hm(e); if (old?.s === 'snooze' || old?.s === 'start') doc.status[x.block] = null; return; }
  doc.status = { ...doc.status, [x.block]: old?.s === 'done' ? { ...old, from: x.s, ...(x.note && { note: x.note }) } : x.how === 'up' ? { s: 'done', at: x.s, from: x.s, ...(x.note && { note: x.note }) } : { s: 'start', at: x.s, from: x.s } };
}
/* When a part of the plan really began, or null when nobody said. */
export const beganAt = (b) => b.st?.from ?? (b.st?.s === 'start' || (b.st?.s === 'done' && b.id === 'wake') ? b.st.at ?? null : null);
