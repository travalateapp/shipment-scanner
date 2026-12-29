// Who is who: the logins of all apps, put together by name. Only a suggestion; Pramil looks at it before a login is made.
const words = s => { const w = String(s || '').toLowerCase().normalize('NFD').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); return w.length > 1 && /^(md|mohd|mr|mrs|ms)$/.test(w[0]) ? w.slice(1) : w; };
function steps(a, b) { // letters to change, add or leave out
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
const bones = w => w[0] + w.slice(1).replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');
/** Spelled a little differently: Rani / Rany, Balaveer / Balveer, Surender / Surendra. */
const alike = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && a[0] === b[0] && (bones(a) === bones(b) ? steps(a, b) <= 2 : Math.min(a.length, b.length) >= 5 && steps(a, b) === 1));
const part = (a, b) => alike(a, b) || a.startsWith(b) || b.startsWith(a);
/** "Asha", "Asha V", "Asha Verma" and "Asha Devi Verma" can be the same person; "Asha Verma" and "Asha Mehta" cannot. */
export function fits(a, b) {
  if (a.length > b.length) [a, b] = [b, a];
  if (!a.length || !alike(a[0], b[0])) return false;
  return a.slice(1).every((w, i) => part(w, b[i + 1])) || (a.length === 2 && part(a[1], b.at(-1)));
}
/** lists = { app: [{ id, name, role }] } → [{ name, logins: { app: [login, …] } }], most apps first */
export function together(lists) {
  const groups = new Map();
  for (const [app, list] of Object.entries(lists)) for (const x of list || []) {
    const w = words(x.name), key = w.join(' ') || app + ' ' + x.id; if (!groups.has(key)) groups.set(key, { name: x.name, w, logins: {} });
    const g = groups.get(key); (g.logins[app] ||= []).push(x);
  }
  // The shorter names join a longer one, but only when there is exactly one it can be.
  for (const [key, g] of [...groups].sort((a, b) => a[1].w.length - b[1].w.length || a[0].length - b[0].length)) {
    const can = [...groups].filter(([k, o]) => k !== key && (o.w.length > g.w.length || (o.w.length === g.w.length && (k.length > key.length || (k.length === key.length && k > key)))) && fits(g.w, o.w));
    const ends = can.filter(([, o]) => can.every(([, p]) => fits(p.w, o.w))); // several, all versions of one name: the longest
    const to = ends.sort((a, b) => b[0].length - a[0].length)[0]; if (!to || Object.keys(g.logins).some(app => to[1].logins[app])) continue;
    for (const [app, l] of Object.entries(g.logins)) to[1].logins[app] = l; groups.delete(key);
  }
  return [...groups.values()].map(({ name, logins }) => ({ name, logins })).sort((a, b) => Object.keys(b.logins).length - Object.keys(a.logins).length || a.name.localeCompare(b.name));
}
