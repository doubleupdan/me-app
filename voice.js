/* Listening. The browser hands words over late, so nothing here throws away what is still on its way. */
const WAIT = 5000;
let live = null, closing = 0; /* only one box listens at a time */
export const listening = () => Boolean(live) || closing > 0;

export function listener({ Hear, get, put, here = () => true, say = () => {}, show = () => {}, local = () => false, phrases = () => [], wait = WAIT }) {
  let r = null, on = false, quiet = 0, ending = null, plain = false;
  const self = { stop, go, finish, isOn: () => on };
  const off = () => { on = false; if (live === self) live = null; show(false); };
  function listen() {
    const mine = r = new Hear(), base = get().trim(), fast = local() && !plain; let heard = false;
    mine.lang = 'en-US'; mine.continuous = true; mine.interimResults = true;
    if (fast) { mine.processLocally = true; try { mine.phrases = phrases(); } catch { /* names are a bonus */ } }
    mine.onaudiostart = () => { if (r === mine && on) say('Listening. Go ahead, pauses are fine.'); };
    mine.onresult = (e) => { if (mine.drop || !here()) return; heard = true; quiet = 0; put([base, [...e.results].map((x) => x[0].transcript.trim()).join(' ')].filter(Boolean).join(' ')); };
    mine.onerror = (e) => {
      if (r !== mine || e.error === 'aborted' || e.error === 'no-speech') return;
      /* The on-device voice could not do it: go on with the normal one. */
      if (fast && e.error !== 'not-allowed' && e.error !== 'audio-capture') { plain = true; quiet = 0; return; }
      r = null; off(); say(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'The microphone is blocked. Allow it for Mii in the browser, or type it.' : 'Voice did not work just now. Tap Talk to try again, or type it.');
    };
    /* The browser stops by itself after a pause, so start again until he taps Stop. */
    mine.onend = () => {
      if (r !== mine) return; r = null;
      if (on && here() && (heard || (fast && plain) || ++quiet < 4)) { say('One second…'); try { listen(); return; } catch { /* falls through */ } }
      off(); say('I stopped listening because it was quiet. Tap Talk to go on.');
    };
    mine.start();
  }
  /* Stop talking, but keep the words still being worked out. `drop` means he took over by typing. */
  function stop(drop) {
    const x = r; r = null; const was = on; off();
    if (x) {
      if (drop === true) { x.drop = true; ending = null; }
      else {
        say('Catching your last words…');
        closing++;
        const p = ending = new Promise((ok) => { let over = false; const end = () => { if (over) return; over = true; closing--; clearTimeout(t); x.drop = true; if (ending === p) { ending = null; if (!on) say('Got it.'); } ok(); }, t = setTimeout(end, wait); x.onend = end; });
      }
      x.stop();
    } else if (was) say('');
    return ending || Promise.resolve();
  }
  function finish() { return on ? stop() : ending || Promise.resolve(); }
  async function go() {
    if (on) return;
    if (live && live !== self) live.stop();
    on = true; live = self; quiet = 0; show(true); say('Starting the microphone…');
    if (ending) { await ending; if (!on || live !== self) return; }
    try { listen(); } catch { r = null; off(); say('Voice did not start. Tap Talk to try again, or type it.'); }
  }
  return self;
}

/* Voice that runs on this computer, once downloaded. Chosen by him, per device. */
const KEY = 'mii-fast-voice', ASK = { langs: ['en-US'], processLocally: true };
export const fastOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setFast = (yes) => localStorage.setItem(KEY, yes ? '1' : '0');
export const fastState = async (Hear) => { try { return typeof Hear?.available === 'function' ? await Hear.available(ASK) : 'unavailable'; } catch { return 'unavailable'; } };
export const getFast = async (Hear) => { try { return await Hear.install(ASK); } catch { return false; } };
