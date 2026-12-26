// Any app's Worker in Cloudflare's own local runtime (workerd), with a local D1 and R2.
import { Miniflare, Response as MfResponse } from 'miniflare';
import { buildSync } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { googleBridge } from './google-bridge.mjs';
import { production } from './apps-script.mjs';
export async function worker(app, bindings = {}) {
  const js = buildSync({ entryPoints: [fileURLToPath(new URL(`../apps/${app}/src/index.js`, import.meta.url))], bundle: true, format: 'esm', write: false, external: ['node:*'] }).outputFiles[0].text;
  const toml = readFileSync(new URL(`../apps/${app}/wrangler.toml`, import.meta.url), 'utf8');
  const out = [], bridge = googleBridge('m'.repeat(32));
  const mf = new Miniflare({
    modules: true, script: js, compatibilityDate: '2025-09-01', compatibilityFlags: /nodejs_compat/.test(toml) ? ['nodejs_compat'] : [], d1Databases: /MAINT_DB/.test(toml) ? ['DB', 'MAINT_DB'] : ['DB'], r2Buckets: ['FILES'],
    bindings: { TIMEZONE: 'Asia/Kolkata', ALLOWED_ORIGINS: 'https://travalateapp.github.io', SETTINGS_KEY: 'k'.repeat(32), IMPORT_SECRET: 'i'.repeat(32), BACKUP_SECRET: 'b'.repeat(32), BRIDGE_URL: 'https://bridge.test/exec', BRIDGE_SECRET: 'm'.repeat(32), MAINT_USER: 'd569f082-a92e-4032-88a9-388802fdafb7', ...bindings },
    outboundService: async req => {
      const text = await req.text(); out.push({ url: req.url, text });
      if (req.url.includes('oauth2')) return new MfResponse(JSON.stringify({ access_token: 'AT' }));
      if (req.url.includes('fcm.')) return new MfResponse('{}');
      if (req.url.includes('bridge.test')) return new MfResponse(bridge.down ? '<html>busy</html>' : bridge.answer(text));
      return new MfResponse(JSON.stringify(production(JSON.parse(text))));
    },
  });
  const db = await mf.getD1Database('DB');
  const from = new URL(`../apps/${app}/migrations/`, import.meta.url);
  const sql = readdirSync(from).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(new URL(f, from), 'utf8')).join('\n').replace(/--.*$/gm, '');
  await db.batch(sql.split(';').map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));
  const maintDb = /MAINT_DB/.test(toml) ? await mf.getD1Database('MAINT_DB') : null;
  if (maintDb) await maintDb.prepare('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  const http = (path, opts) => mf.dispatchFetch('http://travalbook.test' + path, opts);
  return { mf, db, maintDb, out, bridge, http, call: async req => (await http('/api', { method: 'POST', body: JSON.stringify(req) })).json() };
}
