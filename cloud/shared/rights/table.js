// What each person may do (shared/rights), for an app with its own tables: table rights (id, data).
//   rights: { cat: shared/rights/<app>.js, id: the login in a row s of `sessions`, get(cx, id) → { role, perms } or null, set(cx, id, { role, perms }) queues the change }
import { change, parseJson, row, write } from '../lib.js';
import { clean, head, may, refuse, same, SET, show } from './engine.js';
/** { id, r } of whoever has this login; r = null when nothing was set for them; null = nobody. */
async function seat(cx, app, token) { token = String(token ?? ''); if (token.length < 20) return null; const x = await row(cx, `SELECT ${app.rights.id} AS id, r.data FROM sessions s LEFT JOIN rights r ON r.id = ${app.rights.id} WHERE s.token = ?`, token); return x && { id: x.id, r: x.data ? parseJson(x.data, {}) : null }; }
const kept = async (cx, id) => { const x = await row(cx, 'SELECT data FROM rights WHERE id = ?', String(id)); return x ? parseJson(x.data, {}) : null; };
/** Inside the app: something that only its admins could do, given to this person in Portals. */
export const granted = async (cx, need) => { const x = need && (await cx.rights); return !!(x && x.r && may(x.r, need)); };
/** cx.rights is there from now on; gives why this request is refused, or ''. */
export async function check(cx, app, fn, args, token = args[0]) {
  const x = await (cx.rights = seat(cx, app, token)), no = x && x.r ? refuse(app.rights.cat, x.r, fn, args) : ''; if (no) return no;
  const c = Object.hasOwn(app.rights.cat.change, fn) ? app.rights.cat.change[fn](args) : null; if (!c || !c[0] || !(await kept(cx, c[0]))) return '';
  const now = await app.rights.get(cx, String(c[0])); return now && ((c[1] !== undefined && c[1] !== now.role) || (c[2] !== undefined && !same(c[2], now.perms))) ? SET : '';
}
export const only = async (cx, app, fn, out) => { const x = app.rights.cat.seen ? await cx.rights : null; return x && x.r ? app.rights.cat.seen(x.r, fn, out) : out; };
/** The header for the page; after signing in, for the new login. */
export async function rightsHead(cx, app, fresh) { const x = fresh ? await seat(cx, app, fresh) : await cx.rights; return x ? { 'X-Rights': head(x.r) } : {}; }
/** For Portals. */
export async function rightsLink(cx, app, step, b) {
  const id = String(b.id), R = app.rights, now = () => R.get(cx, id); if (step === 'rights') return show(R.cat, await kept(cx, id), await now());
  const old = await now(), s = show(R.cat, null, old); if (s.no) throw new Error(s.no); const r = b.full ? null : clean(R.cat, b.r);
  await write(cx, async () => { await R.set(cx, id, b.full ? R.cat.full : R.cat.to(r, old)); if (b.full) change(cx, 'DELETE FROM rights WHERE id = ?', id); else change(cx, 'INSERT INTO rights (id, data) VALUES (?1, ?2) ON CONFLICT (id) DO UPDATE SET data = ?2', id, JSON.stringify(r)); });
  return show(R.cat, await kept(cx, id), await now());
}
