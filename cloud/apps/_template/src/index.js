// Starting point for the next app: copy this folder, rename it, and replace the example.
import { pick, server } from '../../../shared/server.js';
import { change, nowIso, rows, uuid, write } from '../../../shared/lib.js';

/** Replace with the app's own login check (PIN, password, ...). It must throw when the login is not valid. */
async function user(cx, token) {
  if (!cx.env.DEMO_TOKEN || token !== cx.env.DEMO_TOKEN) throw new Error('Please sign in again.');
  return { id: 'demo', name: 'Demo' };
}
const actions = {
  /** Reading: ask the database only for the rows that are needed, using an index. Never "all rows, then filter". */
  async stock(cx, token, sku) {
    await user(cx, token);
    return rows(cx, 'SELECT sku, SUM(qty) AS qty FROM entries WHERE sku = ? GROUP BY sku', String(sku));
  },
  /** Saving: everything inside write() is saved together or not at all, and two people never overwrite each other. */
  addEntry: (cx, token, sku, qty) => write(cx, async () => {
    await user(cx, token);
    if (!(Number(qty) % 1 === 0)) throw new Error('Enter whole pieces.');
    const id = uuid();
    change(cx, 'INSERT INTO entries (id, sku, qty, created_at) VALUES (?, ?, ?, ?)', id, String(sku), Number(qty), nowIso());
    return { id };
  }),
};
export default server({
  name: 'Example', api: pick(actions, 'stock addEntry'), reads: 'stock', user,
  sheets: { Entries: { table: 'entries', key: 'ID', cols: { ID: 'id', SKU: 'sku', Qty: ['qty', 'int'], At: 'created_at' } } },
});

/* When another Cloudflare app needs this one, offer it here. It cannot be reached from the internet, only by your own
   apps that name it in their wrangler.toml ([[services]] binding = "INVENTORY", service = "inventory", entrypoint = "Link"):

   import { WorkerEntrypoint } from 'cloudflare:workers';
   import { context } from '../../../shared/lib.js';
   export class Link extends WorkerEntrypoint {
     async call(body) {
       const cx = context(this.env, this.ctx);
       try { return { ok: true, result: await linked(cx, body) }; } catch (e) { return { ok: false, error: e.message }; }
     }
   } */
