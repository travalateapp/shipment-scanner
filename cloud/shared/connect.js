// One app calling another. Works the same before and after the other app has moved:
//  - still on Apps Script: a POST to its /exec link with the shared secret
//  - on Cloudflare: a direct call through a service binding (wrangler.toml → [[services]]), no link and no secret.
//    The other app offers it with a class named Link (see apps/_template/src/index.js).
import { parseJson } from './lib.js';

export async function callApp(cx, { app, binding, url, secret, body, missing }) {
  const direct = binding && cx.env[binding];
  if (direct) {
    const out = await direct.call(body);
    if (!out || !out.ok) throw new Error(app + ' app: ' + ((out && out.error) || 'no answer'));
    return out.result || {};
  }
  if (!url || !secret) throw new Error(missing || 'The ' + app + ' app is not connected yet.');
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret, ...body }) });
  const out = parseJson(await r.text(), undefined);
  if (out === undefined) throw new Error('The ' + app + ' app did not answer (HTTP ' + r.status + ').');
  if (!out.ok) throw new Error(app + ' app: ' + (out.error || 'no answer'));
  return out.result || {};
}
