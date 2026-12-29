/* Change of plans. Turns "didn't even drive, still been coding, walked the dog and she's been fed,
   I have to take her out again" into a list of changes he checks before anything is saved. Pure functions. */
import { activity, clean, kinds, reads, readDay, tidyTitle, TIME } from './did.js';
import { endFor, fixWords, GOAL, keepLast, partAt, restOf, timeItem } from './times.js';
import { readStory, untilItem } from './story.js';
const NOT = /\b(?:didn't|did not|never|haven't|have not|hasn't|couldn't|wasn't|not|skipped|no)\b/, ON = /\b(?:still|been|whole time|entire time|all day|right now|currently)\b/;
const NEXT = /\b(?:have to|has to|had to|need to|needs to|got to|gotta|going to|gonna|should|will|i'll)\b (.+)/, MY = '(?:i|she|he|we|they|fed|walked|took|did|didn\'t|called|let|went|still|now)';
const PAST = /\b(?:did|walked|took|went|called|fed|let|drove|traded|napped|slept|coded|ate|worked|talked|been|had)\b/, MISC = /\bi (?:actually |just |also )*(?:went|cleaned|cooked|shopped|visited|fixed|bought|washed|finished|did (?:the|my))\b/;
/* Speech has no punctuation, so "didn't drive still coding" also breaks where a new thought starts. A time stays with its words. */
function apart(t, list) {
  for (const m of t.matchAll(/ (?=(?:i|i've|i'm|she|she's|he|he's|still|also|walked|took|fed|called|napped|drove|traded|went|let|didn't|have to|need to|gotta)\b)/g)) {
    const a = t.slice(0, m.index);
    if (!/\d|\bnoon\b|\bmidnight\b/.test(a) && (list.some((k) => k.re.test(a)) || /\b(?:poop|pee|fed|out)/.test(a))) return [a, ...apart(t.slice(m.index + 1), list)];
  }
  return [t];
}
const BED = /\b(?:go(?:ing)?|head(?:ing)?|get(?:ting)?) (?:back )?(?:to|in) (?:bed|sleep)\b/, DO = /^(?:take|walk|call|go|eat|feed|code|trade|drive|let|get)\b/;
const timeOf = (s) => { const h = Math.floor((s % 1440) / 60); return `${h % 12 || 12}:${String(s % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
export function clauses(text, list = kinds()) {
  return clean(text).split(new RegExp(`[.;!]| , |\\b(?:but|because|cause|though|so|and then|then)\\b|\\band(?= (?:(?:also|now) )?${MY}\\b| (?:at|then|go|call|trade|code|drive|started|woke) )`)).flatMap((t) => t.split(/ (?=no (?:more )?(?:trading|driving|coding)\b)/)).flatMap((t) => apart(t, list)).map((t) => t.replace(/^[\s,]+|[\s,]+$/g, '')).filter(Boolean);
}
/* Returns { items, left }. `left` holds the parts that were not understood, so he can see them. */
export function readChange(text, { min, names = {}, blocks = [], did = [] }) {
  const story = readStory(text, { min, names, blocks, did }); if (story) { const more = story.rest ? readChange(story.rest, { min, names, blocks, did }) : { items: [], left: [] }, had = (x) => story.items.some((y) => (y.block && y.block === x.block) || (x.type === 'did' && x.guess)); return { items: keepLast([...story.items, ...more.items.filter((x) => !had(x))]), left: more.left, story: true }; }
  const list = kinds(names), items = [], left = [], notes = [], dog = names.dog || 'the dog';
  const past = (kind) => blocks.filter((b) => b.kind === kind && !b.ask && b.start <= min), has = (type, kind) => items.find((x) => x.type === type && x.kind === kind);
  let last = '', out = false, ahead = null;
  const done = (kind, title) => {
    if (has('done', kind)) return;
    const near = blocks.filter((b) => b.kind === kind && !b.ask && b.start <= min + 60), b = near.filter((x) => !x.st || x.st.s === 'start' || x.st.s === 'snooze').filter((x) => x.end >= min - 180).pop() || near.filter((x) => x.st?.s !== 'skip').pop();
    items.push(b ? { type: 'done', kind, block: b.id, title: b.title } : { type: 'did', kind, title, s: Math.max(0, min - 30), e: min, guess: true });
  };
  const others = new RegExp(`\\bfed (?!(?:her|him|them|and|but|so|then|the dog|my dog|${(names.dog || 'the dog').toLowerCase()})\\b)(?:my |the )?[a-z]+`);
  const queue = clauses(fixWords(text), list);
  while (queue.length) {
    const t = queue.shift();
    const until = untilItem(t, { min, names, blocks, list }); if (until) { items.push(...until); continue; }
    const timed0 = timeItem(t, { min, names, blocks, list }); if (timed0) { items.push(timed0); last = timed0.kind; const rest = restOf(t); if (rest) queue.unshift(...clauses(rest, list)); continue; }
    if (GOAL.test(t) || (NEXT.test(t) && /\b(?:tomorrow|next (?:week|month|time)|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/.test(t))) { left.push(t); continue; }
    /* Another animal, not his dog. */
    const fed = t.match(others); if (fed) { items.push({ type: 'did', back: 0, kind: 'self', title: tidyTitle(fed[0]), s: Math.max(0, min - 30), e: min, guess: true }); continue; }
    const hit = list.find((k) => k.re.test(t)), body = /\b(?:poop|pooped|pee|peed|fed|feed)\b/.test(t), her = /\b(?:she|she's|he|he's|her|him)\b/.test(t);
    const isDog = body || hit?.kind === 'dog' || (her && last === 'dog' && !hit), kind = isDog ? 'dog' : hit?.kind;
    if (/\b(?:closed out|close out|i said|i put|i want to|i wanted|i'd want)\b/.test(t) || /\?/.test(t)) { left.push(t); continue; }
    const next = t.match(NEXT) || (ahead != null && DO.test(t) ? Object.assign([t, t], { index: 0 }) : null);
    /* A new bedtime replaces the planned one. */
    if (BED.test(t) && !NOT.test(t)) {
      const at = t.match(new RegExp(`\\b(?:at|around|by) ${TIME}`)), s = (at && reads(at[1]).find((x) => x >= min)) ?? (at && /12|midnight/.test(at[1]) ? 1440 : ahead ?? Math.ceil((min + 20) / 15) * 15), was = blocks.find((b) => b.id === 'bed' && !b.st?.moved);
      if (was && Math.abs(was.start - s) >= 10) items.push({ type: 'skip', kind: 'sleep', block: was.id, title: was.title, moved: true, note: `Moved to ${timeOf(s)}` });
      if (!was || Math.abs(was.start - s) >= 10) items.push({ type: 'add', kind: 'sleep', title: 'Go to bed', s, e: s + 15 });
      ahead = s; last = 'sleep'; continue;
    }
    if (next && !NOT.test(t.slice(0, next.index)) && (kind || tidyTitle(next[1]))) {
      const at = t.match(new RegExp(`\\b(?:at|around|by) ${TIME}`)), later = at && reads(at[1]).find((x) => x >= min), s = later ?? ahead ?? Math.ceil((min + 20) / 15) * 15, again = /\bagain\b/.test(t);
      const move = later != null && !again && !isDog && kind && partAt(blocks.filter((b) => !b.st || b.st.s === 'snooze'), kind, later); if (move) { items.push({ type: 'time', how: 'shift', block: move.id, kind, title: move.title, s: later, was: move.start }); last = kind; ahead = endFor(move, later); continue; }
      const what = next[1].replace(new RegExp(`\\b(?:at|around|by) ${TIME}`), '').replace(/\b(?:later|soon|again|in a bit)\b/g, '').trim();
      items.push({ type: 'add', kind: kind || 'self', title: isDog && /\b(?:out|walk)\b/.test(what) ? `Take ${dog} out${again ? ' again' : ''}` : kind && !isDog ? activity(what, list, names).title : tidyTitle(what), s, e: s + (isDog ? 15 : 30) }); ahead = s + (isDog ? 15 : 30);
      if (kind) last = kind; continue;
    }
    if (isDog && body) {
      last = 'dog'; const no = NOT.test(t);
      for (const [re, yes, not] of [[/\bpoop(?:ed)?\b/, 'pooped', 'no poop yet'], [/\bpee(?:d)?\b/, 'peed', 'no pee yet'], [/\bfe(?:d|ed)\b/, 'fed', 'not fed yet']]) if (re.test(t)) notes.push(no ? not : yes);
      if (hit?.kind === 'dog' && /\b(?:walk|walked|took|let)\b/.test(t)) out = true;
      continue;
    }
    if (NOT.test(t) && !/\bstop(?:ped)?\b/.test(t)) {
      if (!kind) { left.push(t); continue; }
      last = kind; const all = past(kind), open = all.filter((b) => b.st?.s !== 'skip'), one = open.filter((b) => b.st?.s !== 'done'), pick = ['lyft', 'trade', 'code'].includes(kind) ? open : (one.length ? one : open).slice(-1);
      for (const b of pick) if (!items.some((x) => x.type === 'skip' && x.block === b.id)) items.push({ type: 'skip', kind, block: b.id, title: b.title });
      if (!pick.length && !all.length) left.push(t); continue;
    }
    const timed = readDay(t, { min, names });
    if (timed.add.length && !(ON.test(t) && timed.add[0].e == null && timed.add[0].s === min)) { for (const x of timed.add) { items.push({ type: 'did', ...x }); last = x.kind; } continue; }
    if (timed.stop && did.some((x) => x.e == null)) { items.push({ type: 'stop', title: did.filter((x) => x.e == null).pop().title }); continue; }
    if (hit && !isDog && ON.test(t)) {
      last = kind; const same = did.find((x) => x.e == null && x.kind === kind); if (same) { items.push({ type: 'keep', kind, title: same.title, s: same.s }); continue; }
      const since = t.match(new RegExp(`\\bsince ${TIME}`)), began = past(kind).find((b) => b.st?.s === 'start' && b.st.at != null), gone = items.find((x) => x.type === 'skip'), first = gone && blocks.find((b) => b.id === gone.block);
      const told = (since && reads(since[1]).filter((x) => x <= min).pop()) ?? began?.st.at, s = told ?? first?.start ?? past(kind)[0]?.start ?? min;
      items.push({ type: 'did', back: 0, kind, title: activity(t, list, names).title, s, e: /\bwas\b/.test(t) && !/\bstill\b/.test(t) ? min : null, guess: told == null }); continue;
    }
    if (kind && (PAST.test(t) || /\b\w+ed\b/.test(t))) { last = kind; if (isDog) out = true; done(kind, activity(t, list, names).title || tidyTitle(t)); continue; }
    if (MISC.test(t)) { items.push({ type: 'did', back: 0, kind: 'self', title: tidyTitle(t), s: Math.max(0, min - 30), e: min, guess: true }); continue; }
    if (t.split(' ').length > 2) left.push(t);
  }
  if (notes.length) {
    if (!has('done', 'dog') && !items.some((x) => x.type === 'did' && x.kind === 'dog')) done('dog', `${dog} out`);
    const x = has('done', 'dog') || items.find((y) => y.type === 'did' && y.kind === 'dog'), said = [...(out ? ['walked'] : []), ...new Set(notes)].join(', ');
    if (x) x.note = said[0].toUpperCase() + said.slice(1);
  }
  return { items: keepLast(items).filter((x) => !(x.type === 'add' && items.some((y) => y.type === 'time' && y.kind === x.kind && /^(?:start|lyft$|trade$|code$)/i.test(x.title)))), left };
}
