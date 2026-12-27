// Used by .github/workflows/set-up-travalbook-helper.yml: makes (once) or updates the "TravalBook helper" Apps Script project,
// gives it and the Worker the same new secrets, and never prints them. Apps Script sign-in: clasp, as for the other apps.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const env = process.env, NAME = 'TravalBook helper (Cloudflare)', ID = /^[\w-]{20,}$/;
const stop = m => { console.log('::error::' + m); process.exit(1); };
const say = m => { console.log(m); if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, m + '\n\n'); };
const dir = mkdtempSync(join(tmpdir(), 'helper-')), secret = () => randomBytes(32).toString('hex');
const clasp = (what, ...args) => {
  try { const out = execFileSync('clasp', ['--json', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return out.trim() ? JSON.parse(out.slice(out.search(/[[{]/))) : null; }
  catch (e) { return stop(what + ' failed: ' + String(e.stderr || e.message).trim().split('\n').slice(-3).join(' ').slice(0, 300)); }
};
const worker = env.WORKER_URL; if (!/^https:\/\/[\w.-]+\.workers\.dev$/.test(worker || '')) stop('WORKER_URL is missing.');

const mine = clasp('Looking for the helper', 'list-scripts').filter(s => s.name === NAME);
if (mine.length > 1) stop(`There are ${mine.length} projects called "${NAME}". Delete the ones you do not use, then run this again.`);
let id = mine[0] && mine[0].id;
if (!id) { mkdirSync(join(dir, 'new')); id = clasp('Making the helper', 'create-script', '--type', 'standalone', '--title', NAME, '--rootDir', 'new').scriptId; say('Made: ' + NAME); }
if (!ID.test(id)) stop('No project ID came back.');

const src = join(dir, 'src'), both = { BRIDGE_SECRET: secret(), BACKUP_SECRET: secret() };
// The other apps that are already on Cloudflare: their nightly copy, each with its own secret and its own Sheet.
const OTHERS = { cashbook: 'Cash Book', attendance: 'Attendance', inventory: 'Inventory', production: 'Karigar app' }, BRIDGED = ['attendance', 'inventory'] /* these also use the bridge: payslip PDFs, weekly report */, ONCE_LIVE = ['inventory', 'production'] /* a test copy gets no nightly copy */, apps = {};
for (const [app, title] of Object.entries(OTHERS)) {
  if (ONCE_LIVE.includes(app)) { const l = await fetch((env.LIVE_BASE || worker.replace('//travalbook.', `//${app}.`)) + '/live').then(x => x.json()).catch(() => null); if (!l || l.live !== true) { say(`${title}: not live yet, no nightly copy.`); continue; } }
  const r = await fetch(`${env.CLOUDFLARE_API || 'https://api.cloudflare.com/client/v4'}/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/scripts/${app}/secrets`, { headers: { Authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN } });
  if (r.ok) apps[app] = { NAME: title, WORKER_URL: worker.replace('//travalbook.', `//${app}.`), BACKUP_SECRET: secret() }; else if (r.status !== 404) stop(`${title}: Cloudflare answered ${r.status}.`);
}
[...Object.values(both), ...Object.values(apps).map(a => a.BACKUP_SECRET)].forEach(s => console.log('::add-mask::' + s));
cpSync(new URL('../google', import.meta.url).pathname, src, { recursive: true });
writeFileSync(join(src, 'Config.gs'), '// Written by GitHub. New secrets come with every run.\nvar HELPER = ' + JSON.stringify({ WORKER_URL: worker, MAINT_SHEET_ID: env.MAINT_SHEET_ID, ...both, APPS: apps }, null, 2) + ';\n');
writeFileSync(join(dir, '.clasp.json'), JSON.stringify({ scriptId: id, rootDir: 'src' }));
clasp('Uploading', 'push', '--force');
const old = clasp('Reading the deployments', 'list-deployments').filter(d => d.versionNumber);
const dep = clasp('Deploying', 'create-deployment', '--description', 'TravalBook helper', ...(old.length ? ['--deploymentId', old[0].deploymentId] : []));
if (!dep || !ID.test(dep.deploymentId) || !dep.versionNumber) stop('The deployment did not come back with a version.');
const url = `https://script.google.com/macros/s/${dep.deploymentId}/exec`; console.log('::add-mask::' + dep.deploymentId);
say(`Deployed: version ${dep.versionNumber}`);

execFileSync('node', [new URL('install.mjs', import.meta.url).pathname, 'secrets', 'travalbook'], { stdio: 'inherit', env: { ...env, ...both, BRIDGE_URL: url } });
for (const [app, a] of Object.entries(apps)) execFileSync('node', [new URL('install.mjs', import.meta.url).pathname, 'secrets', app], { stdio: 'inherit', env: { ...env, BACKUP_SECRET: a.BACKUP_SECRET, ...(BRIDGED.includes(app) ? { BRIDGE_SECRET: both.BRIDGE_SECRET, BRIDGE_URL: url } : {}) } });
const ask = what => fetch(url, { method: 'POST', body: JSON.stringify({ secret: both.BRIDGE_SECRET, ...what }) }).then(r => r.json()).then(j => j.ok === true).catch(() => false);
const ready = await ask({ do: 'maintenance' });
say(ready ? '✅ The helper answers.' : `One step left: open https://script.google.com/d/${id}/edit , choose setUpHelper, press Run and allow the permissions.`);
for (const [app, a] of ready ? Object.entries(apps) : []) {
  let ok = false; for (let i = 0; i < 4 && !ok; i++) { await new Promise(r => setTimeout(r, Number(env.WAIT) || 8000)); ok = await ask({ do: 'copyNow', app }); } // a new secret takes a moment to arrive
  if (ok) say(`✅ ${a.NAME}: the nightly copy works.`); else stop(`${a.NAME}: the nightly copy did not work.`);
}
