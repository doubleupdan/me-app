/* Data: works offline from this device's copy, syncs one row per key. */
import { CONFIG } from './config.js';
import { merge } from './plan.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
export const client = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'maghbu-daily-auth' },
});
export const state = { session: null, preview: false, online: navigator.onLine, syncing: false, error: '' };

const P = () => (state.preview ? 'mgp:' : 'mg:');
const cache = new Map();
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const tell = () => listeners.forEach((fn) => fn());

function load(key) {
  if (!cache.has(key)) {
    let r = null;
    try { r = JSON.parse(localStorage.getItem(P() + key)); } catch { /* unreadable copy: fetch again */ }
    cache.set(key, r || { value: null, rev: '', dirty: false });
  }
  return cache.get(key);
}
function save(key, rec) { cache.set(key, rec); localStorage.setItem(P() + key, JSON.stringify(rec)); }

export const get = (key, fallback) => load(key).value ?? fallback;
export function update(key, fallback, fn) {
  const rec = load(key);
  const next = structuredClone(rec.value ?? fallback);
  fn(next);
  save(key, { ...rec, value: next, dirty: true });
  tell();
  sync();
}

let running = null, again = false;
export function sync() {
  if (state.preview || !state.session) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    state.syncing = true;
    try {
      const since = localStorage.getItem('mg:~since') || '1970-01-01T00:00:00Z';
      const { data, error } = await client.from('app_state').select('key,value,updated_at').gt('updated_at', since).order('updated_at').limit(1000);
      if (error) throw error;
      let last = since;
      for (const row of data) {
        const rec = load(row.key);
        last = row.updated_at;
        if (rec.rev === row.updated_at) continue;
        save(row.key, { value: rec.dirty && rec.value ? merge(row.value, rec.value) : row.value, rev: row.updated_at, dirty: rec.dirty });
      }
      localStorage.setItem('mg:~since', last);
      const keys = Object.keys(localStorage).filter((k) => k.startsWith('mg:') && !k.startsWith('mg:~')).map((k) => k.slice(3)).filter((k) => load(k).dirty);
      for (const key of keys) {
        const sent = JSON.stringify(load(key).value);
        const { data: row, error: e } = await client.from('app_state').upsert({ user_id: state.session.user.id, key, value: load(key).value }).select('updated_at').single();
        if (e) throw e;
        const now = load(key);
        save(key, { ...now, rev: row.updated_at, dirty: JSON.stringify(now.value) !== sent });
      }
      state.error = '';
    } catch (e) {
      state.error = navigator.onLine ? (e.message || String(e)) : '';
    }
    state.syncing = false; running = null; tell();
    if (again) { again = false; sync(); }
  })();
  return running;
}

export async function start() {
  const { data } = await client.auth.getSession();
  state.session = data.session;
  client.auth.onAuthStateChange((_e, s) => { state.session = s; });
  if (state.session) await Promise.race([sync(), new Promise((r) => setTimeout(r, load('settings').value ? 0 : 8000))]);
  setInterval(sync, 60000);
  addEventListener('online', () => { state.online = true; sync(); });
  addEventListener('offline', () => { state.online = false; tell(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
export async function signIn(email, password) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  state.session = data.session;
  await sync();
}
export async function signOut() {
  await sync();
  if (Object.keys(localStorage).some((k) => k.startsWith('mg:') && !k.startsWith('mg:~') && load(k.slice(3)).dirty)) throw new Error('Some changes are not saved online yet. Connect to the internet, then sign out.');
  await client.auth.signOut();
  Object.keys(localStorage).filter((k) => k.startsWith('mg:')).forEach((k) => localStorage.removeItem(k));
  cache.clear(); state.session = null; tell();
}

/* On this computer only: look at the app without signing in. */
export const canPreview = LOCAL;
export async function startPreview() {
  const seed = await (await fetch('/private/seed.json')).json();
  state.preview = true; cache.clear();
  for (const [k, v] of Object.entries(seed)) if (!load(k).value) save(k, { value: v, rev: '', dirty: false });
  tell();
}

/* Existing Maghbu tables */
export async function readTable(name, build) {
  if (!state.session) return [];
  const { data, error } = await build(client.from(name));
  if (error) throw error;
  return data;
}
export async function chat(message) {
  const { data } = await client.auth.getSession();
  if (!data.session) throw new Error('Sign in first.');
  const res = await fetch(CONFIG.chatUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
    body: JSON.stringify({ message }), signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) throw new Error(res.status === 401 ? 'Sign out and back in, then try again.' : `Maghbu did not answer (error ${res.status}).`);
  const out = await res.json();
  if (!out.reply) throw new Error('Maghbu sent an empty answer.');
  return out.reply;
}

/* Bank feed. The app only ever sees accounts and transactions, and keeps no copy of them on the device. */
export async function readBank(from) {
  const [status] = await readTable('bank_status', (q) => q.select('connected_at,synced_at,messages'));
  if (!status) return { on: false, accounts: [], tx: [] };
  const accounts = await readTable('bank_accounts', (q) => q.select('id,bank,name,currency,balance,balance_at').order('bank').order('name')), tx = [];
  for (let i = 0; ; i += 1000) {
    const page = await readTable('bank_tx', (q) => q.select('id,account_id,day,amount,description').gte('day', from).order('day', { ascending: false }).order('id').range(i, i + 999));
    tx.push(...page); if (page.length < 1000) break;
  }
  return { on: true, ...status, accounts, tx };
}
export async function bankDo(action, token) {
  const { data } = await client.auth.getSession();
  if (!data.session) throw new Error('Sign in first.');
  const res = await fetch(CONFIG.supabaseUrl + '/functions/v1/bank-sync', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
    body: JSON.stringify({ action, token }), signal: AbortSignal.timeout(120000),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || 'The bank update did not work. Try again in a few minutes.');
  return out;
}

/* Phone and computer notifications */
export const pushState = () => (!('PushManager' in window) || !('serviceWorker' in navigator) ? 'unsupported' : Notification.permission);
export const needsHomeScreen = () => /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
/* Phones can drop a registration quietly, so renew it on every open. */
export async function renewPush() { if (state.session && !state.preview && pushState() === 'granted') { try { await enablePush(); } catch (e) { console.warn('alarm registration', e.message); } } }
export async function enablePush() {
  if (!CONFIG.vapidPublicKey) throw new Error('Notifications turn on once the app is online.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for this app in your phone or browser settings.');
  const reg = await navigator.serviceWorker.ready;
  const raw = atob(CONFIG.vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/'));
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
  const j = sub.toJSON();
  const { error } = await client.from('push_subscriptions').upsert({ endpoint: j.endpoint, user_id: state.session.user.id, p256dh: j.keys.p256dh, auth: j.keys.auth, device: navigator.userAgent.slice(0, 200) });
  if (error) throw error;
}
/* Shown right after alarms are switched on, so he sees and hears one without waiting. */
export async function testPush() { const reg = await navigator.serviceWorker.ready; await reg.showNotification('Alarms are on', { body: 'This is a test from Mii. Your reminders will look like this.', tag: 'mii-test', icon: 'icons/icon-192.png', badge: 'icons/badge.png' }); }
