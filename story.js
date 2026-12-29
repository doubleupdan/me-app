/* A stretch of the day told in order: "woke up at 6:30, took a shower, fed the cat, got gas, all before 7:50,
   first ride at 8". Things without a time of their own belong between the times around them. Pure functions. */
import { activity, clean, kinds, reads, tidyTitle, TIME } from './did.js';
import { fixWords, partAt, timeItem } from './times.js';

const DID = '(?:took|fed|got(?! up\\b| back to)|went|walked|ate|drove|sat|hung out|cleaned|cooked|showered|washed|did(?!n\'t| not)|worked|coded|traded|came|started|watched|talked|called|let|picked|dropped|made)';
const CUT = new RegExp(`[.;!]| , |\\b(?:and then|then|but|so|because|though)\\b|\\band(?= (?:i |i'm |we |she |he |also |now |just )*${DID}\\b)|\\band(?= (?:i'm|i am|now|i didn't|i did not)\\b)| (?=(?:i |we )(?:just |only |also |finally |literally )*(?:${DID}|woke)\\b)| (?=(?:got out of bed|took a shower|fed the|i don't know|now it's|now it is|no (?:more )?(?:trading|driving|coding)|i'm about to)\\b)`);
const AHEAD = /\b(?:tomorrow|tonight|later|will|i'll|gonna|going to|need|needs|have to|has to|gotta|should|want|wanna|remind|yesterday|last night|next week)\b/;
const NO = /\b(?:didn't|did not|never|couldn't|haven't|not)\b/, IDLE = /^(?:i |we |just |it |was |it's |that |this |okay |and |don't know|longer|than|back|here|there|sat|now|morning|i'm)*$/;
const RANGE = new RegExp(`(?:\\b(?:from|between) )?\\b${TIME} ?(?:to|until|till|til|and|-|–) ?${TIME}`), ONE = new RegExp(`\\b(?:(?:at|by|since) )?${TIME}`, 'g');
const clock = (s) => `${Math.floor(s / 60) % 12 || 12}:${String(s % 60).padStart(2, '0')} ${s % 1440 < 720 ? 'AM' : 'PM'}`;

/* "Jack" is his brother, and "let sleepy out" is the dog when the first letter fits. */
export function callNames(t, names) {
  const bro = names.bro?.toLowerCase(), dog = names.dog?.toLowerCase(); let x = t;
  if (bro?.length > 5) x = x.replace(new RegExp(`\\b${bro.slice(0, 4)}\\b`, 'g'), bro);
  if (dog) x = x.replace(/\b(let|take|took) ([a-z]+) out\b/g, (m, v, w) => (w[0] === dog[0] ? `${v} ${dog} out` : m));
  return x;
}
/* "No trading until I drop off my brother", or until 2: moves that part, and what it would land on. */
export function untilItem(t, { min, names = {}, blocks = [], list = kinds(names) }) {
  const m = callNames(t, names).match(/\b(?:no (?:more )?|not (?:going to )?|won't (?:be )?)(trad|driv|cod)\w*(?: \w+)? (?:until|till|til) (.+)/); if (!m) return null;
  const kind = { trad: 'trade', driv: 'lyft', cod: 'code' }[m[1]], open = blocks.filter((b) => !b.ask && !['done', 'skip'].includes(b.st?.s)), b = partAt(open, kind, min, 720); if (!b) return null;
  const at = m[2].match(new RegExp(`^(?:at |after )?${TIME}`)), who = names.bro && m[2].includes(names.bro.toLowerCase()), drop = who && open.find((x) => x.kind === 'bro' && x.end > min);
  const s = at ? reads(at[1]).find((x) => x > min) : drop?.end; if (s == null) return null;
  const long = b.end - b.start, out = [{ type: 'time', how: 'shift', block: b.id, kind, title: b.title, s, e: s + long, was: b.start }];
  const hit = open.find((x) => x.id !== b.id && ['lyft', 'trade', 'code'].includes(x.kind) && x.start >= min && x.start < s + long && x.end > s + long + 30);
  if (hit && hit.start >= s) out.push({ type: 'time', how: 'shift', block: hit.id, kind: hit.kind, title: hit.title, s: s + long, e: hit.end, was: hit.start });
  return out;
}

/* Gives back { items, rest }: what the story says happened, and the words for the other readers. Null when it is not a story. */
export function readStory(text, { min, names = {}, blocks = [], did = [] }) {
  if (/\?/.test(text)) return null;
  const list = kinds(names), items = [], rest = [], used = new Set(), doneBlocks = new Set();
  const t0 = callNames(clean(fixWords(text).replace(/\b(?:cuz|'cause|coz)\b/gi, 'because')), names);
  let cursor = 0, now = min, wake = null, wakeNote = [], small = [], last = null;
  const pick = (t) => { const all = reads(t).filter((x) => x <= min + 5); return all.find((x) => x >= cursor) ?? all.pop() ?? null; };
  const nice = (t) => { let x = tidyTitle(t.replace(/\bwent to (?:go )?get\b/, 'got').replace(/\b(?:all )?(?:before|by|around)\s*$/, '').replace(/ when$/, '')); for (const n of Object.values(names).filter(Boolean)) x = x.replace(new RegExp(`\\b${n}\\b`, 'gi'), n); return x; };
  const finish = (block, note) => { if (!block || doneBlocks.has(block.id)) return; doneBlocks.add(block.id); items.push({ type: 'done', kind: block.kind, block: block.id, title: block.title, ...(note && { note }) }); };
  /* The small things he did, up to a time he gave. */
  const flush = (end) => {
    if (!small.length) return;
    const s = cursor || Math.max(0, end - 15 * small.length), names1 = small.filter((x) => !x.dog).map((x) => x.title), dog = small.filter((x) => x.dog);
    if (dog.length) { const b = blocks.filter((x) => x.kind === 'dog' && !x.ask && x.st?.s !== 'done' && x.start <= end).sort((a, z) => Math.abs(a.start - s) - Math.abs(z.start - s))[0], note = `${dog.map((x) => x.note).filter(Boolean).join(', ') || 'Out'}, before ${clock(end)}`; if (b) finish(b, note); else names1.push(...dog.map((x) => x.title)); }
    if (small.some((x) => x.ready)) finish(blocks.find((b) => b.id === 'ready' && b.st?.s !== 'done'));
    if (names1.length && end > s) items.push({ type: 'did', back: 0, kind: 'self', title: names1.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x)).join(', ').slice(0, 90), s, e: end });
    small = [];
  };
  const close = (at) => { if (last && last.e == null) last.e = Math.max(last.s + 1, at); };

  for (const part of t0.split(CUT)) {
    const t = (part || '').replace(/^(?:[\s,]|(?:and|oh|okay|ok|well|yeah|also)\b)+|[\s,]+$/g, ''); if (!t) continue;
    const until = untilItem(t, { min: now, names, blocks, list }); if (until) { items.push(...until); continue; }
    if (/\balarm\b/.test(t) && NO.test(t)) { wakeNote.push('The alarm did not go off'); continue; }
    if (/\btried to (?:wake|get) up\b|\bdidn't (?:feel|want)\b.*\b(?:waking|wake|get|getting) up\b/.test(t)) continue;
    const isNow = t.match(new RegExp(`\\bnow (?:it's|it is) ${TIME}`)); if (isNow) { const s = pick(isNow[1]); if (s != null) { used.add(s); flush(s); close(s); now = s; cursor = s; } continue; }
    /* What he is starting now is timed from when he says it. */
    if (/\babout to\b|\b(?:starting|just started)\b/.test(t)) { const x = timeItem(t, { min: now, names, blocks, list }); if (x) { items.push(x); continue; } }
    if (AHEAD.test(t)) {
      const b = /\b(?:let|take|walk)\b/.test(t) && !/\btomorrow|yesterday\b/.test(t) && names.dog && t.includes(names.dog.toLowerCase()) && blocks.find((x) => x.kind === 'dog' && !x.ask && !x.st && x.start >= now);
      if (b) items.push({ type: 'keep', kind: 'dog', title: b.title, s: b.start, note: 'Already in the plan' }); else rest.push(t); continue;
    }
    if (/^(?:i don't know )?(?:it was )?(?:longer|shorter) than that$/.test(t) || IDLE.test(t)) continue;
    const span = t.match(RANGE), ones = [...t.matchAll(ONE)].filter((m) => /:|am|pm|noon|clock/.test(m[1]) || /^(?:at|by|since) /.test(m[0])), at = ones.length ? ones[ones.length - 1] : null;
    if (/\b(?:woke(?: \w+)? up|woke|got up|got out of bed)\b/.test(t)) {
      if (at) { const s = pick(at[1]); if (s != null) { if (wake != null) wakeNote.push(`First awake at ${clock(wake)}`); wake = s; cursor = s; used.add(s); } }
      continue;
    }
    if (/\bfe(?:lt|el|eling) (?:really |so )?(?:sick|tired|bad)\b/.test(t)) { if (last) last.note = `Was feeling ${t.match(/sick|tired|bad/)[0]}`; else rest.push(t); continue; }
    if (NO.test(t)) { rest.push(t); continue; }
    if (span) {
      const s = pick(span[1]), e = s == null ? null : reads(span[2]).find((x) => x > s); if (s == null || e == null) { rest.push(t); continue; }
      const bare = t.replace(span[0], ' ').replace(/\b(?:only|just)\b/g, ' ').replace(/\s+/g, ' ').trim(), a = activity(bare, list, names), title = /\bnothing\b/.test(bare) ? 'Rested' : a.known ? a.title : nice(bare); if (!title) { rest.push(t); continue; }
      used.add(s).add(e); flush(s);
      /* "First ride at 8, drove from 8 to 9:30" is one run. */
      if (last && last.kind === a.kind && last.e == null && Math.abs(last.s - s) <= 30) { last.s = s; last.e = e; } else { close(s); last = { type: 'did', back: 0, kind: /\bnothing\b/.test(bare) ? 'self' : a.kind, title, s, e: e > min + 5 ? null : e }; items.push(last); }
      cursor = e <= min + 5 ? e : s; continue;
    }
    if (at) {
      const s = pick(at[1]); if (s == null) { rest.push(t); continue; }
      const bare = t.replace(at[0], ' ').replace(/\s+/g, ' ').trim();
      if (/\bbefore\b/.test(t)) { const title = nice(bare); if (title) small.push({ title }); used.add(s); flush(s); cursor = s; continue; }
      /* "Back at 10:30, or it was 9:30": the last one counts, and it only ends something still open. */
      if (/\b(?:got|came|was|am|i'm) (?:back|home)\b/.test(t)) { used.add(s); if (last?.e == null) { flush(s); close(s); cursor = s; } continue; }
      const a = /\bride\b/.test(t) ? { kind: 'lyft', title: 'Lyft', known: true } : activity(bare, list, names), title = a.known ? a.title : nice(bare); if (!title) { rest.push(t); continue; }
      used.add(s); flush(s); close(s); last = { type: 'did', back: 0, kind: a.kind, title, s, e: null, open: true }; items.push(last); cursor = s; continue;
    }
    if (/\$|\b(?:spent|paid|earned|dollars|pesos|points|pips)\b/.test(t) || !new RegExp(`\\b${DID}\\b`).test(t)) { rest.push(t); continue; }
    /* No time of its own. After something with an end it is part of that; otherwise it waits for the next time. */
    const dog = list.find((k) => k.kind === 'dog').re.test(t), title = nice(t); if (!title) continue;
    if (/\bhung out\b/.test(t) && last) { last.title = `${last.title}, ${title[0].toLowerCase()}${title.slice(1)}`; continue; }
    small.push({ title, dog, note: dog && [/\b(?:took|walk\w*|let)\b/.test(t) && 'Went out', /\bpoop/.test(t) && 'pooped', /\bpee/.test(t) && 'peed', /\bfed\b/.test(t) && 'fed'].filter(Boolean).join(', '), ready: /\b(?:shower\w*|dressed|car started|ready)\b/.test(t) });
  }
  if (used.size < 3) return null;
  flush(Math.min(now, (cursor || now) + 15 * small.length));
  const up = wake != null && blocks.find((b) => b.alarm === 'wake' || b.id === 'wake'); if (up) items.unshift({ type: 'time', how: 'up', block: up.id, kind: up.kind, title: up.title, s: wake, was: up.start, ...(wakeNote.length && { note: wakeNote.join('. ') }) });
  for (const x of items) delete x.open;
  /* Told a second time, the same thing is not written down twice. */
  return { items: items.filter((x) => x.type !== 'did' || !did.some((y) => y.kind === x.kind && x.kind !== 'self' && Math.abs(y.s - x.s) <= 10 && y.e === x.e)), rest: rest.join(' ; ') };
}
