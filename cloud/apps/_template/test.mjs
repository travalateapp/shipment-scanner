// The starter app must always work, and two apps must be able to talk to each other directly.
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { worker } from '../../test/worker.mjs';
const a = await worker('_template', { DEMO_TOKEN: 'demo-token' }), call = (fn, ...args) => a.call({ fn, args, rid: 'r' + Math.random().toString(36).slice(2, 14) });
assert.equal((await call('addEntry', 'wrong', 'BELT-01', 5)).ok, false);
const all = await Promise.all(Array.from({ length: 8 }, () => call('addEntry', 'demo-token', 'BELT-01', 5))); assert.ok(all.every(r => r.ok));
assert.deepEqual((await call('stock', 'demo-token', 'BELT-01')).result, [{ sku: 'BELT-01', qty: 40 }]); console.log('ok  starter app: login check, 8 entries at once, stock adds up');
assert.equal((await (await a.http('/backup/rows?tab=Entries', { headers: { 'X-Secret': 'b'.repeat(32) } })).json()).result.rows.length, 8); console.log('ok  starter app: copy and backup come for free'); await a.mf.dispose();
// A stand-in Production app with a Link, bound to the caller the way [[services]] does it.
const { buildSync } = await import('esbuild');
const caller = buildSync({ stdin: { contents: "import { callApp } from './shared/connect.js'; export default { async fetch(r, env) { try { return Response.json(await callApp({ env }, { app: 'Production', binding: 'PRODUCTION', body: { action: new URL(r.url).pathname.slice(1) } })); } catch (e) { return new Response(e.message); } } };", resolveDir: fileURLToPath(new URL('../../', import.meta.url)) }, bundle: true, format: 'esm', write: false }).outputFiles[0].text;
const two = new Miniflare({ workers: [
  { name: 'caller', modules: true, script: caller, compatibilityDate: '2025-09-01', serviceBindings: { PRODUCTION: { name: 'production', entrypoint: 'Link' } } },
  { name: 'production', modules: true, compatibilityDate: '2025-09-01', script: "import { WorkerEntrypoint } from 'cloudflare:workers'; export class Link extends WorkerEntrypoint { async call(b) { return b.action === 'skus' ? { ok: true, result: { skus: ['BELT-01'] } } : { ok: false, error: 'Unknown action.' }; } } export default { fetch: () => new Response('') };" }] });
assert.deepEqual(await (await two.dispatchFetch('http://x/skus')).json(), { skus: ['BELT-01'] }); assert.equal(await (await two.dispatchFetch('http://x/zz')).text(), 'Production app: Unknown action.'); console.log('ok  one app calls another directly, without a link or secret'); await two.dispose();
