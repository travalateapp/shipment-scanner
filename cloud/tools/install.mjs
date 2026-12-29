// Used by .github/workflows/deploy-travalbook-cloud.yml. Never prints a secret.
//   node tools/install.mjs prepare travalbook   the database and file storage: found, or made the first time
//   node tools/install.mjs secrets travalbook   the app's secrets: from GitHub, SETTINGS_KEY made once
//   node tools/install.mjs check travalbook     does the installed app answer?
import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const [step, app] = process.argv.slice(2), env = process.env, toml = new URL(`../apps/${app}/wrangler.toml`, import.meta.url);
const base = (env.CLOUDFLARE_API || 'https://api.cloudflare.com/client/v4') + '/accounts/' + env.CLOUDFLARE_ACCOUNT_ID;
const stop = m => { console.log('::error::' + m); process.exit(1); };
const say = m => { console.log(m); if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, m + '\n\n'); };
async function api(path, method = 'GET', body) {
  const r = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && j.success, status: r.status, result: j.result, why: (j.errors || []).map(e => e.code + ' ' + e.message).join('; ') || 'HTTP ' + r.status };
}
const must = (x, what) => (x.ok ? x.result : stop(`${what}: Cloudflare answered "${x.why}".`));
if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) stop('The GitHub secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed.');
if (!/^[0-9a-f]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID)) stop('CLOUDFLARE_ACCOUNT_ID is not an account ID (32 letters and digits). Copy it again from Cloudflare.');
const address = async () => {
  const s = await api('/workers/subdomain');
  if (!s.ok && s.status !== 404) stop(`Your Workers address: Cloudflare answered "${s.why}". Check the token.`);
  return (s.result || {}).subdomain || stop('Your Cloudflare account has no workers.dev address yet. Open Cloudflare → Compute → Workers once, choose a name there, then run this again.');
};

if (step === 'prepare') {
  await address();
  const own = readFileSync(toml, 'utf8').includes(`database_name = "${app}"`); // apps on shared/gas keep their data in a Durable Object
  let db = own ? must(await api('/d1/database?per_page=100&name=' + app), 'Database').find(d => d.name === app) : null;
  if (!own) say('Data: in the app itself (Durable Object)'); else if (!db) { db = must(await api('/d1/database', 'POST', { name: app, primary_location_hint: 'apac' }), 'New database'); say('Database made: ' + app); } else say('Database found: ' + app);
  const bucket = app + '-files', files = readFileSync(toml, 'utf8').includes('[[r2_buckets]]'), has = files ? await api('/r2/buckets/' + bucket) : null;
  if (!files) say('File storage: not needed');
  else if (has.ok) say('File storage found: ' + bucket);
  else if (has.status === 404) { must(await api('/r2/buckets', 'POST', { name: bucket, locationHint: 'apac' }), 'New file storage'); say('File storage made: ' + bucket); }
  else stop(`File storage: Cloudflare answered "${has.why}". Is R2 turned on?`);
  // Every [[d1_databases]] block gets the ID of the database it names (an app may also read another app's database).
  const ids = must(await api('/d1/database?per_page=100'), 'Databases');
  const out = readFileSync(toml, 'utf8').replace(/^(database_name = "([^"]+)"\s*\ndatabase_id = )"[^"]*"/gm, (_, a, name) => {
    const d = name === app ? db : ids.find(x => x.name === name);
    return d ? `${a}"${d.uuid}"` : stop('The database ' + name + ' does not exist yet.');
  });
  if (own && !out.includes(db.uuid)) stop('No database_id line in wrangler.toml.');
  writeFileSync(toml, out);
} else if (step === 'secrets') {
  const path = `/workers/scripts/${app}/secrets`, have = must(await api(path), 'Secrets').map(s => s.name);
  const put = async (name, text) => { must(await api(path, 'PUT', { name, text, type: 'secret_text' }), 'Secret ' + name); say('Secret set: ' + name); };
  // Only ever made once: with another key the saved Firebase and Production keys could not be read any more.
  if (!have.includes('SETTINGS_KEY') && readFileSync(toml, 'utf8').includes('SETTINGS_KEY')) await put('SETTINGS_KEY', randomBytes(32).toString('hex'));
  for (const name of ['IMPORT_SECRET', 'BACKUP_SECRET', 'BRIDGE_URL', 'BRIDGE_SECRET', 'FOLLOW_URL', 'FOLLOW_SECRET'] /* the last three: tools/google-helper.mjs */) if (env[name]) await put(name, env[name]);
} else if (step === 'forget') { // the copying is over
  await api(`/workers/scripts/${app}/secrets/IMPORT_SECRET`, 'DELETE'); say('Secret removed: IMPORT_SECRET');
} else if (step === 'check') {
  const url = `https://${app}.${await address()}.workers.dev`;
  for (let i = 0; ; i++) {
    const j = await fetch((env.CHECK_BASE || url) + '/health').then(r => r.json()).catch(() => null);
    if (j && j.ok) { say(`✅ ${j.app} answers at ${url}`); break; }
    if (i >= 11) stop(`The app does not answer yet at ${url}. A new address can take a few minutes: run this again.`);
    await new Promise(x => setTimeout(x, Number(env.CHECK_WAIT) || 10000));
  }
} else stop('Unknown step.');
