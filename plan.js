/* Schedule logic. Pure functions, no browser or server APIs: the app and the
   alarm sender (supabase/functions/routine-push) both use this exact file. */

export const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const toHM = (n) => { n = ((n % 1440) + 1440) % 1440; return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); };

/* Date and minute-of-day in a named time zone. */
export function localNow(tz, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
export const addDays = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const weekday = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

/* What kind of day is it? The day's own switches win over the weekly pattern. */
export function dayFacts(day, settings, dayDoc = {}) {
  const dow = weekday(day);
  const pick = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
  const f = {
    ph: settings.mode === 'ph',
    night: pick(dayDoc.night, false),
    bro: pick(dayDoc.bro, (settings.broDays || []).includes(dow)),
    market: pick(dayDoc.market, dow >= 1 && dow <= 5 && !(settings.marketHolidays || []).includes(day)),
  };
  f.type = f.ph ? 'ph' : f.night ? (f.bro ? 'night-work' : 'night-off') : `${f.bro ? 'work' : 'off'}-${f.market ? 'trade' : 'notrade'}`;
  return f;
}

/* The day's blocks, sorted, with start/end minutes and check-in status. */
export function planFor(day, settings, templates, dayDoc = {}) {
  const facts = dayFacts(day, settings, dayDoc);
  const own = dayDoc.blocks && dayDoc.blocksType === facts.type ? dayDoc.blocks : null;
  const base = own || (templates[facts.type] && templates[facts.type].blocks) || [];
  const pickup = dayDoc.pickup || settings.pickup;
  const pk = base.find((b) => b.id === 'pickup' && !b.del);
  const shift = pk && pickup ? toMin(pickup) - (settings.driveMins || 0) - toMin(pk.t) : 0;
  const status = dayDoc.status || {};
  const blocks = base.filter((b) => !b.del).map((b) => {
    const move = b.id === 'pickup' || b.after === 'pickup' ? shift : 0;
    const start = toMin(b.t) + move;
    let end = toMin(b.e) + move;
    if (end < start) end += 1440;
    return { ...b, start, end, st: status[b.id] || null };
  }).sort((a, b) => a.start - b.start);
  return { day, facts, blocks };
}

/* The block to act on now: the one running, else the next one. */
export function currentBlock(plan, min) {
  const open = (b) => !b.st || b.st.s === 'start' || b.st.s === 'snooze';
  const running = plan.blocks.filter((b) => b.start <= min && min < b.end && open(b));
  if (running.length) return { block: running[running.length - 1], when: 'now' };
  const next = plan.blocks.find((b) => b.start > min && open(b));
  return next ? { block: next, when: 'next' } : null;
}

/* Minutes after the start at which each alarm level pings until he checks in. */
export const LEVELS = {
  wake: [0, 2, 4, 6, 8, 10, 13, 16, 20, 25, 30],
  nag: [0, 5, 10, 20],
  once: [0],
  off: [],
};

/* Pings due at this minute. `grace` covers a sender that runs a little late. */
export function duePings(plan, min, grace = 2) {
  const out = [];
  const hit = (at) => min >= at && min < at + grace;
  for (const b of plan.blocks) {
    const s = b.st && b.st.s;
    if (s === 'done' || s === 'skip') continue;
    if (s === 'start') {
      if (b.log && hit(b.end)) out.push({ id: b.id, tag: `${b.id}:end`, title: `${b.title}: time is up`, body: 'Check out and log what you made.', level: 'once' });
      continue;
    }
    const from = s === 'snooze' ? b.st.until : b.start;
    (LEVELS[b.alarm || 'once'] || []).forEach((o, i) => {
      if (hit(from + o)) out.push({ id: b.id, tag: `${b.id}:${from}:${i}`, title: b.title, body: b.say || b.note || '', level: b.alarm || 'once', repeat: i });
    });
  }
  return out;
}

/* Done / counted so far. Only blocks that have ended or been answered count. */
export function score(plan, min) {
  const counted = plan.blocks.filter((b) => !b.optional && ((b.st && (b.st.s === 'done' || b.st.s === 'skip')) || b.end <= min));
  return { done: counted.filter((b) => b.st && b.st.s === 'done').length, of: counted.length };
}
export function sleepBefore(plan, nextPlan) {
  const bed = plan.blocks.find((b) => b.kind === 'sleep');
  const wake = nextPlan && nextPlan.blocks.find((b) => b.alarm === 'wake');
  return bed && wake ? wake.start + 1440 - bed.start : null;
}

/* Money for a set of ledger entries. */
export function totals(entries) {
  const t = { lyft: 0, hours: 0, gas: 0, miles: 0, points: 0, compound: 0, personal: 0, other: 0 };
  for (const e of entries) {
    if (e.del) continue;
    if (e.kind === 'lyft') { t.lyft += +e.amount || 0; t.hours += +e.hours || 0; }
    else if (e.kind === 'gas') { t.gas += +e.amount || 0; t.miles += +e.miles || 0; }
    else if (e.kind === 'compound') { t.points += +e.points || 0; t.compound += +e.amount || 0; }
    else if (e.kind === 'personal') t.personal += +e.amount || 0;
    else t.other += +e.amount || 0;
  }
  t.net = t.lyft - t.gas;
  return t;
}

/* Two devices edited the same record: keep both sides' changes, local wins a tie. */
export function merge(remote, local) {
  if (Array.isArray(remote) && Array.isArray(local)) {
    if (![...remote, ...local].every((x) => x && typeof x === 'object' && x.id)) return local;
    const mine = new Map(local.map((x) => [x.id, x]));
    const seen = new Set(remote.map((x) => x.id));
    return [...remote.map((x) => (mine.has(x.id) ? merge(x, mine.get(x.id)) : x)), ...local.filter((x) => !seen.has(x.id))];
  }
  if (remote && local && typeof remote === 'object' && typeof local === 'object' && !Array.isArray(remote) && !Array.isArray(local)) {
    const out = { ...remote };
    for (const k of Object.keys(local)) out[k] = k in remote ? merge(remote[k], local[k]) : local[k];
    return out;
  }
  return local;
}
