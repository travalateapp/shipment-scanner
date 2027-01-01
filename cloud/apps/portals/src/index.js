// Portals: one sign-in for all the Travalate apps. Each person sees only the apps that Pramil gave them, as blocks; a block opens the app
// in a new tab, already signed in as that person, with the rights they have in that app. How the apps are opened: shared/portal.js.
import { context, countTry, kvDel, later, nowIso, parseArray, parseJson, row, rows, sha256, tooMany } from '../../../shared/lib.js';
import { failPage, newCode } from '../../../shared/portal.js';
import CATS from '../../../shared/rights/apps.js';
import { clean } from '../../../shared/rights/engine.js';
import JOBS from '../../../shared/rights/jobs.js';
import { together } from './match.js';

/** login: false = the app has no names of its own. owner: true = Pramil always has it, and only he can give it to others (STAFF) or take it away. */
export const APPS = [
  { id: 'travalbook', name: 'TravalBook', what: 'Tasks, chat and SOPs' }, { id: 'inventory', name: 'Inventory', what: 'Stock in and out' },
  { id: 'shipment', name: 'Shipment Manager', what: 'Shipments, GRN and debit notes' }, { id: 'planner', name: 'Planner', what: 'Blinkit, Swiggy and Zepto plans' },
  { id: 'production', name: 'Production', what: 'Karigars, machines and material' }, { id: 'attendance', name: 'Attendance', what: 'Check-in, leave and salary' },
  { id: 'po', name: 'Purchase Orders', what: 'POs and vendors', login: false }, { id: 'cashbook', name: 'Cash Book', what: 'Cash in and cash out' },
  { id: 'control', name: 'Control Room', what: 'Morning list, profit and ads', login: 'owner', owner: true },
];
const STAFF = 'staff', DAY = 864e5, STAY = 30 * DAY, COOKIE = '__Host-portals', hex = n => newCode().slice(0, n), WITH_LOGIN = APPS.filter(a => a.login !== false), OPEN = APPS.filter(a => !a.owner), GIVEN = WITH_LOGIN.filter(a => !a.owner);
const appOf = id => APPS.find(a => a.id === id);
class Out extends Error {}

/** One question to an app of ours. */
async function ask(cx, app, step, b = {}) {
  let j; try { j = await (await cx.env[app.toUpperCase()].fetch('https://link/' + step, { method: 'POST', body: JSON.stringify(b), signal: AbortSignal.timeout(20000) })).json(); } catch (e) { console.error(app + ' ' + step + ': ' + e.message); throw new Error((appOf(app) || {}).name + ' does not answer right now. Please try again in a minute.'); }
  if (!j.ok) throw new Error(j.error); return j.result;
}
/** Ends the logins that Portals made in the apps. Gives the names of the apps that could not be reached. */
const close = async (cx, tag, apps = WITH_LOGIN.map(a => a.id)) => (await Promise.all(apps.filter(a => appOf(a) && appOf(a).login !== false).map(a => ask(cx, a, 'close', { tag }).then(() => '', () => appOf(a).name)))).filter(Boolean);

/* ── Passwords ── */
async function fingerprint(cx, password, salt) {
  const pepper = String(cx.env.SETTINGS_KEY || ''); if (pepper.length < 32) throw new Error('Portals is not set up completely yet (SETTINGS_KEY).');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(await sha256(pepper + ':' + password)), 'PBKDF2', false, ['deriveBits']);
  return Array.from(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 20000 }, key, 256)), b => b.toString(16).padStart(2, '0')).join('');
}
const goodPassword = p => { p = String(p || ''); if (p.length < 6) throw new Error('The password needs at least 6 characters.'); if (p.length > 200) throw new Error('This password is too long.'); return p; };
const goodUser = u => { u = String(u || '').trim().toLowerCase(); if (!/^[a-z0-9][a-z0-9._-]{1,29}$/.test(u)) throw new Error('User ID: 2 to 30 small letters or digits, no spaces.'); return u; };

/* ── Who is asking ── */
const cookieOf = q => (new RegExp('(?:^|;\\s*)' + COOKIE + '=([0-9a-f]{64})(?:;|$)').exec(q.headers.get('Cookie') || '') || [])[1] || '';
const cookie = (v, age) => `${COOKIE}=${v}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
async function who(cx) {
  if (cx.me !== undefined) return cx.me; cx.me = null; if (!cx.cookie) return null;
  const id = await sha256(cx.cookie), r = await row(cx, 'SELECT p.*, s.id AS s_id, s.sid, s.until FROM sessions s JOIN people p ON p.id = s.person WHERE s.id = ?', id);
  if (!r || !r.active || r.until < Date.now()) return null;
  if (r.until < Date.now() + STAY - DAY) { await cx.db.prepare('UPDATE sessions SET until = ? WHERE id = ?').bind(Date.now() + STAY, id).run(); cx.set = cookie(cx.cookie, STAY / 1000); }
  return (cx.me = { ...r, access: accessOf(r), blocks: parseArray(r.blocks) });
}
/** The apps with owner: true: Pramil's own access follows from people.owner; for everybody else only STAFF counts, which cleanAccess lets only Pramil give. */
const accessOf = r => { const a = parseJson(r.access, {}); for (const x of APPS) if (x.owner) { if (r.owner) a[x.id] = x.login; else if (a[x.id] !== STAFF) delete a[x.id]; } return a; };
const signedIn = async cx => { const p = await who(cx); if (!p) throw new Out('Please sign in again.'); return p; };
const admin = async cx => { const p = await signedIn(cx); if (!p.admin) throw new Error('Only an admin can do this.'); return p; };
async function start(cx, id) {
  const c = newCode(); await cx.db.batch([cx.db.prepare('DELETE FROM sessions WHERE until < ?').bind(Date.now()), cx.db.prepare('INSERT INTO sessions (id, sid, person, until) VALUES (?, ?, ?, ?)').bind(await sha256(c), hex(12), id, Date.now() + STAY)]);
  cx.set = cookie(c, STAY / 1000); cx.cookie = c; cx.me = undefined;
}
const links = cx => rows(cx, 'SELECT id, name, url FROM links ORDER BY created_at, id');
/** The blocks of this person, in the order they chose; new ones come last. */
async function mine(cx, p) {
  const all = [...APPS.map(({ id, name, what }) => ({ id, name, what })), ...(await links(cx)).map(l => ({ id: 'link:' + l.id, name: l.name, what: new URL(l.url).hostname, link: true }))].filter(a => p.access[a.id]);
  const at = x => { const i = p.blocks.indexOf(x.id); return i < 0 ? 1e6 : i; }; return all.sort((a, b) => at(a) - at(b));
}
const home = async cx => { const p = await who(cx); if (!p) return { signedIn: false, setup: !(await row(cx, 'SELECT 1 AS x FROM people LIMIT 1')) }; return { signedIn: true, name: p.name, user: p.user, admin: !!p.admin, apps: await mine(cx, p) }; };

/* ── Admin ── */
const personOut = r => ({ id: r.id, name: r.name, user: r.user, admin: !!r.admin, owner: !!r.owner, active: !!r.active, access: accessOf(r) });
const everyone = async cx => (await rows(cx, 'SELECT * FROM people ORDER BY name COLLATE NOCASE')).map(personOut);
/** The logins of all apps. One that does not answer is named, the others still come. */
async function lists(cx) {
  const out = {}, away = []; await Promise.all(GIVEN.map(async a => { try { out[a.id] = await ask(cx, a.id, 'list'); } catch { away.push(a.name); } }));
  return { logins: Object.fromEntries(GIVEN.filter(a => out[a.id]).map(a => [a.id, out[a.id]])), away };
}
async function cleanAccess(cx, access, before, me, forOwner) {
  const own = (await links(cx)).map(l => 'link:' + l.id), out = {};
  for (const [k, v] of Object.entries(access && typeof access === 'object' ? access : {})) { if (!v) continue; const a = appOf(k); if (a && a.owner) { if (me.owner && !forOwner) out[k] = STAFF; continue; } if (a ? a.login === false : own.includes(k)) out[k] = '1'; else if (a) out[k] = String(v).slice(0, 200); else if (before[k]) continue; else throw new Error('Unknown app.'); }
  if (!me.owner) for (const a of APPS) if (a.owner && before[a.id] === STAFF) out[a.id] = STAFF; // another admin saves this person: it stays as Pramil set it
  return out;
}
const api = {
  home,
  async login(cx, user, password) {
    user = String(user || '').trim().toLowerCase().slice(0, 60); const u = 'fail_u_' + user, n = 'fail_i_' + cx.ip;
    if (await tooMany(cx, u, 8) || await tooMany(cx, n, 40)) throw new Error('Too many wrong passwords. Please try again in 15 minutes.');
    const p = await row(cx, 'SELECT id, hash, salt, active FROM people WHERE user = ?', user), h = await fingerprint(cx, String(password || '').slice(0, 200), p ? p.salt : 'nobody');
    if (!p || h !== p.hash) { await countTry(cx, u, 900); await countTry(cx, n, 900); throw new Error('Wrong User ID or password.'); }
    if (!p.active) throw new Error('This login is switched off. Please ask Pramil.');
    await kvDel(cx, u); await start(cx, p.id); return home(cx);
  },
  /** The first login, and a new password for Pramil when he forgot his: only with his TravalBook email and password. */
  async owner(cx, email, tbPassword, user, password) {
    user = goodUser(user); password = goodPassword(password); const n = 'fail_o_' + cx.ip; if (await tooMany(cx, n, 10)) throw new Error('Too many wrong passwords. Please try again in 15 minutes.');
    let t; try { t = await ask(cx, 'travalbook', 'check', { email: String(email || ''), password: String(tbPassword || '') }); } catch (e) { await countTry(cx, n, 900); throw new Error('TravalBook says: ' + e.message); }
    if (!t) { await countTry(cx, n, 900); throw new Error('Only Pramil can do this. Please ask him for your login.'); }
    const old = await row(cx, 'SELECT id FROM people WHERE owner = 1'), taken = await row(cx, 'SELECT id FROM people WHERE user = ?', user); if (taken && !(old && old.id === taken.id)) throw new Error('This User ID is already taken.');
    const salt = hex(32), hash = await fingerprint(cx, password, salt); let id = old && old.id;
    if (id) { await cx.db.batch([cx.db.prepare('UPDATE people SET user = ?, hash = ?, salt = ?, active = 1, admin = 1 WHERE id = ?').bind(user, hash, salt, id), cx.db.prepare('DELETE FROM sessions WHERE person = ?').bind(id)]); later(cx, close(cx, id)); } else {
      const { logins } = await lists(cx), g = together(logins).find(x => (x.logins.travalbook || []).some(y => y.id === t.id)), access = { po: '1', travalbook: t.id };
      for (const [app, l] of Object.entries(g ? g.logins : {})) if (l.length === 1) access[app] = l[0].id;
      id = hex(12); await cx.db.prepare('INSERT INTO people (id, name, user, hash, salt, admin, owner, access, created_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)').bind(id, t.name, user, hash, salt, JSON.stringify(access), nowIso()).run();
    }
    await start(cx, id); return home(cx);
  },
  async logout(cx) {
    const p = await who(cx); cx.set = cookie('', 0); if (!p) return true;
    await cx.db.prepare('DELETE FROM sessions WHERE id = ?').bind(p.s_id).run(); later(cx, close(cx, p.id + '-' + p.sid)); return true;
  },
  async saveBlocks(cx, ids) {
    const p = await signedIn(cx); await cx.db.prepare('UPDATE people SET blocks = ? WHERE id = ?').bind(JSON.stringify((Array.isArray(ids) ? ids : []).slice(0, 100).map(x => String(x).slice(0, 40))), p.id).run(); return true;
  },
  async changePassword(cx, old, password) {
    const p = await signedIn(cx), key = 'fail_c_' + p.id; if (await tooMany(cx, key, 8)) throw new Error('Too many wrong passwords. Please try again in 15 minutes.');
    if ((await fingerprint(cx, String(old || '').slice(0, 200), p.salt)) !== p.hash) { await countTry(cx, key, 900); throw new Error('The current password is wrong.'); }
    goodPassword(password); const others = await rows(cx, 'SELECT sid FROM sessions WHERE person = ? AND id <> ?', p.id, p.s_id); later(cx, Promise.all(others.map(o => close(cx, p.id + '-' + o.sid)))); // the other phones and computers are signed out
    const salt = hex(32); await cx.db.batch([cx.db.prepare('UPDATE people SET hash = ?, salt = ? WHERE id = ?').bind(await fingerprint(cx, password, salt), salt, p.id), cx.db.prepare('DELETE FROM sessions WHERE person = ? AND id <> ?').bind(p.id, p.s_id)]); return true;
  },
  async people(cx) { const me = await admin(cx); return { people: await everyone(cx), links: await links(cx), apps: (me.owner ? APPS : OPEN).map(({ id, name, login, owner }) => ({ id, name, login: login !== false && !owner, owner: !!owner })) }; },
  /** The logins in every app, and who could get a login here. */
  async logins(cx) {
    await admin(cx); const { logins, away } = await lists(cx), used = new Set((await everyone(cx)).flatMap(p => Object.entries(p.access).map(([a, l]) => a + ' ' + l)));
    return { logins, away, suggestions: together(Object.fromEntries(Object.entries(logins).map(([a, l]) => [a, l.filter(x => !used.has(a + ' ' + x.id))]))) };
  },
  /** x = { id?, name, user, password?, admin, active, access } */
  async savePerson(cx, x) {
    const me = await admin(cx); x = x || {}; const name = String(x.name || '').trim().slice(0, 80), user = goodUser(x.user), old = x.id ? await row(cx, 'SELECT * FROM people WHERE id = ?', String(x.id)) : null;
    if (x.id && !old) throw new Error('This person is no longer here.'); if (!name) throw new Error('Enter a name.');
    const taken = await row(cx, 'SELECT id FROM people WHERE user = ?', user); if (taken && !(old && old.id === taken.id)) throw new Error('The User ID "' + user + '" is already taken.');
    const was = old ? parseJson(old.access, {}) : {}, access = await cleanAccess(cx, x.access, was, me, !!(old && old.owner)), isAdmin = x.admin === true, active = x.active !== false;
    if (old && old.id === me.id && (!isAdmin || !active)) throw new Error('You cannot take away your own admin access.');
    if (old && old.owner && old.id !== me.id) throw new Error('Only Pramil can change this login.');
    const special = APPS.find(a => a.owner && was[a.id] === STAFF); if (special && x.password && !me.owner && old.id !== me.id) throw new Error('Only Pramil can set a new password for this person, because they can open the ' + special.name + '.'); // or an admin could sign in as them
    if (!old || x.password) goodPassword(x.password); const salt = !old || x.password ? hex(32) : old.salt, hash = !old || x.password ? await fingerprint(cx, String(x.password), salt) : old.hash;
    let away = [];
    if (!old) await cx.db.prepare('INSERT INTO people (id, name, user, hash, salt, admin, active, access, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(hex(12), name, user, hash, salt, isAdmin ? 1 : 0, active ? 1 : 0, JSON.stringify(access), nowIso()).run();
    else {
      const out = !active || (!!x.password && old.id !== me.id), todo = [cx.db.prepare('UPDATE people SET name = ?, user = ?, hash = ?, salt = ?, admin = ?, active = ?, access = ? WHERE id = ?').bind(name, user, hash, salt, isAdmin ? 1 : 0, active ? 1 : 0, JSON.stringify(access), old.id)];
      if (out) todo.push(cx.db.prepare('DELETE FROM sessions WHERE person = ?').bind(old.id)); await cx.db.batch(todo);
      const gone = Object.keys(was).filter(a => out || was[a] !== access[a]); if (gone.length) away = await close(cx, old.id, gone); // the open tabs of these apps end now
    }
    return { people: await everyone(cx), away };
  },
  async removePerson(cx, id) {
    const me = await admin(cx), old = await row(cx, 'SELECT id, owner FROM people WHERE id = ?', String(id)); if (!old) throw new Error('This person is no longer here.');
    if (old.id === me.id || old.owner) throw new Error('This login cannot be removed.');
    await cx.db.batch([cx.db.prepare('DELETE FROM sessions WHERE person = ?').bind(old.id), cx.db.prepare('DELETE FROM people WHERE id = ?').bind(old.id)]);
    const away = await close(cx, old.id); return { people: await everyone(cx), away };
  },
  /** A page that is not one of our apps on Cloudflare, e.g. the QC Issues Tracker. It opens as it is: signing in there stays as it was. */
  async saveLink(cx, x) {
    await admin(cx); x = x || {}; const name = String(x.name || '').trim().slice(0, 60); if (!name) throw new Error('Enter a name.');
    let u; try { u = new URL(String(x.url || '').trim()); } catch { u = null; } if (!u || u.protocol !== 'https:' || u.username) throw new Error('Paste a full link that starts with https://');
    if (x.id) { if (!(await cx.db.prepare('UPDATE links SET name = ?, url = ? WHERE id = ?').bind(name, u.href, String(x.id)).run()).meta.changes) throw new Error('This link is no longer here.'); }
    else await cx.db.prepare('INSERT INTO links (id, name, url, created_at) VALUES (?, ?, ?, ?)').bind(hex(12), name, u.href, nowIso()).run();
    return links(cx);
  },
  async removeLink(cx, id) { await admin(cx); await cx.db.prepare('DELETE FROM links WHERE id = ?').bind(String(id)).run(); return links(cx); },
};

/* ── Permissions: kept and checked inside each app (shared/rights), set here ── */
/** Every part of an app, as the page shows it. */
const catOut = id => { const c = CATS[id]; return { id, name: appOf(id).name, note: c.note || '', full: !!c.full, parts: c.parts.map(({ id, name, what, lv, acts }) => ({ id, name, what, lv, acts: (acts || []).map(a => [a[0], a[1]]) })) }; };
const loginOf = (app, p) => (appOf(app).owner ? p.id : p.access[app]); // the Control Room knows everybody by their number here
async function whose(cx, id) {
  const me = await admin(cx), r = await row(cx, 'SELECT * FROM people WHERE id = ?', String(id)), p = r && personOut(r); if (!p) throw new Error('This person is no longer here.'); if (p.owner) throw new Error('Pramil can always do everything.');
  return { me, p, apps: Object.keys(CATS).filter(a => p.access[a] && (me.owner || !appOf(a).owner)) };
}
async function rightsOf(cx, { me, p, apps }) {
  const all = await everyone(cx), got = {}; await Promise.all(apps.map(async a => { try { got[a] = await ask(cx, a, 'rights', { id: loginOf(a, p) }); } catch (e) { got[a] = { error: e.message }; } }));
  for (const a of apps) { const by = appOf(a).owner ? [] : all.filter(x => x.id !== p.id && x.access[a] === p.access[a]).map(x => x.name); if (by.length) got[a].shared = by; if (got[a].full && !me.owner) got[a].locked = true; }
  return { person: p, mayFull: !!me.owner, self: me.id === p.id, cats: apps.map(catOut), jobs: JOBS, got };
}
Object.assign(api, {
  async rights(cx, id) { return rightsOf(cx, await whose(cx, id)); },
  /** x = { app: { full: true } or { r: { part: 1 or 2, 'part.tick': 1 } } }, only the apps that were changed. */
  async saveRights(cx, id, x) {
    const t = await whose(cx, id); if (t.me.id === t.p.id) throw new Error('Nobody can change their own permissions. Please ask Pramil.'); x = x && typeof x === 'object' ? x : {}; const apps = Object.keys(x), failed = [];
    if (!apps.length || apps.some(a => !t.apps.includes(a))) throw new Error('This person does not have this app any more. Please open the page again.');
    if (!t.me.owner) { if (apps.some(a => x[a].full)) throw new Error('Only Pramil can give full access.'); for (const a of apps) if ((await ask(cx, a, 'rights', { id: loginOf(a, t.p) })).full) throw new Error('Only Pramil can change somebody who has full access (' + appOf(a).name + ').'); }
    await Promise.all(apps.map(async a => { try { await ask(cx, a, 'setRights', { id: loginOf(a, t.p), full: x[a].full === true, r: clean(CATS[a], x[a].r) }); } catch (e) { failed.push(appOf(a).name + ': ' + e.message); } }));
    return { ...(await rightsOf(cx, t)), failed };
  },
});

/** A block was pressed: /go/<app> → the app, signed in. */
async function go(cx, id) {
  const p = await who(cx); if (!p) return '/'; if (!p.access[id]) throw new Error('You do not have access to this app. Please ask Pramil.');
  if (id.startsWith('link:')) { const l = await row(cx, 'SELECT url FROM links WHERE id = ?', id.slice(5)); if (!l) throw new Error('This link is no longer here.'); return l.url; }
  if (id === 'po') return (await ask(cx, 'production', 'po')).url;
  if (!appOf(id)) throw new Error('Unknown app.');
  return `https://${id}.travalate.workers.dev/portal?code=` + (await ask(cx, id, 'open', { id: p.access[id], tag: p.id + '-' + p.sid })).code;
}

export default {
  async fetch(request, env, exec) {
    const url = new URL(request.url), path = url.pathname, cx = context(env, exec); cx.cookie = cookieOf(request); cx.ip = request.headers.get('CF-Connecting-IP') || ''; if (cx.ip.includes(':')) cx.ip = cx.ip.split(':').slice(0, 4).join(':');
    const h = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }, done = r => { if (cx.set) r.headers.append('Set-Cookie', cx.set); return r; };
    if (path === '/health') return Response.json({ ok: true, app: 'Portals' }, { headers: h });
    if (path.startsWith('/go/') && request.method === 'GET') { try { return done(new Response(null, { status: 302, headers: { ...h, Location: await go(cx, decodeURIComponent(path.slice(4))) } })); } catch (e) { return done(failPage(e.message)); } }
    if (path !== '/api' || request.method !== 'POST') return Response.json({ ok: false, error: 'Not found.' }, { status: 404, headers: h });
    if (request.headers.get('Origin') !== url.origin) return Response.json({ ok: false, error: 'Not allowed.' }, { status: 403, headers: h }); // only our own page
    try {
      const b = parseJson(await request.text(), {}), fn = Object.hasOwn(api, String(b.fn)) ? api[b.fn] : null; if (!fn) throw new Error('Unknown action.');
      return done(Response.json({ ok: true, result: (await fn(cx, ...(Array.isArray(b.args) ? b.args : []))) ?? null }, { headers: h }));
    } catch (e) {
      const m = String((e && e.message) || e), broken = e instanceof TypeError || /D1_ERROR|SQLITE/.test(m); if (broken) console.error(m);
      return done(Response.json({ ok: false, out: e instanceof Out, error: broken ? 'Something went wrong on the server. Please try again.' : m }, { headers: h }));
    }
  },
};
