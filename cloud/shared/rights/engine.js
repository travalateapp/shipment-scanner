// What a person may see and do in an app, part by part. Set in Portals (People → Permissions), kept in the app itself and checked there
// for every request: a hidden button is also refused by the server. Somebody for whom nothing was set there goes on exactly as before.
//
// One file per app beside this one:
//   parts   [{ id, name, what, lv: 'v' (view), 'e' (edit) or 've' (both), acts: [[id, name, hide]], hv, he }]   hv / he: what the page hides without view / edit
//           several words: functions behind a button (onclick), or selectors ('_' = a space inside one)
//   need    { function: 'stock.v|entry.e' }: one of these is enough. '' = everybody who is signed in. ADMIN = only full access. May be a function of the arguments.
//           A function that is not in the list is refused for people whose permissions are set here (rights.test.mjs says so first).
//   from    (what the app itself keeps about the person) → { full } or { no: 'why not' } or rights
//   to      (rights, the same) → what the app itself keeps, just wide enough. The list above then decides the rest.
//   change  { function: args => [whose, role, perms] }: the app's own screens may not change what was set in Portals
//   moved   { function: (args, result) => [old id, new id or ''] }: a login got another name, or is gone
// Rights are { stock: 1 (view) or 2 (edit), 'stock.print': 1 (a tick below it) }.
export const ADMIN = '(admin)', KEY = 'rights_';
export const NO = 'You do not have permission for this. Ask Pramil to change it in Portals.', SET = 'The permissions of this person are set in Portals: People → Permissions.';

export function clean(app, x) {
  const out = {}; x = x && typeof x === 'object' ? x : {};
  for (const p of app.parts) {
    const n = Number(x[p.id]) || 0, v = n >= 2 && p.lv.includes('e') ? 2 : n >= 1 && p.lv.includes('v') ? 1 : 0; if (!v) continue;
    out[p.id] = v; for (const [a] of p.acts || []) if (x[p.id + '.' + a]) out[p.id + '.' + a] = 1;
  }
  return out;
}
export const may = (r, need) => need === '' || String(need).split('|').some(k => { const [p, a] = k.split('.'); return a === 'v' ? r[p] >= 1 : a === 'e' ? r[p] === 2 : !!(r[p] && r[k]); });
/** Why this request is refused, or ''. */
export function refuse(app, r, fn, args) {
  if (!Object.hasOwn(app.need, fn)) return NO; const n = app.need[fn], need = typeof n === 'function' ? n(Array.isArray(args) ? args : []) : n;
  return need !== ADMIN && may(r, need) ? '' : NO;
}
const css = s => (s || '').trim().split(/\s+/).filter(Boolean).map(w => (/^[[.#]/.test(w) ? w.replace(/_(?=[[#])/g, ' ') : `[onclick*="${w}("]`));
/** What the page has to leave out, as a list of selectors. */
export function hidden(app, r) {
  const out = []; for (const p of app.parts) { if (!r[p.id]) out.push(...css(p.hv)); if (r[p.id] !== 2) out.push(...css(p.he)); for (const [a, , h] of p.acts || []) if (!may(r, p.id + '.' + a)) out.push(...css(h)); } return [...new Set(out)];
}
/** The header X-Rights that goes with every answer (rights/block.html reads it, and asks /rights once for what to hide). '-' = nothing set. */
export const head = r => (r ? encodeURIComponent(JSON.stringify(r)) : '-');
export const hide = (app, text) => { let r = {}; try { r = JSON.parse(text); } catch { /* everything hidden */ } return { h: hidden(app, clean(app, r)).join(',') }; };
export const same = (a, b) => JSON.stringify([...(a || [])].map(String).sort()) === JSON.stringify([...(b || [])].map(String).sort());
/** For Portals: what this login may do now. kept = what was set here, now = what the app itself keeps. */
export function show(app, kept, now) {
  const f = now ? app.from(now) : { no: 'This login is no longer there.' }; if (f.no) return { no: f.no }; if (f.full) return { full: true, r: {} }; return { full: false, set: !!kept, r: clean(app, kept || f) };
}
