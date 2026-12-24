// Notifications through Firebase, for every app: queue during a change (cx.push), sent after it is saved.
import { kvGet, kvPut, later, metas, nowIso, parseJson, rows, unb64, unseal } from './lib.js';

/** After the change is saved: sends what was queued, while the phone already has its answer. */
export function flushPush(cx) {
  const q = cx.push.splice(0);
  if (cx.env.PUSH_LOG) cx.env.PUSH_LOG(q);
  if (q.length) later(cx, (async () => { for (const p of q) { try { await pushNow(cx, p.to, p.title, p.body, p.data); } catch (e) { console.warn('push: ' + e.message); } } })());
}
/** During testing PUSH_ONLY (employee ids, comma separated) limits who gets notifications. */
export async function pushNow(cx, empIds, title, body, data) {
  const only = String(cx.env.PUSH_ONLY || '').split(',').map(x => x.trim()).filter(Boolean);
  if (only.length) empIds = empIds.filter(id => only.includes(id));
  const none = { phones: 0, sent: 0 };
  if (!empIds.length) return none;
  const m = await metas(cx, 'PUSH_SA');
  if (!m.PUSH_SA) return none;
  const devices = await rows(cx, 'SELECT token FROM devices WHERE employee_id IN (SELECT value FROM json_each(?))', JSON.stringify(empIds));
  if (!devices.length) return none;
  const sa = JSON.parse(await unseal(cx, m.PUSH_SA)), at = await accessToken(cx, sa);
  const msg = {};
  Object.entries({ ...(data || {}), title, body: body || '' }).forEach(([k, v]) => { msg[k] = String(v); });
  let sent = 0;
  const dead = [];
  await Promise.all(devices.map(async d => {
    const r = await fetch('https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(sa.project_id) + '/messages:send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + at },
      body: JSON.stringify({ message: { token: d.token, data: msg, android: { priority: 'HIGH', ttl: '86400s' }, webpush: { headers: { Urgency: 'high', TTL: '86400' } } } }),
    });
    const txt = await r.text();
    if (r.status === 200) sent++;
    else if (r.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(txt)) dead.push(d.token);
    else console.warn('push ' + r.status + ': ' + txt.slice(0, 300));
  }));
  if (dead.length) await cx.db.prepare('DELETE FROM devices WHERE token IN (SELECT value FROM json_each(?))').bind(JSON.stringify(dead)).run();
  return { phones: devices.length, sent };
}
export async function accessToken(cx, sa, fresh) {
  const hit = fresh ? null : await kvGet(cx, 'push_at');
  if (hit) return hit;
  const web = u8 => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const enc = x => new TextEncoder().encode(x), now = Math.floor(Date.now() / 1000);
  const head = web(enc(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))) + '.' + web(enc(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })));
  let sig;
  try {
    const key = await crypto.subtle.importKey('pkcs8', unb64(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    sig = web(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc(head))));
  } catch { throw new Error('The private key in the service-account file could not be read. Generate a new key in Firebase and upload it again.'); }
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + sig }).toString() });
  const out = parseJson(await r.text(), {});
  if (!out.access_token) throw new Error('Google refused the service-account key (' + (out.error_description || out.error || r.status) + '). Generate a new key in Firebase and upload it again.');
  await kvPut(cx, 'push_at', out.access_token, 3000);
  return out.access_token;
}

/* ── Phones (one phone = one person: the newest login on a phone gets its notifications) ── */
export async function saveDevice(cx, employeeId, phone) {
  phone = String(phone || '').trim();
  if (!phone || phone.length > 4096) throw new Error('Bad push ID.');
  await cx.db.prepare('INSERT INTO devices (token, employee_id, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (token) DO UPDATE SET employee_id = ?2, updated_at = ?3').bind(phone, employeeId, nowIso()).run();
  return { ok: true };
}
export async function dropDevice(cx, phone) {
  await cx.db.prepare('DELETE FROM devices WHERE token = ?').bind(String(phone || '').trim()).run();
  return { ok: true };
}
