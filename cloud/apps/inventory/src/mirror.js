// For cloud/google/Mirror.gs, which keeps "New Inventory Sheet" the same as the app: a fingerprint of every 1000 rows, and the rows themselves with
// their notes. The fingerprints are made from the saved text, so nothing has to be unpacked when nothing changed. Tabs with PINs are left out.
import { createHash } from 'node:crypto';
import { packRow } from '../../../shared/gas/engine.js';
export const SIZE = 1000;
const print = list => { const h = createHash('md5'); for (const x of list) h.update(x); return h.digest('base64').slice(0, 10); };
function saved(E, t) { // the saved text, piece by piece, put together to 1000 rows
  const out = [], each = SIZE / t.size; let n = 0;
  for (const p of E.sql.exec('SELECT v FROM pieces WHERE tab = ? ORDER BY i', t.name)) { const v = p.v[0] === '~' ? [...E.sql.exec('SELECT v FROM parts WHERE tab = ? AND i = ? ORDER BY n', t.name, n)].map(x => x.v).join('') : p.v, k = Math.floor(n++ / each); (out[k] = out[k] || []).push(v); }
  return out;
}
export function mirrorStep(E, step, q) {
  const secret = E.opts.secretColumns || {}, tabs = [...E.tabs.values()].filter(t => !secret[t.name] && !E.opts.privateTabs.includes(t.name));
  if (step === 'parts') return { size: SIZE, tabs: tabs.map(t => { const s = saved(E, t); return { name: t.name, rows: t.getLastRow(), parts: s.map(print) }; }).filter(t => t.rows) };
  if (step === 'cells') { const t = tabs.find(x => x.name === q('tab')), k = Number(q('part')) || 0; if (!t) throw new Error('Unknown tab.'); return { hash: print(saved(E, t)[k] || []), rows: t.rows.slice(k * SIZE, (k + 1) * SIZE).map(packRow) }; }
  return null;
}
