// The 5-minute check: ON / OFF typed by hand in the maintenance Sheet reaches TravalBook, also on the test copy.
import assert from 'node:assert/strict';
import { googleBridge } from '../../../test/google-bridge.mjs';
import { context } from '../../../shared/lib.js';
import { syncMaintenance } from '../../../shared/maintenance.js';
import { worker } from '../../../test/worker.mjs';
const w = await worker('travalbook'), G = googleBridge('s'.repeat(32)), cx = () => context({ DB: w.db, BRIDGE_URL: 'https://b.test', BRIDGE_SECRET: 's'.repeat(32) });
const RD = Date, at = m => { globalThis.Date = class extends RD { getUTCMinutes() { return m; } }; }; let asked = 0; globalThis.fetch = async (u, o) => { asked++; if (G.hook) await G.hook(); return new Response(G.down ? 'x' : G.answer(o.body)); };
const state = async () => (await w.call({ fn: 'maintStatus', args: [] })).result;
at(3); await syncMaintenance(cx()); assert.equal(asked, 0);
G.d[2] = ['Picture', '~data:image/png;base64,AAAA', '', '']; at(5); await syncMaintenance(cx()); assert.equal(await state(), false); assert.equal((await w.call({ fn: 'maintImage', args: [] })).result, 'data:image/png;base64,AAAA'); console.log('ok  the picture and the switch are taken over from the Sheet');
G.d[0][1] = 'ON'; await syncMaintenance(cx()); assert.equal(await state(), true); G.d[0][1] = 'off'; await syncMaintenance(cx()); assert.equal(await state(), false); console.log('ok  ON / OFF typed in the Sheet is followed');
G.d[0][1] = 'ON'; G.down = true; await assert.rejects(syncMaintenance(cx())); assert.equal(await state(), false); G.down = false; console.log('ok  Sheet not reachable: stays as it was');
G.hook = async () => { G.hook = null; await w.db.prepare("INSERT INTO meta (key, value) VALUES ('maint_at', '9') ON CONFLICT (key) DO UPDATE SET value = '9'").run(); }; await syncMaintenance(cx()); assert.equal(await state(), false); console.log('ok  a tap by Pramil during the check wins');
await w.mf.dispose();
