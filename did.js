/* What he really did. Turns "I took a nap from 12:30 to 5 pm" into entries for the day's record,
   and works out what each one does to the plan. Pure functions, no browser needed. */
const N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5, a: 1, an: 1 };
const NUMS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
export const TIME = `(noon|midnight|(?:\\d{1,2}(?::[0-5]\\d)?|${NUMS})(?: ?(?:am|pm|o'clock))?)(?![\\d:%])`;
export const clean = (t) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/\b([ap])\s?\.?\s?m\b\.?/g, '$1m').replace(/(\d{1,2})[.](\d{2})(?= ?[ap]m)/g, '$1:$2')
  .replace(/\b(i want to say|i wanna say|i think|i guess|i'd say|you know what i mean|you know|literally|basically|probably|maybe|around|about(?= (?:\d|noon|midnight|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve))|roughly|approximately|like|um|uh)\b/g, ' ').replace(/,/g, ' , ').replace(/\s+/g, ' ').replace(/(?:, )+(?=\d|noon|midnight|to |until |till )/g, '').trim();

/* Every way a spoken time can be read, in minutes. */
export function reads(t) {
  if (t === 'noon') return [720]; if (t === 'midnight') return [0];
  const m = t.match(/^(\d{1,2}|[a-z]+)(?::(\d\d))? ?(am|pm)?/), hr = N[m[1]] ?? Number(m[1]), min = Number(m[2] || 0);
  if (!(hr >= 0 && hr < 24)) return [];
  if (hr > 12 || hr === 0) return [hr * 60 + min];
  const am = (hr % 12) * 60 + min; return m[3] === 'am' ? [am] : m[3] === 'pm' ? [am + 720] : [am, am + 720];
}
/* The likeliest pair: ends by now when it is about today, starts in waking hours, and is not longer than it has to be. */
function pair(a, b, now) {
  const all = [];
  for (const s of reads(a)) for (const x of reads(b)) { const e = x <= s ? x + 1440 : x, len = e - s; all.push({ s, e, cost: len + (now != null && e > now ? 5000 : 0) + (len > 960 ? 2000 : 0) + (s < 300 ? 100 : 0) + (now == null && s < 420 ? 100 : 0) - (now != null && e <= now ? s / 100 : 0) }); }
  return all.sort((x, y) => x.cost - y.cost)[0];
}
const esc = (t) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function kinds(names = {}) {
  const who = (k) => (names[k] ? `|${esc(names[k])}` : '');
  return [['Nap', 'sleep', 'nap|napped|napping'], ['Sleep', 'sleep', 'sleep|slept|sleeping|asleep|passed out'], ['Lyft', 'lyft', 'lyft|lift|lyfts|drove|driving|drive'],
    ['Dog', 'dog', `(?:the )?dog(?: park)?${who('dog')}`], ['Love', 'love', `my (?:girlfriend|wife|fiancee)${names.love ? `|${esc(names.love)}` : ''}`], ['Bro', 'bro', `my brother${who('bro')}`],
    ['Trade', 'trade', 'trade|traded|trading'], ['Code', 'code', 'code|coded|coding|programming'], ['Workout', 'self', 'gym|workout|worked out|working out'], ['Ate', 'self', 'ate|eating|lunch|dinner|breakfast']].map(([title, kind, re]) => ({ title, kind, re: new RegExp(`\\b(?:${re})\\b`) }));
}
export const tidyTitle = (t) => {
  const x = t.replace(/^(?:[\s,.;-]|\b(?:and|then|so|oh|okay|ok|yeah|well|hey|maghbu|today|yesterday|this morning|last night|this afternoon|after that|also|i|i'm|was|were|am|had|did|just|went|took|been|spent|time|a|an|the|fat|big|long|quick|from|at|for|it|that)\b)+/g, '').replace(/(?:[\s,.;-]|\b(?:from|at|for|today|yesterday|this morning|last night|this afternoon|and|then|i|was|it|the)\b)+$/g, '').trim();
  return t && x ? (x[0].toUpperCase() + x.slice(1)).slice(0, 60) : '';
};
export function activity(t, list, names) {
  const hit = list.find((k) => k.re.test(t)); if (!hit) return { title: tidyTitle(t), kind: 'self', known: false };
  let title = hit.title;
  if (['dog', 'love', 'bro'].includes(hit.kind)) { title = tidyTitle(t); const n = names[hit.kind]; if (n) title = title.replace(new RegExp(esc(n), 'i'), n); }
  return { title: title || hit.title, kind: hit.kind, known: true };
}

/* Returns { add: [{ back, title, kind, s, e }], stop }. `back` is how many days ago; e is null while it is still going on. */
export function readDay(text, { min, names = {} }) {
  const t = clean(text), none = { add: [], stop: false }, list = kinds(names);
  if (/\?|\b(?:tomorrow|will|i'll|gonna|going to|should|remind|schedule me|next week|want to|wanna|plan to|planning|didn't|did not|never|instead of)\b/.test(t)) return none;
  const RANGE = new RegExp(`(?:\\b(?:from|between) )?\\b${TIME} ?(?:to|until|till|til|and|-|–) ?${TIME}|\\b(?:at|from) ${TIME} for (\\d+(?:\\.\\d+)?|half an|${NUMS}|an?) (and a half )?(hours?|hrs?|minutes?|mins?)( and a half)?`, 'g');
  const found = [...t.matchAll(RANGE)].filter((m) => (m[1] ? !/ and /.test(m[0]) || /^between/.test(m[0]) : true)), add = [];
  let backNow = 0;
  found.forEach((m, i) => {
    const from = i ? found[i - 1].index + found[i - 1][0].length : 0, before = t.slice(from, m.index), after = t.slice(m.index + m[0].length, found[i + 1]?.index ?? t.length);
    if (/[$₱]\s*$/.test(before)) return;
    if (/\byesterday\b/.test(before + (i ? '' : after))) backNow = 1; else if (/\btoday\b/.test(before)) backNow = 0;
    const clause = before.split(/[.;]/).pop(), lead = activity(clause, list, names), rest = activity(after.split(/[.;,]| and then | then /)[0], list, names), a = lead.known || (lead.title && !rest.known) ? lead : rest;
    const now = backNow ? null : min; let p;
    if (m[1]) p = pair(m[1], m[2], now);
    else { const len = Math.round((/^half/.test(m[4]) ? 0.5 : N[m[4]] ?? Number(m[4])) * (/^h/.test(m[6]) ? 60 : 1) + (m[5] || m[7] ? (/^h/.test(m[6]) ? 30 : 0) : 0)), s = reads(m[3]).filter((x) => now == null || x <= now).pop() ?? reads(m[3])[0]; p = s != null && len > 0 && { s, e: s + len }; }
    /* Bare numbers like "from 5 to 9" only count as times beside something he does. */
    if (!p || !a.title || (!a.known && !/am|pm|:|noon|midnight|hour|hr|min/.test(m[0]))) return;
    if (!backNow && p.s > min) return;
    add.push({ back: backNow, title: a.title, kind: a.kind, s: p.s, e: !backNow && p.e > min + 5 ? null : p.e, ...(!backNow && p.e > min + 5 && { until: p.e }) });
  });
  if (add.length) return { add, stop: false };
  const stop = /^(?:ok(?:ay)? |so |hey |maghbu |, )*(?:i'm |i am |i |just )*(?:done|finished|woke up|just woke up|awake|stopped)\b/.test(t);
  const start = t.match(/\b(?:i'm|i am|just started|starting|about to)(?: (?:just|now|currently|about to|starting|taking|heading out to|out|start|take|go|a|an|my|to|on|with|walking|calling|talking|the|some))* (.+)$/);
  if (start && !stop && !/\b(?:not|no longer|without|later|tonight)\b/.test(t)) { const near = start[1].split(' ').slice(0, 2).join(' '), a = activity(near, list, names); if (a.known) { const whole = activity(start[0].replace(/^(?:i'm|i am|just started|starting|about to)(?: (?:just|now|currently|about to|starting|heading out to))*/, '').replace(/\b(?:right )?now\b.*$/, ''), list, names); return { add: [{ back: 0, title: whole.known ? whole.title : a.title, kind: a.kind, s: min, e: null }], stop: false }; } }
  return { add: [], stop };
}

/* Change the day's document. Planned parts of the same kind are replaced by what really happened;
   others he was not there for are skipped. Each mark remembers what was there, so Undo puts it back. */
const live = (d) => (d.did || []).filter((x) => !x.del);
export function settle(doc, entry, blocks) {
  if (entry.e == null) return;
  for (const b of blocks) {
    const over = Math.min(b.end, entry.e) - Math.max(b.start, entry.s), len = b.end - b.start;
    if (over <= 0 || b.ask || b.id === 'checkin' || doc.status?.[b.id]?.by) continue;
    const same = b.kind === entry.kind && b.kind !== 'self' && over >= Math.min(len, entry.e - entry.s) / 2, st = b.st?.s;
    if (!same && (st === 'done' || st === 'skip' || over < len * 0.75)) continue;
    doc.status = { ...doc.status, [b.id]: { s: same ? 'done' : 'skip', at: null, by: entry.id, was: doc.status?.[b.id] || null } };
  }
}
export function unsettle(doc, id) { for (const [k, v] of Object.entries(doc.status || {})) if (v?.by === id) doc.status[k] = v.was || null; }
export function record(doc, entry, blocks) {
  for (const x of live(doc)) if (x.e == null && x.s <= entry.s) { x.e = Math.max(x.s + 1, entry.s); delete x.until; settle(doc, x, blocks); }
  (doc.did ||= []).push(entry); settle(doc, entry, blocks);
}
export function stopOpen(doc, min, blocks) { const x = live(doc).filter((y) => y.e == null).pop(); if (!x) return null; x.e = Math.max(x.s + 1, min); delete x.until; settle(doc, x, blocks); return x; }
export const didOn = live;
