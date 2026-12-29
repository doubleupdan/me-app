/* A whole update about his day, said in one go. Sorts it into the day itself, tasks, plans for later,
   dates, goals, money, and how the day felt. He checks the result before anything is saved. Pure functions. */
import { activity, clean, kinds, reads, readDay, tidyTitle, TIME } from './did.js';
import { readChange } from './change.js';
import { fixWords, GOAL, keepLast, partAt, timeItem } from './times.js';
import { callNames, readStory } from './story.js';
import { addDays, weekday, weekOf } from './plan.js';

const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MON = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }, p2 = (n) => String(n).padStart(2, '0');
const DAY = `(?:tomorrow|next week|next month|this weekend|(?:on |next |this )?(?:${WEEK.join('|')}))`;
const NEED = /\b(?:(?:really |still |also |just )*(?:need|needs|have|has|got|want|wants|going|plan|planning|hope|hoping|remember|would like|supposed|about)(?: to)|gotta|gonna|wanna|will|i'll|we'll|must|should(?! have|'ve)|might as well|(?:wants|needs|told|asked) me to|remind me(?: to)?|don't (?:let me )?forget(?: to)?)\b/;
const FIRM = /\b(?:(?:need|needs|have|has|got|supposed)(?: to)|gotta|must|might as well|remind me|don't (?:let me )?forget|(?:wants|needs|told|asked) me to)\b/;
/* Talking, not planning: said with a maybe, or about something that is not a job to do. */
const IDLE = /^(?:(?:try to )?(?:hit|reach|make) (?:our|my|the) (?:daily |lyft )?goal|be|say|think|see|know|admit|end|feel|lose|waste|it|that|this|i|we|you|he|she|they|there|not|do (?:that|this|it|all that)|have (?:that|this|it)|get (?:that|this|it|all (?:that|this)|some extra money))\b/;
const VERB = 'knock|give|transfer|return|renew|sell|put|run|feed|help|review|research|figure|contact|reply|design|print|pack|grab|stop|learn|watch|save|prepare|change|replace|install|test|stream|deposit|register|charge|refill|call|go|take|pay|buy|get|pick|finish|work|send|email|text|message|clean|cook|walk|check|make|start|sign|schedule|book|order|fix|wash|do|drop|record|post|file|apply|cancel|talk|ask|look|set|study|read|upload|trade|drive|code|submit|build|update|write|visit|meet|open|close|move|bring|wake';
const NOT = /\b(?:not|don't|won't|isn't|no|doesn't|ain't)\b/, BED = /\b(?:to|in) (?:bed|sleep)\b/;
const DONE = /\b(?:paid|finished|done|completed|handled|submitted|signed|fixed|resolved|cancelled|canceled|sent|called|emailed|booked|ordered|took care|turned in|knocked out|wrapped up|launched)\b/;
const MOVE = /\b(?:moved?|push(?:ed)?|chang(?:e|ed)|reschedul\w*|now|instead|is (?:on|in|set)|booked|leaving|flying|happening)\b/;
const FEEL = [[1, /\b(?:exhausted|drained|wiped out|dead tired|burn(?:ed|t) out|no energy|worst day|terrible|awful)\b/], [2, /\b(?:tired|sleepy|worn out|low energy|sluggish|rough day|bad day|long day|hard day|stressed|(?:today|day) (?:was|has been) (?:pretty |kind of |really )?(?:rough|hard|long|bad|tough))\b/], [5, /\b(?:amazing|pumped|energized|energised|great day|feel(?:ing)? great|felt great|best day)\b/], [4, /\b(?:good day|solid day|productive|feel(?:ing)? good|felt good)\b/], [3, /\b(?:okay day|decent|average|feel(?:ing)? (?:okay|fine|alright)|felt (?:okay|fine|alright))\b/]];
const LEVEL = [[1, /\b(?:empty|dead|zero|terrible|gone)\b/], [2, /\blow\b/], [5, /\b(?:great|amazing|high|through the roof)\b/], [4, /\bgood\b/], [3, /\b(?:okay|ok|fine|medium|decent|alright|average)\b/]];
const FILLER = /^(?:(?:hey|hi|hello|okay|ok|alright|all right|well|so|yeah|yep|and|but|also|then|that's|that is|it|all|about it|for today|for now|today|anyway|anyways|good night|good morning|maghbu|thank you|thanks|let me see|let's see|you know|i don't know|here's|my|the|update|day|of|is|was|on)[ ,]*)+$|^(?:i )?(?:just )?(?:did|had|made) a change of plans$/;

/* ---------- matching what he says to something already in the app ---------- */
const DULL = new Set('the and for with from into that this then have been about your you our its just all get got getting done finish finished complete completed payment pay paid due day days work working make made start started trading trade code coding new next set setup need want goal plan month year week today tomorrow overdue late more every live date target one website site account app trip visit call called text email send sent buy bought pick order book check meet meeting talk ask fix sign take took clean send drive'.split(' '));
const stem = (w) => w.replace(/(?:ing|ed|es|s)$/, '') || w;
const words = (t) => new Set(t.toLowerCase().replace(/\bwi[- ]?fi\b/g, 'wifi').replace(/['’]s\b/g, '').replace(/[^a-z ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !DULL.has(w)).map(stem));
/* One shared word is enough only when nothing else on the list has it. */
export function match(text, list, strict = false) {
  const said = words(text), sets = list.map((x) => words(x.title));
  const hits = list.map((x, i) => { const both = [...sets[i]].filter((w) => said.has(w)); return { x, n: both.length, ok: both.length >= 2 || (both.length === 1 && (sets[i].size === 1 || (!strict && both[0].length >= 3 && sets.filter((s) => s.has(both[0])).length === 1))) }; }).filter((h) => h.ok).sort((a, b) => b.n - a.n);
  return hits.length && (hits.length === 1 || hits[0].n > hits[1].n) ? hits[0].x : null;
}

/* ---------- when ---------- */
/* The day he means, counted from the day being talked about. `date` can be a day, a month or a year. */
export function when(t, day) {
  const next = (dow) => addDays(day, ((dow - weekday(day) + 6) % 7) + 1), hit = (re, fn) => { const m = t.match(re); if (!m) return null; const date = fn(m); return date && { date, rest: (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() }; };
  const part = '(?: (?:morning|afternoon|evening|night))?', month = (n) => { const k = +day.slice(0, 4) * 12 + +day.slice(5, 7) - 1 + n; return `${Math.floor(k / 12)}-${p2((k % 12) + 1)}`; };
  const dated = (m, d, y) => { if (d < 1 || d > new Date(Date.UTC(y ? +y : 2028, m, 0)).getUTCDate()) return null; const md = `${p2(m)}-${p2(d)}`; return y ? `${y}-${md}` : `${+day.slice(0, 4) + (md < day.slice(5) ? 1 : 0)}-${md}`; };
  return hit(/\b(?:the )?day after tomorrow\b/, () => addDays(day, 2)) || hit(new RegExp(`\\b(?:(?:by|for|on) )?tomorrow${part}\\b`), () => addDays(day, 1))
    || hit(new RegExp(`\\b(?:by |on |for |before )?(${MON.join('|')}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?: ,)?(?: (20\\d\\d))?`), (m) => dated(MON.indexOf(m[1]) + 1, +m[2], m[3]))
    || hit(/\b(?:by |on )?(\d{1,2})\/(\d{1,2})(?:\/(20\d\d))?\b/, (m) => (+m[1] <= 12 ? dated(+m[1], +m[2], m[3]) : null))
    || hit(/\b(?:by |on )the (\d{1,2})(?:st|nd|rd|th)\b/, (m) => { const mo = +m[1] > +day.slice(8) ? month(0) : month(1); return dated(+mo.slice(5), +m[1], mo.slice(0, 4)); })
    || hit(new RegExp(`\\b(?<!last )(?:by |on |for )?(this |next )?(${WEEK.join('|')})${part}\\b`), (m) => (m[1] === 'next ' ? addDays(weekOf(day), 7 + WEEK.indexOf(m[2])) : next(WEEK.indexOf(m[2]))))
    || hit(/\b(?:(?:by|on|for) )?(?:this|the) weekend\b/, () => next(6)) || hit(/\b(?:by |for )?next week\b/, () => addDays(weekOf(day), 8)) || hit(/\b(?:by |before )?(?:the )?(?:end of the week|end of this week|later this week|this week)\b/, () => addDays(weekOf(day), 6))
    || hit(/\bin (a|an|one|two|three|four|five|six|\d{1,2}) (day|week|month|year)s?\b/, (m) => { const n = NUM[m[1]] ?? +m[1]; return m[2] === 'day' ? addDays(day, n) : m[2] === 'week' ? addDays(day, n * 7) : m[2] === 'month' ? month(n) : String(+day.slice(0, 4) + n); })
    || hit(/\b(?:by |for |sometime )?next month\b/, () => month(1)) || hit(/\b(?:by |sometime )?next year\b/, () => String(+day.slice(0, 4) + 1))
    || hit(new RegExp(`\\b(?:in|by|this|next|until|for|before|(?:the )?(?:end|middle|beginning) of) (${MON.join('|')})(?: (20\\d\\d))?\\b`), (m) => { const k = p2(MON.indexOf(m[1]) + 1); return `${m[2] || +day.slice(0, 4) + (k < day.slice(5, 7) ? 1 : 0)}-${k}`; })
    || hit(/\b(?:by |in |for |before )?(?:this year|the end of the year)\b/, () => day.slice(0, 4))
    || hit(/\b(?:in|by|before|for) (20\d\d)\b/, (m) => (m[1] >= day.slice(0, 4) ? m[1] : null));
}
/* A time on a day that has not come yet: bare hours lean to the waking half of the day. */
function clockAt(t, part, min = -1) {
  const all = reads(t); if (all.length < 2) return all[0];
  if (min >= 0) { const lean = clockAt(t, part); return lean >= min ? lean : all[1]; }
  if (/morning/.test(part)) return all[0]; if (/tonight|night|evening|afternoon/.test(part)) return all[1];
  return all[0] >= 420 && all[0] < 720 ? all[0] : all[1];
}
function times(t, kind, min) {
  const r = t.match(new RegExp(`\\b(?:from |between )?${TIME} ?(?:to|until|till|and|-) ?${TIME}`)), one = !r && t.match(new RegExp(`\\b(?:at|by|from) ${TIME}`)), m = r || one;
  if (!m) return null;
  /* "from 2 to 4 pm" says pm for both. */
  const tail = r && /[ap]m/.exec(r[2])?.[0], first = r && tail && !/[ap]m/.test(r[1]) && (reads(r[1])[tail === 'am' ? 0 : 1] ?? 0) < (reads(r[2])[0] || 1440) ? `${r[1]}${tail}` : m[1], s = clockAt(first, t, min); if (s == null) return null;
  const e = r ? reads(r[2]).find((x) => x > s) ?? reads(r[2])[0] + 1440 : s + (kind === 'dog' ? 15 : ['code', 'lyft', 'trade'].includes(kind) ? 60 : 30);
  return { s, e, rest: (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
}

/* ---------- pulling the talk apart ---------- */
function prepare(raw) {
  return fixWords(raw).replace(/\b(?:cuz|'cause|coz)\b/gi, 'because').replace(/\b(?:fucking|freaking|damn|fuck)\b/gi, ' ')
    .replace(/\b(up|again|now|today|then|coded|smoked|ate) walk (the dog|my dog)\b/gi, '$1 , i walked $2')
    /* Filler, and the words that make something a maybe. */
    .replace(/\b(?:no exceptions|what do you call it|we call it|you know what i mean|you know|it is what it is|i mean|(?:and|or) (?:stuff|things|something|whatever)(?: like that)?|as of right now|obviously|besides(?: from)? that|yeah|at least|i don't know why|for sure)\b/gi, ' ')
    
    .replace(/\bgo and (?=(?:talk|get|see|buy|pick|look|check|ask|grab|send|pay|do|find)\b)/gi, '').replace(/ like (?=(?:all|the|some) )/gi, ' including ')
    .replace(/\b(?:end up|if i can|if we can|we'll see|hopefully)\b/gi, 'hedgier').replace(/\band (\$?\d+(?:\.\d+)?(?: dollars| bucks| pesos)?) on\b/gi, 'and spent $1 on').replace(/\b(?:maybe|probably|perhaps|might(?! as well))\b/gi, 'hedgy').replace(/\s+/g, ' ').replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\b([ap])\.\s?m\b\.?/gi, '$1m')
    .replace(/\b(?:at )?(?:around|about|like) (?=\d{1,2}(?::\d\d)?(?: ?[ap]m| o'clock)?(?!\d|:\d|\.\d|%)(?! ?(?:hours?|hrs?|minutes?|mins?|dollars|bucks|pesos|people|times|points|pips|days?|weeks?|months?|years?|miles|percent|or|to)\b))/gi, 'at ')
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (m) => m.toLowerCase());
}
function pieces(raw, names) {
  const who = Object.values(names).filter(Boolean).map((n) => n.toLowerCase().replace(/[^a-z ]/g, '')).join('|') || 'nobody';
  const START = new RegExp(` (?=(?:but|because|though|so(?! (?:much|many|that|far|good|bad|long|tired|hard|well|i can|we can)\\b))\\b)| (?=(?:(?:and|so|but|then|also|plus|because|oh|, ) ?)*(?:(?:i|we)(?: (?:also|still|really|just|actually|finally|probably))* (?:need to|have to|gotta|got to|might as well|want to|wanna|will|should have|fell|ate|woke|feel|should|am going to|spent|paid|made|earned|saved|put|finished|didn't|did not|never|couldn't|got|walked|took|called|felt|feel|was|am|drove|worked|coded|cleaned|came|went|had|did|slept|bought|sent|gave|saw|told|found|lost|won|left|met|traded|caught|finished|thought|hit|needed|talked|decided|need|guess|hope)|(?:i'll|i'm|i've|we're|we'll)|remind me|don't let me|don't forget|my (?:energy|(?:biggest |one )?(?:win|miss)|(?:new |big )?goal (?:is|for)|biggest|(?:brother|mom|dad|sister) (?:needed|needs|said|told|called|wants|wanted|asked|came|is|was))|energy(?! drink)|(?:my |the )?(?:main|most important|number one) (?:thing|focus|priority|goal)|(?:spent|paid|made|earned|lost) \\$?\\d+|the (?:biggest )?(?:win|miss)|${DAY} (?:i|we|${who})|wake me|(?:the|my) next thing|didn't|hedgy|(?:${who}|she|he) (?:said|told|can|wants)|(?:${who}|he|she) (?:works|is off|is working|has to work|doesn't work))\\b)`, 'g');
  const out = [];
  for (const line of raw.split(/[!?;\n]+|\.(?!\d)/)) {
    const cut = clean(line).split(START).map((x) => x.trim()).filter(Boolean);
    for (let i = 0; i < cut.length; i++) {
      /* "tomorrow" or "my win was" belongs with what comes next. */
      const loose = new RegExp(`^(?:(?:and|so|but|then|also|plus|on|oh|,) ?)*(?:${DAY}(?: (?:morning|afternoon|evening|night))?)?[ ,]*$|\\b(?:was|is|that|when|if|before|after|while|since|think|guess|hope)$`);
      if (i < cut.length - 1 && loose.test(cut[i])) cut[i + 1] = `${cut[i]} ${cut[i + 1]}`; else if (i && loose.test(cut[i]) && out.length && new RegExp(DAY).test(cut[i])) out[out.length - 1] += ` ${cut[i]}`; else out.push(cut[i]);
    }
  }
  return out.map((t) => t.replace(/^(?:(?:and|so|but|then|also|plus|oh|well|okay|ok|yeah|,)\b ?|, ?)+/, '').replace(/[ ,]+$|(?: (?:and|so|but|then|also|plus))+$/g, '').trim()).filter(Boolean);
}
/* Gives names back the capitals he typed, or that voice typing put in. */
function caser(raw, names) {
  const map = new Map([['lyft', 'Lyft']]); for (const [k, v] of new Map(Object.values(names).filter(Boolean).map((n) => [n.toLowerCase(), n]))) map.set(k, v);
  for (const m of raw.replace(/[’‘]/g, "'").matchAll(/(?<![A-Za-z'])[A-Z][A-Za-z']*/g)) if (m[0] !== 'I' && !/^I'/.test(m[0]) && (/[^\s.!?]\s+$/.test(raw.slice(0, m.index)) || /[A-Z].*[A-Z]/.test(m[0]))) map.set(m[0].toLowerCase(), m[0]);
  return (t) => { let x = t.replace(/ ,/g, ','); for (const [k, v] of map) x = x.replace(new RegExp(`\\b${k.replace(/[^a-z' ]/g, '')}\\b`, 'gi'), v); x = x.replace(/\bi(?='|\b)/g, 'I').replace(/\$ ?(\d{4,})/g, (_, n) => '$' + Number(n).toLocaleString('en-US')).trim(); return x ? x[0].toUpperCase() + x.slice(1) : ''; };
}
const CASH = /(?:\$ ?(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?) ?(?:dollars|bucks|usd)\b)|(?:(?:₱|\bphp) ?(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?) ?(?:pesos|php)\b)/;
const BARE = /(?<=\b(?:made|earned|spent|paid|lost) )()(\d+(?:\.\d+)?)(?! ?(?:points|pips|hours?|minutes?|mins?|times|trades?|calls?|friends?|people|of|am|pm|:|more|new))\b/;
const cash = (t) => { const m = t.match(CASH) || t.match(BARE), n = m && Number(m[1] || m[2] || m[3] || m[4]); return n ? { amount: n, cur: m[1] || m[2] ? 'USD' : 'PHP', rest: t.replace(m[0], ' ').replace(/\s+/g, ' ') } : null; };

const dreamy = /\b(?:want|wanna|hope|hoping|would like)\b/, weekEnd = (d) => addDays(weekOf(d), 6);
const sayTime = (m) => `${Math.floor((m % 1440) / 60) % 12 || 12}:${p2(m % 60)} ${m % 1440 < 720 ? 'AM' : 'PM'}`;
const shorten = (t) => { let x = t.replace(/^(?:[\s,.;-]|\b(?:and|then|so|also|a|an|the|my|to)\b(?= ))+/g, '').trim(); if (x.length > 150) x = x.slice(0, 150).replace(/ \S*$/, ''); return x; };
const REASON = [['Tired or needed rest', /\b(?:too tired|was tired|so tired|overslept|needed (?:rest|sleep))\b/], ['Family needed me', /\b(?:family|mom|dad|brother) needed\b/], ['Ran out of time', /\b(?:ran out of time|no time|not enough time)\b/], ['Did not feel like it', /\bdidn't feel like\b/], ['Something came up', /\bsomething came up\b/], ['Changed my mind', /\bchanged my mind\b/], ['Kept working on something else', /\bdidn't (?:\w+ )?(?:drive|lift|lyft|trade)\b.*\bbecause i(?: was|'ve been|'m| am)? (?:still )?(?:been )?(?:coding|working|building)\b/]];

/* "My brother works every day this week but he is off on January 1st": each day it names, or nothing. */
export function broDays(raw, { day, names = {} }) {
  const bro = names.bro?.toLowerCase(), out = new Map(), off = []; let him = false; if (!bro || /\?/.test(raw)) return [];
  for (const t of callNames(clean(raw.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, '$1')), names).split(/[.;!]| , |\b(?:but|and|so|then|because|except|though)\b/)) {
    if (!t.trim()) continue;
    if (t.includes(bro)) him = true; else if (!/\b(?:he|she|they)(?:'s|'re)?\b/.test(t) && !/^\s*(?:is )?(?:off|works)\b/.test(t)) { him = false; continue; }
    if (!him) continue;
    const every = t.match(/\b(?:works?|working)\b.*\bevery(?: single)? ?day (this|next) week\b/);
    if (every && !NOT.test(t)) { const from = every[1] === 'next' ? addDays(weekOf(day), 7) : day; for (let d = from; d <= addDays(weekOf(from), 6); d = addDays(d, 1)) out.set(d, true); continue; }
    const no = /\b(?:(?:is|'s|has(?: the day)?) off|off (?:on|for)|(?:doesn't|does not|isn't|is not|not) work(?:ing)?)\b/.test(t), w = no && when(t, day); if (w && w.date.length === 10) off.push(w.date);
  }
  for (const d of off) out.set(d, false);
  return [...out].sort().map(([date, on]) => ({ type: 'bro', date, on, title: names.bro }));
}

/* mode is 'close' (the end of `day`) or 'start' (the beginning of it).
   Gives back { items, energy, guess, win, miss }. Whatever it could not place becomes a note, so nothing he said is lost. */
export function readUpdate(raw, { day, min, mode = 'close', names = {}, blocks = [], did = [], blocksOn = () => [], tasks = [], bills = [], owed = [], funds = [], limits = [], milestones = [], projects = [] }) {
  const list = kinds(names), say = caser(raw, names), items = [], rest = [], out = { energy: 0, guess: false, win: '', miss: '', focus: '', why: '', talk: [] }, bro0 = names.bro?.toLowerCase();
  const add = (x) => { if (!items.some((y) => y.type === x.type && y.title === x.title && y.date === x.date && (y.id || '') === (x.id || '') && y.amount === x.amount)) items.push(x); }, soon = mode === 'close' ? addDays(day, 1) : day;
  let earner = '', winSaid = false, missSaid = false;
  const finish = (t) => {
    const bill = /\bpaid\b/.test(t) && match(t, bills); if (bill) { add({ type: 'bill', id: bill.id, title: bill.title, amount: cash(t)?.amount }); return true; }
    if (/\bpaid\b/.test(t) && match(t, owed) && !match(t, tasks)) return false;
    const task = DONE.test(t) && match(t, tasks); if (task) { add({ type: 'finish', id: task.id, title: task.title }); return true; }
    const job = /\b(?:finished|done|completed|launched|wrapped up)\b/.test(t) && match(t, projects.filter((x) => x.status !== 'done'), true); if (job) { add({ type: 'project', id: job.id, title: job.title }); return true; }
    return false;
  };
  const shifts = broDays(raw, { day, names }); items.push(...shifts);
  /* A day told in order is written down first; the rest is sorted as usual. */
  const story = readStory(raw, { min, names, blocks, did }); if (story) items.push(...story.items);
  /* "wake up at 5 and drive" is an alarm and something to do. */
  const all = pieces(prepare(story ? story.rest : raw), names).flatMap((t) => { const m = /\bwake\b/.test(t) && t.match(new RegExp(`^(.*?\\bwake\\b.*?)(?:,| and| then)+ (?=(?:${VERB})\\b)(.+)$`)); return m ? [m[1], `${t.match(new RegExp(`\\b${DAY}\\b`))?.[0] || 'tomorrow'} i need to ${m[2]}`] : [t]; }).map((t) => (names.dog ? t.replace(/\b(take|took|walk|walked|let) her out\b/g, `$1 ${names.dog.toLowerCase()} out`) : t));
  let broDay = '', ahead = '', topic = '';
  const chat = (t) => { const x = say(t.replace(/\bhedg(?:y|ier)\b/g, 'maybe').replace(/\s+/g, ' ')); if (x.split(' ').length > 2 && !FILLER.test(t) && !out.talk.includes(x)) out.talk.push(x); };
  const wins = [], misses = [], trade = blocks.find((b) => b.kind === 'trade' && !b.ask);
  for (const full of all) {
    /* A maybe is not a plan, unless he also says he has to. */
    const soft = /\bhedgier\b/.test(full) || (/\bhedgy\b/.test(full) && !FIRM.test(full)), why = /^because\b/.test(full);
    const t = full.replace(/\bhedg(?:y|ier)\b/g, ' ').replace(/^because\b/, '').replace(/\s+/g, ' ').trim();
    if (!t || FILLER.test(t)) continue;
    /* How it felt. */
    const level = /\benergy\b(?! drink)/.test(t) && !NEED.test(t) ? t.replace(/.*?\benergy\b/, '') : '';
    if (level) {
      const of = level.match(/\b(10|[1-9]|one|two|three|four|five)\b(?: (?:out of|of) (10|ten))?/), n = of ? NUM[of[1]] ?? +of[1] : 0, word = LEVEL.find(([, re]) => re.test(level) || re.test(t));
      if (n || word) { out.energy = n ? Math.min(5, Math.max(1, of[2] || n > 5 ? Math.round(n / 2) : n)) : word[0]; out.guess = !n; continue; }
    }
    const feel = !NOT.test(t) && FEEL.find(([, re]) => re.test(t)); if (feel && !out.energy) { out.energy = feel[0]; out.guess = true; }
    const win = t.match(/^(?:i think |i'd say )?(?:my |the |one |today's |for my )?(?:biggest |one |big )?(?:win|highlight|best part)\b(?: (?:today|of the day|for today|for the day))? ?(?:was|is|would be|being|has to be)?(?: that)? (.+)/) || t.match(/\bproud (?:that|of) (.+)/);
    if (win) { out.win = winSaid ? `${out.win}. ${say(win[1])}` : say(win[1]); winSaid = true; finish(win[1]); continue; }
    const miss = t.match(/^(?:i think |i'd say )?(?:my |the |one |today's |for my )(?:biggest |one |big )?(?:miss|low point|worst part|setback)\b(?: (?:today|of the day|for today|for the day))? ?(?:was|is|would be|being|has to be)?(?: that)? (.+)/) || t.match(/^(what (?:got|gets) in the way .+)/);
    if (miss) { out.miss = missSaid ? `${out.miss}. ${say(miss[1])}` : say(miss[1]); missSaid = true; if (/\bdidn't\b/.test(miss[1])) rest.push(miss[1]); continue; }

    const timed = timeItem(t, { min, names, blocks, list }); if (timed) { items.push(timed); continue; }
    if (GOAL.test(t) && NEED.test(t)) { chat(t); continue; }
    const main = t.match(/^(?:my |the )?(?:main|most important|number one|biggest) (?:thing|focus|priority|goal)\b(?: (?:for )?today)?(?: is| will be|'s)?(?: to\b)? (.+)/) || (mode === 'start' && t.match(/\bfocus(?:ing)? (?:today )?(?:is |on )+(.+)/)); if (main && mode === 'start') { out.focus = say(main[1]); continue; }

    /* Good and bad things said in passing. */
    const good = t.match(/\b(?:got (?:so much|a lot|lots|everything|it all|.{3,40}) (?:done|working|running)\b.*|made (?:so much|a lot of|good|great|big|real|some) progress.*)/); if (good) { wins.push(say(good[0].split(/ (?:as|while|when) /)[0])); if (/\b(?:software|app|code|coding|website|program)\b/.test(t)) out.busy = true; continue; }
    const bad = t.match(/\b(?:made (?:the|a) mistake.*|messed up.*|screwed up.*|mistake (?:was|of) .*|wish i (?:had|would|did).*)/); if (bad) { misses.push(say(bad[0])); topic = bad[0].match(/\bmistake of (.+?)(?: again)?$/)?.[1] || topic; }
    if (/\b(?:trading (?:failure|loss|mistake)|counter[- ]trend|should have (?:just |totally |\w+ )*(?:sold|bought|held|closed))\b/.test(t)) { if (trade && !trade.st) add({ type: 'done', kind: 'trade', block: trade.id, title: trade.title }); if (!bad) chat(t); continue; }
    if (bad) continue;
    const nextUp = t.match(/^(?:the |my )?next thing\b.*?\b(?:is|will be) (.+)/); if (nextUp) { const x = nextUp[1].replace(/^(?:to )?(\w+?)(t|n)\2ing\b/, '$1$2').replace(/^buying\b/, 'buy').replace(/^(?:going|doing)\b/, (g) => g.slice(0, -3)).replace(/^(?:making|taking|having|moving|saving)\b/, (g) => `${g.slice(0, -3)}e`).replace(/ home$/, ''); add({ type: 'goal', title: say(x), date: '' }); continue; }

    const doing = !NOT.test(t) && !/\bdidn't\b/.test(t) && list.find((k) => k.re.test(t))?.kind; if (doing === 'lyft' || doing === 'trade') earner = doing;
    const w = when(t, day), later = w && w.date !== day, need = NEED.test(t) || /\bmy goal\b/.test(t), pay = cash(t);
    /* Money that already moved. */
    if (!need && !later) {
      const pts = t.match(/\b(\d+(?:\.\d+)?) (points|pips)\b/);
      if (pts) { const minus = /\b(?:lost|down|minus|negative)\b/.test(t); add({ type: 'money', kind: 'compound', points: minus ? -pts[1] : +pts[1], unit: pts[2] === 'pips' ? 'forex' : 'gold', title: `${minus ? '−' : ''}${pts[1]} ${pts[2]}` }); continue; }
      if (pay) {
        const kind = list.find((k) => k.re.test(t))?.kind;
        if (/\b(?:saved|put|set aside|moved|added)\b/.test(t)) { const f = match(pay.rest, funds); if (f) { add({ type: 'save', id: f.id, title: f.title, amount: pay.amount, cur: pay.cur }); continue; } }
        else if (/\b(?:made|earned|brought in|lost)\b/.test(t)) { const on = kind === 'lyft' || kind === 'trade' ? kind : /\blost\b/.test(t) ? 'trade' : earner; earner = on; add({ type: 'money', kind: on === 'lyft' ? 'lyft' : on === 'trade' ? 'personal' : 'other', amount: (/\blost\b/.test(t) ? -1 : 1) * pay.amount, cur: pay.cur, title: on === 'lyft' ? 'Lyft' : on === 'trade' ? 'Personal trading account' : say(tidyTitle(pay.rest.replace(/\b(?:made|earned|brought in)\b/g, ' '))) || 'Other income' }); continue; }
        else if (/\b(?:spent|paid|bought|cost)\b/.test(t)) {
          if (/\bpaid\b/.test(t) && match(t, bills)) { finish(t); continue; }
          if (!match(pay.rest, owed)) { const lim = match(pay.rest, limits) || (/\bgrocer/.test(t) && limits.find((x) => /market|grocer/i.test(x.title))) || (/\b(?:ate out|eating out|restaurant|dinner out|fast food)\b/.test(t) && limits.find((x) => /going out|eating out/i.test(x.title))); add({ type: 'money', kind: /\bgas\b/.test(t) ? 'gas' : 'spent', amount: pay.amount, cur: pay.cur, cat: lim?.id, title: say(tidyTitle(pay.rest.replace(/\b(?:spent|paid|bought|cost|me|on|for)\b/g, ' '))) || 'Something' }); finish(t); continue; }
        }
      }
      if (!NOT.test(t) && !/\bdidn't\b/.test(t) && finish(t)) { wins.push(say(t)); continue; }
    }
    /* His brother's days. */
    if (shifts.length && /\b(?:works?|working) every(?: single)? ?day\b/.test(t)) continue;
    const bro = bro0 && new RegExp(`\\b${bro0}\\b`).test(t) && t.match(/\b(is off|doesn't work|does not work|isn't working|not working|has (?:the day )?off|works|is working|has to work|working)\b/);
    if (bro && (later || mode === 'start')) { add({ type: 'bro', date: later ? w.date : day, on: !/off|n't|not/.test(bro[1]), title: names.bro }); broDay = later ? w.date : day; continue; }
    const ride = bro0 && t.match(new RegExp(`\\bpick (?:him|${bro0}) up\\b.*?\\bat ${TIME}`)); if (ride && need) { add({ type: 'pickup', date: later ? w.date : broDay || day, s: clockAt(ride[1], 'evening'), title: `Pick ${names.bro} up` }); continue; }
    if (/\bwake (?:me |us )?up\b|\b(?:my|the|an) alarm\b/.test(t) && !/\bevery\b/.test(t)) {
      const m = t.match(new RegExp(`\\b(?:at|for|to|by) ${TIME}`)); if (m && !(BED.test(t) && t.search(BED) < m.index && !/\bwake/.test(t.slice(0, m.index)))) { add({ type: 'wake', date: later && w.date.length === 10 ? w.date : addDays(day, 1), s: reads(m[1])[/pm|noon/.test(m[1]) ? reads(m[1]).length - 1 : 0], title: 'Wake up' }); continue; }
    }
    if (/\bwake up\b/.test(t) && (need || later)) { chat(t); continue; }
    if ((soft || (why && !FIRM.test(t))) && (need || later)) { chat(full); continue; }
    if ((need || later) && /^(?:she|he|they|it|that'll|that|there|it'll|he'll|she'll)\b/.test(t) && !/\b(?:(?:needs?|has|have|got) to|me to)\b/.test(t)) { chat(t); continue; }
    if (need && /\bpay(?:ing)?\b/.test(t) && match(t, bills)) { const b = match(t, bills); add({ type: 'keep', id: b.id, title: b.title, note: `Already in your bills${b.due ? `, due on day ${b.due}` : ''}` }); continue; }
    /* A date in the app that moved. */
    if (w && (MOVE.test(t) || !need) && !BED.test(t)) { const m = match(w.rest, milestones); if (m) { add({ type: 'redate', id: m.id, title: m.title, date: w.date, from: m.date }); continue; } }
    if (later && w.date.length === 10 && (NOT.test(t) || /\b(?:skip|skipping|day off from|taking off from)\b/.test(t))) {
      const kind = list.find((k) => k.re.test(t))?.kind, off = kind && blocksOn(w.date).filter((b) => b.kind === kind && !b.ask); if (off?.length) { add({ type: 'off', date: w.date, blocks: off.map((b) => b.id), title: [...new Set(off.map((b) => b.title))].join(', ') }); continue; }
    }
    if (!later && !need) { ahead = ''; if (/\b(?:didn't|did not|never|couldn't|wasted|procrastinat\w*|distracted)\b/.test(t)) misses.push(say(t)); else if (/\bfinally\b|\bfinished\b/.test(t)) wins.push(say(t)); rest.push(t); continue; }
    if (NOT.test(t) && !/don't (?:let me )?forget/.test(t)) { chat(t); continue; }
    const now = /\b(?:immediately|asap|as soon as possible|right away|soon|this week)\b/.test(t) && (!w || /this week/.test(t));
    /* What is still ahead. "Call the bank and go to the gym" is two things. */
    const parts = t.split(new RegExp(`(?:,| and| then)+ (?=(?:then |also )?(?:${VERB})\\b)`)).filter((x) => x.trim()); let on = null; const wasGoal = /\bgoals?\b/.test(t);
    for (let [i, part] of parts.entries()) {
      const mine = when(part, day); if (mine) { on = mine.date; part = mine.rest; for (let more; (more = when(part, day)) && more.date === on;) part = more.rest; }
      const kind = list.find((k) => k.re.test(part))?.kind, soonTime = (x) => reads(x).some((r) => r >= min && r < 1440);
      /* A time with no day: the day he was just talking about, or tomorrow when that time is already gone tonight. */
      const bare = !on && !/\b(?:tonight|today|before bed)\b/.test(part) && part.match(new RegExp(`\\b(?:at|by|from) ${TIME}`)); if (bare && mode === 'close' && !BED.test(part) && ((ahead && kind !== 'dog') || !soonTime(bare[1]))) on = ahead || soon;
      if (on && on !== day && on.length === 10) ahead = on;
      const today = !on || on === day, at = times(part, kind, today && mode === 'start' ? min : -1), limit = at && part.match(new RegExp(`\\b(?:by|before) (?:\\w+ ){0,4}?(?:at )?${TIME}`)) && FIRM.test(t) ? at.s : null;
      if (today && mode === 'close' && (kind === 'dog' || BED.test(part) || /\b(?:tonight|later|before bed)\b/.test(part) || at)) { rest.push(NEED.test(part) ? part : `i need to ${part}`); continue; }
      let body = (at ? at.rest : part), hit; for (let more; at && (more = times(body, kind, -1)) && more.rest !== body;) body = more.rest; while ((hit = body.match(NEED)) && (hit.index < 25 || wasGoal)) body = body.slice(hit.index + hit[0].length).trim() || '';
      body = body.replace(/^.*?\bgoal\b(?:.*?\bis\b)?(?: to\b)?/, '').replace(/^\s*(?:i |we )?(?:have|got) (?=an? )/, '').replace(/^\s*(?:be able to|go ahead and|try to|to|also|probably|definitely|really|like|just|,)\s+/g, '').replace(/\b(?:again|later|today|tonight|this morning|this afternoon|sometime|for sure|at some point)\b\s*$/g, '').replace(/\b(?:at|by|on|from|in|and|the|before|until)\s*$/g, '').trim();
      if (!need) body = body.replace(/ (?:(?:got|is|was|is getting|has been|is now) )?(?:moved|pushed|changed|rescheduled|happening|set|booked)?(?: back| up)?(?: to| for)?$/, (m) => (/moved|pushed|changed|resched|happening|set|booked| is$/.test(m) ? '' : m));
      body = body.replace(/ (?:because|but|hopefully|which|if|so|it's|it is|that's|i (?:really|might|just|need|have|think|should|will|would|don't))\b.*$/, '').replace(/^(?:go and|go) (?=(?:talk|get|see|buy|pick|look|check|ask|grab)\b)/, '').replace(/(?: (?:immediately|asap|as soon as possible|right away|soon|this week|too|as well|here|there|or|before|until|night|for (?:that|this|it|her|him)|at|by|on|and|the|also))+$/g, '').trim();
      if (topic) body = body.replace(/\babout (?:that|this|it)$/, `about ${topic}`);
      const title = say(shorten(body)); if (!title) { rest.push(part); continue; }
      /* Not a job to do: "should be prepared", "I have to do that". */
      if (need && !wasGoal && (IDLE.test(body) || (!FIRM.test(t) && !dreamy.test(t) && !new RegExp(`^(?:${VERB})\\b`).test(body)))) { chat(part); continue; }
      if (limit != null) { add({ type: 'task', title: `${title.split(/ (?:before|by)\b/)[0]}, by ${sayTime(limit)}`, date: on && on.length === 10 ? on : day }); continue; }
      if (on && on.length === 10 && at) { add({ type: 'plan', title: kind && !NEED.test(t) ? activity(body, list, names).title : title, kind: kind || 'self', date: on, s: at.s, e: at.e }); continue; }
      /* A new time for something already in today's plan moves it. */
      const mineAt = today && at && ['lyft', 'trade', 'code', 'love'].includes(kind) && partAt(blocks.filter((b) => !b.st || b.st.s === 'snooze'), kind, at.s); if (mineAt) { add({ type: 'time', how: 'shift', block: mineAt.id, kind, title: mineAt.title, s: at.s, was: mineAt.start, ...(new RegExp(`${TIME} ?(?:to|until|till|-) ?${TIME}`).test(part) && { e: at.e }) }); continue; }
      if (today && at) { add({ type: 'plan', title, kind: kind || 'self', date: day, s: at.s, e: at.e }); continue; }
      /* His usual parts of the day are already in the plan. */
      if (/^(?:(?:go |start )?(?:drive|driving|trade|trading|code|coding|lyft|drive lyft|driving lyft|do lyft)|get up)$/i.test(title) && (/^get up/i.test(title) || blocksOn(on || soon).some((b) => b.kind === kind))) continue;
      const far = on && (on.length < 10 || on > addDays(day, 14)), dream = wasGoal || (/\b(?:want|wanna|hope|hoping|would like)\b/.test(t) && (!on || far));
      add(dream || (far && need && on.length < 10) ? { type: 'goal', title, date: on || '' } : far && !need ? { type: 'date', title, date: on } : now && !on ? { type: 'task', title, date: weekEnd(soon), week: true } : now && /this week/.test(t) ? { type: 'task', title, date: weekEnd(soon), week: true } : { type: 'task', title, date: on && on.length === 10 ? on : soon });
    }
  }
  /* What is already checked off stays that way without asking again, and a guessed time is never asked for. */
  const got = readChange(rest.join(' ; '), { min, names, blocks, did }), quiet = [];
  /* "drove from 5 to 9" at night means the morning, when that is when he drives. */
  for (const x of got.items) if (x.type === 'did' && !x.back && x.e != null && x.s >= 720 && !/\d ?[ap]m\b/.test(clean(raw))) { const over = (s, e) => blocks.some((b) => b.kind === x.kind && Math.min(b.end, e) - Math.max(b.start, s) >= (e - s) / 2); if (!over(x.s, x.e) && over(x.s - 720, x.e - 720)) { x.s -= 720; x.e -= 720; } }
  items.unshift(...got.items.filter((x) => {
    /* Sleep and "woke up" in passing change nothing on their own. */
    if ((x.type === 'done' && x.kind === 'sleep') || (x.type === 'stop' && !/\b(?:i'm done|(?:done|finished|stopped) (?:coding|driving|trading|working))\b/.test(clean(raw)))) return false;
    if (x.type === 'done' && !x.note && blocks.find((b) => b.id === x.block)?.st?.s === 'done') { quiet.push(x.title); return false; }
    if (x.type === 'did' && x.guess && x.e != null) { const b = blocks.find((y) => y.kind === x.kind && x.kind !== 'self' && !y.ask); if (!b) add({ type: 'note', title: x.title }); else if (b.st?.s !== 'done') add({ type: 'done', kind: b.kind, block: b.id, title: b.title }); return false; }
    return true;
  }));
  for (const x of items.filter((y) => y.type === 'skip' && !y.moved)) if (blocks.find((b) => b.id === x.block)?.st?.s === 'skip') x.type = 'keep', x.note = 'Already marked as not done';
  for (const t of got.left) if (!FEEL.some(([, re]) => re.test(t) && t.split(' ').length < 8)) chat(t);
  /* Anything passed over in silence is still shown, so he can see nothing was lost. */
  const used = (t) => got.left.some((l) => t.includes(l) || l.includes(t)) || readChange(t, { min, names, blocks, did }).items.length > 0 || readDay(t, { min, names }).stop;
  for (const t of rest) if (!used(t) && !FEEL.some(([, re]) => re.test(t))) chat(t);
  const uniq = (l) => [...new Set(l)].slice(0, 3).join('. ');
  if (!out.win) out.win = uniq(wins); if (!out.miss) out.miss = uniq(misses);
  if (/\bskip|keep/.test(items.map((x) => x.type).join(' ')) || misses.length) { const r = REASON.find(([, re]) => re.test(clean(raw))); if (r) out.why = r[0]; else if (out.busy) out.why = 'Kept working on something else'; }
  delete out.busy; out.talk = out.talk.filter((t) => t !== out.win && t !== out.miss && !misses.includes(t) && !wins.includes(t));
  return { items: keepLast(items), ...out };
}
