/* Sound and bedside mode. A real <audio> element is used because phones mute
   other kinds of web sound with the ringer switch. */
let el = null, lock = null, ringing = false;

function wav() {
  const rate = 8000, secs = 2, n = rate * secs, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate, step = Math.floor(t / 0.16), on = step % 6 < 4;
    const f = [659, 784, 988, 1319][step % 6] || 0, p = (t % 0.16) / 0.16;
    v.setInt16(44 + i * 2, on ? Math.sin(2 * Math.PI * f * t) * 30000 * Math.min(1, p * 12) * (1 - p * 0.55) : 0, true);
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
/* Must run inside a tap: afterwards the phone lets the alarm sound by itself. */
export function arm() {
  if (el) return;
  el = new Audio(wav()); el.loop = true; el.muted = true;
  el.play().then(() => { if (!ringing) el.pause(); }).catch(() => { el = null; });
}
export function ring() {
  ringing = true;
  if (!el) return false;
  el.muted = false; el.currentTime = 0; el.play().catch(() => {});
  navigator.vibrate?.([500, 200, 500, 200, 500]);
  return true;
}
export function hush() { ringing = false; if (el) { el.pause(); el.muted = true; } }
export async function keepAwake(on) {
  try {
    if (on && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
    if (!on && lock) { await lock.release(); lock = null; }
    return Boolean(lock);
  } catch { return false; }
}
