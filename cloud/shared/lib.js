// Shared plumbing: database access, the write check, time, hashing, short-lived values.

export const uuid = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();
export const parseJson = (s, fallback) => {
  if (s === '' || s === null || s === undefined) return fallback;
  try { const v = JSON.parse(s); return v === null ? fallback : v; } catch { return fallback; }
};
export const parseArray = s => { const v = parseJson(s, []); return Array.isArray(v) ? v : []; };
export const uniq = a => a.filter((x, i) => a.indexOf(x) === i);

/* ── One request ── */
export function context(env, exec) {
  return { env, db: env.DB, exec, memo: {}, stmts: null, push: [], rid: '', seq: null, taskVer: false };
}
/** Work that may finish after the answer was sent (pushes, clean-up). */
export function later(cx, promise) {
  const p = Promise.resolve(promise).catch(e => console.warn('later: ' + (e && e.message)));
  if (cx.exec && cx.exec.waitUntil) cx.exec.waitUntil(p);
  return p;
}

/* ── Database ── */
export const rows = async (cx, sql, ...args) => (await cx.db.prepare(sql).bind(...args).all()).results;
export const row = async (cx, sql, ...args) => (await rows(cx, sql, ...args))[0] || null;
/** Queues a change. It is saved, together with every other change of this write(), when write() ends. */
export function change(cx, sql, ...args) {
  if (!cx.stmts) throw new Error('change() outside write()');
  cx.stmts.push(cx.db.prepare(sql).bind(...args));
}
export const setMeta = (cx, key, value) => change(cx, 'INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2', key, String(value));
export const dropMeta = (cx, key) => change(cx, 'DELETE FROM meta WHERE key = ?', key);
export async function metas(cx, ...keys) {
  const out = {};
  (await rows(cx, 'SELECT key, value FROM meta WHERE key IN (SELECT value FROM json_each(?))', JSON.stringify(keys))).forEach(r => { out[r.key] = r.value; });
  return out;
}

/**
 * Takes the place of the script lock. fn reads what it needs and queues changes; they are then saved in one
 * all-or-nothing batch. The first statement checks that nobody else saved anything since fn started reading.
 * If somebody did, nothing is saved and fn runs again on the fresh data, so two people never overwrite each other.
 */
export async function write(cx, fn) {
  const pushed = cx.push.length;
  for (let attempt = 0; attempt < 8; attempt++) {
    cx.memo = {}; cx.stmts = []; cx.push.length = pushed; cx.taskVer = false;
    const m = await metas(cx, 'wver', 'chat_seq');
    const seq0 = Number(m.chat_seq) || 0;
    cx.seq = seq0;
    let out, stmts;
    try { out = await fn(); } finally { stmts = cx.stmts; cx.stmts = null; }
    if (cx.seq !== seq0) stmts.push(cx.db.prepare("UPDATE meta SET value = ? WHERE key = 'chat_seq'").bind(String(cx.seq)));
    if (cx.taskVer) stmts.push(cx.db.prepare("UPDATE meta SET value = ? WHERE key = 'task_ver'").bind(String(Date.now())));
    if (!stmts.length) return out;
    // A wrong version makes the value NULL, which the table refuses: the whole batch is then undone.
    const check = cx.db.prepare("UPDATE meta SET value = CASE WHEN value = ?1 THEN ?2 ELSE NULL END WHERE key = 'wver'").bind(m.wver, String(Number(m.wver) + 1));
    const batch = [check];
    if (cx.rid) batch.push(cx.db.prepare('INSERT INTO rids (rid, at) VALUES (?, ?)').bind(cx.rid, Date.now()));
    try {
      await cx.db.batch(batch.concat(stmts));
      cx.savedRid = cx.savedRid || cx.rid; cx.rid = ''; cx.memo = {};
      return out;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/meta\.value/.test(msg)) { await new Promise(r => setTimeout(r, 15 + Math.random() * 60 * (attempt + 1))); continue; }
      if (/rids\.rid/.test(msg)) throw new SameRequest();
      throw e;
    }
  }
  throw new Error('The app is busy right now — please try again in a few seconds.');
}
/** The same tap was already saved by an earlier try of this request. */
export class SameRequest extends Error {}
/** The next change number. Only inside write(). */
export const nextSeq = cx => ++cx.seq;
export const taskChanged = cx => { cx.taskVer = true; };

/* ── Values that expire (was the script cache) ── */
export async function kvGet(cx, key) {
  const r = await row(cx, 'SELECT value FROM kv WHERE key = ? AND exp > ?', key, Date.now());
  return r ? r.value : null;
}
export const kvPut = (cx, key, value, seconds) =>
  cx.db.prepare('INSERT INTO kv (key, value, exp) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET value = ?2, exp = ?3').bind(key, String(value), Date.now() + seconds * 1000).run();
export const kvDel = (cx, key) => cx.db.prepare('DELETE FROM kv WHERE key = ?').bind(key).run();
/** Counts a wrong try; true when the limit was already reached. */
export const tooMany = async (cx, key, max) => (Number(await kvGet(cx, key)) || 0) >= max;
export const countTry = (cx, key, seconds) => cx.db.prepare(
  `INSERT INTO kv (key, value, exp) VALUES (?1, '1', ?2) ON CONFLICT (key) DO UPDATE SET
     value = CASE WHEN exp > ?3 THEN CAST(CAST(value AS INTEGER) + 1 AS TEXT) ELSE '1' END, exp = ?2`).bind(key, Date.now() + seconds * 1000, Date.now()).run();

/* ── Time (India time, not the server's UTC) ── */
const fmts = {};
export function localTime(cx, date = new Date()) {
  const tz = cx.env.TIMEZONE || 'Asia/Kolkata';
  const f = fmts[tz] || (fmts[tz] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }));
  const p = {}; f.formatToParts(date).forEach(x => { p[x.type] = x.value; });
  return { date: p.year + '-' + p.month + '-' + p.day, hour: Number(p.hour) };
}
export const today = cx => localTime(cx).date;
export const daysAgo = (cx, n) => localTime(cx, new Date(Date.now() - n * 864e5)).date;

/* ── Hashing: the same as the Apps Script version, so today's passwords keep working ── */
export async function sha256(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(d, b => b.toString(16).padStart(2, '0')).join('');
}
export const hashPassword = (password, salt) => sha256(String(password) + String(salt));
export async function sameSecret(a, b) { return (await sha256('s' + a)) === (await sha256('s' + b)); }

/* ── Keys kept in the database are encrypted with the Worker secret SETTINGS_KEY ── */
const b64 = u8 => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function aesKey(cx) {
  if (!cx.env.SETTINGS_KEY || String(cx.env.SETTINGS_KEY).length < 16) throw new Error('The server secret SETTINGS_KEY is not set yet (see README, step 4).');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cx.env.SETTINGS_KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(cx, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64(iv) + '.' + b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(cx), new TextEncoder().encode(text))));
}
export async function unseal(cx, sealed) {
  if (!sealed) return '';
  const [iv, data] = sealed.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(cx), unb64(data)));
}
