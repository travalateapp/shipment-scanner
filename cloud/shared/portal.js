// One sign-in for all apps: the page portals.travalate.workers.dev (apps/portals) opens each app already signed in.
//   1. Portals asks the app for a code for one of its people. It uses the app's `PortalLink`, which only our own Workers can reach
//      (a service binding with that entrypoint): no link on the internet leads there, so no secret is needed.
//   2. The browser opens https://<app>/portal?code=… . The code works once and for one minute.
//   3. The app makes one of its own normal logins, puts it where its page keeps it, and opens the page.
// A login is marked with a tag, "<person>-<portal login>", so that Portals can end it again: at sign-out, or when the access is taken away.
import { sha256, uuid } from './lib.js';
import { rightsLink } from './rights/table.js';

export const CODE = /^[0-9a-f]{64}$/, TAG = /^[0-9a-f]{12}(-[0-9a-f]{12})?$/;
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const head = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Origin-Agent-Cluster': '?1', 'Content-Security-Policy': 'frame-ancestors https://portals.travalate.workers.dev' };
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/** Puts the login into the browser and opens the app. keep = { local: { key: text or null = remove }, tab: { … } } */
export function openPage(keep) {
  const data = JSON.stringify(keep).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Opening…</title><p style="font:16px system-ui;padding:24px">Opening…</p><script>
(function (k) { try { [[localStorage, k.local], [sessionStorage, k.tab]].forEach(function (x) { Object.keys(x[1] || {}).forEach(function (n) { if (x[1][n] === null) x[0].removeItem(n); else x[0].setItem(n, x[1][n]); }); }); } catch (e) { /* no storage: the app shows its own sign-in */ } location.replace('/'); })(${data});
</script>`, { headers: head });
}
export const failPage = message => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Not opened</title><div style="font:16px/1.5 system-ui;max-width:420px;margin:15vh auto;padding:0 24px"><h1 style="font-size:22px">The app was not opened</h1><p>${esc(message)}</p><p><a href="https://portals.travalate.workers.dev/" target="_top">Back to Portals</a></p></div>`, { status: 400, headers: head });
export const USED = 'This link was already used or is too old. Go back to Portals and press the app again.';

/** Questions from Portals: POST /list, /open { id, tag }, /close { tag }. */
export async function answerLink(request, ask) {
  try {
    const step = new URL(request.url).pathname.slice(1), b = await request.json();
    if ((step === 'open' || step === 'close') && !TAG.test(String(b.tag))) throw new Error('Bad request.');
    return Response.json({ ok: true, result: (await ask(step, b)) ?? null });
  } catch (e) { return Response.json({ ok: false, error: String((e && e.message) || e) }); }
}

/* ── Apps with their own tables (TravalBook, Cash Book) ──
   portal: { list(cx) → [{ id, name, role }], login(cx, id, token) → keep; the row goes into `sessions`, person(token) = its column } */
export async function tableLink(cx, app, step, b) {
  const p = app.portal;
  if (step === 'list') return p.list(cx);
  if (step === 'open') {
    if (!(await p.list(cx)).some(x => x.id === String(b.id))) throw new Error('This login is no longer active in ' + app.name + '.');
    const code = newCode();
    await cx.db.prepare('INSERT INTO kv (key, value, exp) VALUES (?, ?, ?)').bind('portal_' + (await sha256(code)), JSON.stringify({ id: String(b.id), tag: b.tag }), Date.now() + 60000).run();
    return { code };
  }
  if (step === 'close') { await cx.db.prepare("DELETE FROM sessions WHERE token LIKE ?").bind('portal-' + b.tag + '-%').run(); return true; }
  if (step === 'check' && p.check) return p.check(cx, b);
  if (app.rights && /^(r|setR)ights$/.test(step)) return rightsLink(cx, app, step, b);
  throw new Error('Unknown step.');
}
export async function tableOpen(cx, app, code) {
  if (!CODE.test(code)) return failPage(USED);
  const r = (await cx.db.prepare('DELETE FROM kv WHERE key = ? AND exp > ? RETURNING value').bind('portal_' + (await sha256(code)), Date.now()).all()).results[0];
  if (!r) return failPage(USED);
  const { id, tag } = JSON.parse(r.value);
  return openPage(await app.portal.login(cx, id, 'portal-' + tag + '-' + uuid()));
}
