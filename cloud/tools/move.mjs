// Used by .github/workflows/move-app.yml. Moves an app's data from Google to Cloudflare. Never prints a secret or how many rows there are.
//   node tools/move.mjs cashbook setup     makes or updates the mover (google-mover/) and says if it still needs the one Allow
//   node tools/move.mjs cashbook test      a test copy. The old app is not touched
//   node tools/move.mjs planner rehearse   (also shipment) on a COPY of the Sheet: the app and the Sheet that follows it, with many random changes. The live app is not touched
//   node tools/move.mjs planner back       back to Google: the new server closes, the Sheet has everything already, the old app opens again
//   node tools/move.mjs cashbook live      test copy → old app closed → last copy → live. Anything wrong: the old app is opened again
import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from './build-gas.mjs';
import * as plannerGoogle from './planner-google.mjs';
import * as shipmentGoogle from './shipment-google.mjs';
const { print } = plannerGoogle;
const APPS = {
  cashbook: { name: 'Cash Book', folder: 'cashbook-app', sheet: '105L7SMkPJSoIxJh8gPxSiLFvIMT0JYGT3TC1p92GJ4Y', how: 'Please update the app on your phone. On a computer open __NEW__' },
  inventory: { name: 'Inventory', folder: 'inventory-app', files: ['Code.gs', 'StockSnapshot.gs'], findSheet: true, raw: true, api: 'PAGE_API_',
    stub: ['carryForwardStock', 'monthlyRollover', 'sendWeeklyFavoriteReport', 'dailyStockSnapshot'], notAfter: 23, how: 'Please update the app on your phone. On a computer open __NEW__' },
  // The Shipment Manager, Karigar and Planner find the new Inventory by themselves (invUrl_).,
  // follows: after the switch the Blinkit Sheet follows the app (planner-google.mjs). second: tabs of the Shipment Manager's Sheet that the Planner reads. settings: asked from the live Planner.
  planner: { name: 'Planner', folder: 'blinkit-planner-app', files: ['Planner.gs'], findSheet: true, raw: true, formulas: true, follows: true, play: true, google: plannerGoogle, book: 'Blinkit Sheet', need: 'TI_SECRET', settings: true, only: '^(Planner .+|RO Log|Formula Sheet|Swiggy Planning\\s*|Zepto\\s*|[A-Z][a-z]+ 20\\d\\d)$',
    second: { prefix: 'SM/', only: '^(SHIPMENTS|BLINKIT_PO|SWIGGY_PO|ZEPTO_PO)$' } },
  // follows: its Sheet follows the app, because the Planner reads there. second.id: the QC Issues Tracker, as named in its own Code.gs. props: settings of the test copy; keys are never copied.
  shipment: { name: 'Shipment Manager', folder: 'shipment-app', files: ['Code.gs'], findSheet: true, raw: true, follows: true, play: true, google: shipmentGoogle, book: 'Shipment Manager Sheet', props: { INV_MOVED: '1' }, second: { prefix: 'QC/', only: '^PORTAL_(GRN|GRN_LINES|DN_LINES|DN)$', id: /QC_TRACKER_SS_ID = "([^"]+)"/ } },
  // The Karigar app. passOn: after the switch the old link still passes these requests on (TravalBook's cuttings, known by its own secret).
  production: { name: 'Production', folder: 'production-app', files: ['Code.gs'], findSheet: true, raw: true, props: { INV_MOVED: '1' }, stub: ['syncInventory', 'onEdit', 'onOpen', 'setup', 'api', 'clearCache'], passOn: 'p.dt', asks: "dashboard, machines, orders, counts, stock, payroll, everybody's payslips and ledgers, and every cell of TABS tabs",
    how: 'Please close the app and open it again. On a computer open __NEW__' },
  // raw: the app's own Code.gs runs on Cloudflare: whole tabs, photos several at a time, and both servers answer the same questions (check.js).
  attendance: { name: 'Attendance', folder: 'attendance-app', sheet: '1GKe-IyGPE5sD4fgks_BBxaJRHUC8N6YBW8LjTXBfbMU', raw: true, stub: ['autoCheckout', 'onSheetChange', 'onEdit'], reload: ['getHome', 'getMyMonth', 'myRequests', 'proxyList', 'adminToday', 'adminDashboard', 'adminMonth', 'adminSummary', 'publicInfo'], how: 'Please close the app and open it again in 2 minutes. On a computer open __NEW__' },
};
// Private Sheets: an ID opens nothing by itself. findSheet: this Sheet can be opened by anyone who has its link, so its ID must never be
// written here or in a log. Google is asked which Sheet the old app's script belongs to.
const env = process.env, [app, mode] = process.argv.slice(2), A = APPS[app], NAME = 'Travalate mover (Cloudflare)', ID = /^[\w-]{20,}$/, WAIT = Number(env.WAIT) || 8000;
const stop = m => { console.log('::error::' + m); process.exit(1); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const say = m => { console.log(m); if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, m + '\n\n'); };
if (!A || !['setup', 'test', 'live', ...(A && A.play ? ['look', 'back', 'rehearse', 'rehearse-new-copy'] : [])].includes(mode)) stop('Unknown app or mode.');
const { files: followFiles, keyIn, nameIn, put, takeOut, MAIN, original } = A.google || {}, code0 = () => { if (A.google === shipmentGoogle && !(String(env.SHARED_SECRET || '').length >= 16)) throw new Error('The secret TRAVALATE_SHARED_SECRET is missing.'); return original(env.SHARED_SECRET); }; // what lies in Google before the switch
if (A.follows && mode !== 'look' && mode !== 'setup') { // the keys of a live app must never be replaced
  const l = await fetch((env.WORKER_TEST_URL || `https://${app}.travalate.workers.dev`) + '/live').then(r => r.json()).catch(() => null); if (!l || !l.ok) stop('The new server does not answer.');
  if (l.live && mode !== 'back') stop('The app is live already: nothing was changed.'); if (!l.live && mode === 'back') stop('The app is not live on Cloudflare: nothing to bring back.');
}
if (A.notAfter && mode === 'live') { // night jobs: not between 23:00 and 00:20, India time, and not on the 1st of a month
  const t = new Date((Number(env.NOW) || Date.now()) + 198e5), h = t.getUTCHours();
  if (h >= A.notAfter || (h === 0 && t.getUTCMinutes() < 20) || t.getUTCDate() === 1) stop('Not now: the night jobs of the old app come first. Any time from 0:20 to 23:00, but not on the 1st.');
}
const dir = mkdtempSync(join(tmpdir(), 'move-')), tool = f => new URL(f, import.meta.url), secret = () => { const s = randomBytes(32).toString('hex'); console.log('::add-mask::' + s); return s; };
function run(cwd, what, ...args) { // throws, so that a closed app can be opened again
  try { const out = execFileSync('clasp', ['--json', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), at = out.search(/[[{]/); return at < 0 ? null : JSON.parse(out.slice(at)); }
  catch (e) { throw new Error(what + ' failed: ' + String(e.stderr || e.message).trim().split('\n').slice(-2).join(' ').slice(0, 200)); }
}
/** POST to an Apps Script web app and wait up to 7 minutes for the answer (curl follows Google's redirect the right way). */
function post(url, body) {
  const [f, a] = curl(url, body); try { return JSON.parse(execFileSync('curl', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 5e7 })); } catch { return null; } finally { rmSync(f, { force: true }); }
}
/** The same, but several at a time. */
const postLater = (url, body) => new Promise(r => { const [f, a] = curl(url, body); execFile('curl', a, { maxBuffer: 5e7 }, (e, out) => { rmSync(f, { force: true }); try { r(JSON.parse(out)); } catch { r(null); } }); });
let nth = 0;
function curl(url, body) {
  const f = join(dir, `body${++nth}.json`), c = join(dir, 'curl' + createHash('md5').update(url).digest('hex') + '.txt'); writeFileSync(f, JSON.stringify(body), { mode: 0o600 }); writeFileSync(c, `url = "${url}"\n`, { mode: 0o600 });
  return [f, ['-sS', '-L', '--max-time', '420', '-H', 'Content-Type: text/plain', '--data-binary', '@' + f, '-K', c]];
}

if (mode === 'look') { // only reads the old app's project: is it what this repo says, and what else uses the app's functions? Names only.
  const g = join(dir, 'look'); mkdirSync(g); run(g, 'Opening the old app', 'clone', env.OLD_APP_ID, '--rootDir', '.'); const all = readdirSync(g).filter(f => /\.(js|gs|html|json)$/.test(f) && f !== '.clasp.json').sort(), read = f => readFileSync(join(g, f), 'utf8').replace(/\r\n/g, '\n');
  const repo = code0(), fns = [...repo.matchAll(/^(?:function|const|let|var) (\w+)/gm)].map(m => m[1]), m = JSON.parse(read('appsscript.json'));
  for (const f of all) { const t = read(f), mine = f.replace(/\.\w+$/, '') === A.files[0].replace(/\.gs$/, ''); console.log(`${f}: ${mine ? (t.trim() === repo.trim() ? 'the same as in GitHub' : 'NOT the same as in GitHub') : 'uses: ' + ([...new Set(fns.filter(n => new RegExp('\\b' + n + '\\b').test(t.replace(/\/\*[^]*?\*\/|\/\/.*$/gm, ''))))].join(', ') || 'nothing')}${!mine && /\.(js|gs)$/.test(f) ? '; has: ' + [...t.matchAll(/^(?:function|const|let|var) (\w+)/gm)].map(x => x[1]).join(', ') : ''}`); }
  console.log('Permissions written in the project: ' + ((m.oauthScopes || []).map(s => s.split('/').pop()).join(', ') || 'none (worked out by Google)') + '; time zone ' + m.timeZone + '; web app ' + JSON.stringify(m.webapp || null)); process.exit(0);
}
if (A.findSheet) {
  if (!ID.test(env.OLD_APP_ID || '')) stop('The secret with the old app\'s script ID is missing.');
  try {
    const all = JSON.parse(readFileSync(join(homedir(), '.clasprc.json'), 'utf8')), c = (all.tokens && all.tokens.default) || { ...(all.token || {}), client_id: (all.oauth2ClientSettings || {}).clientId, client_secret: (all.oauth2ClientSettings || {}).clientSecret };
    const t = await fetch(env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: c.client_id, client_secret: c.client_secret, refresh_token: c.refresh_token, grant_type: 'refresh_token' }) }).then(r => r.json());
    if (!t.access_token) throw new Error('no sign-in'); console.log('::add-mask::' + t.access_token);
    const sheetOf = async script => { const p = await fetch((env.GOOGLE_SCRIPT_API || 'https://script.googleapis.com/v1/projects/') + script, { headers: { Authorization: 'Bearer ' + t.access_token } }).then(r => r.json()); if (!ID.test(p.parentId || '')) throw new Error('no Sheet came back'); console.log('::add-mask::' + p.parentId); return p.parentId; };
    A.sheet = await sheetOf(env.OLD_APP_ID); if (A.second) A.second.sheet = A.second.id ? A.second.id.exec(readFileSync(tool(`../../${A.folder}/Code.gs`), 'utf8'))[1] : await sheetOf(env.SECOND_APP_ID);
  } catch (e) { stop('Google did not say which Sheet the old app belongs to: ' + e.message.slice(0, 80)); }
}

// 1. The mover
const mine = run(dir, 'Looking for the mover', 'list-scripts').filter(s => s.name === NAME);
if (mine.length > 1) stop(`There are ${mine.length} projects called "${NAME}". Delete the ones you do not use, then run this again.`);
let id = mine[0] && mine[0].id;
if (!id) { mkdirSync(join(dir, 'new')); id = run(dir, 'Making the mover', 'create-script', '--type', 'standalone', '--title', NAME, '--rootDir', 'new').scriptId; say('Made: ' + NAME); }
if (!ID.test(id)) stop('No project ID came back.');
const SECRET = secret(), FOLLOW_KEY = mode === 'live' && A.follows ? secret() : '', src = join(dir, 'mover', 'src'); mkdirSync(src, { recursive: true });
for (const f of ['Mover.gs', 'appsscript.json']) cpSync(tool('../google-mover/' + f), join(src, f));
cpSync(tool('copy-from-sheet.gs'), join(src, 'Copy.gs')); if (A.play) cpSync(tool('../google-follow/Follow.gs'), join(src, 'Follow.gs'));
if (A.raw) writeFileSync(join(src, 'App.gs'), wrap(app, (A.files || ['Code.gs']).map(f => tool(`../../${A.folder}/${f}`).pathname).join(','), 'function app_'));
writeFileSync(join(src, 'Config.gs'), '// Written by GitHub, new with every run.\nvar MOVER = ' + JSON.stringify({ SECRET, CHECK_SHEET: A.sheet, ...(A.book && app !== 'planner' ? { NAME: A.book } : {}), ...(A.second ? { SECOND: A.second.sheet, SECOND_ONLY: A.second.only } : {}) }) + ';\n');
writeFileSync(join(dir, 'mover', '.clasp.json'), JSON.stringify({ scriptId: id, rootDir: 'src' }));
const deploy = (cwd, what, dep) => { run(cwd, 'Uploading ' + what, 'push', '--force'); const d = run(cwd, 'Deploying ' + what, 'create-deployment', '--description', what, ...(dep ? ['--deploymentId', dep] : [])); if (!d || !ID.test(d.deploymentId) || !d.versionNumber) throw new Error(what + ': no version came back.'); return d; };
const had = run(join(dir, 'mover'), 'Reading the deployments', 'list-deployments').filter(d => d.versionNumber)[0];
const mover = `https://script.google.com/macros/s/${deploy(join(dir, 'mover'), 'the mover', had && had.deploymentId).deploymentId}/exec`; console.log('::add-mask::' + mover);
const MOVER = env.MOVER_TEST_URL || mover;
let ready = false; for (let i = 0, k = 0; k < 3 && i < 50 && !ready; i++) { if (i) await sleep(WAIT); const r = post(MOVER, { secret: SECRET, do: 'ready' }) || {}; ready = r.ok === true; if (r.error !== 'BUSY') k++; } // BUSY: a stopped run is still finishing in Google, at most 6 minutes
if (!ready) { say(`One step left for Pramil: open https://script.google.com/d/${id}/edit , choose "allow", press Run and allow the permissions.`); process.exit(mode === 'setup' ? 0 : 1); }
say('✅ The mover is ready.'); if (mode === 'setup') process.exit(0);

// 2. Copying
const rehearse = mode.startsWith('rehearse');
const WORKER_URL = `https://${app}.travalate.workers.dev`, IMPORT_SECRET = secret();
const install = step => execFileSync('node', [tool('install.mjs').pathname, step, app], { stdio: 'inherit', env: { ...env, IMPORT_SECRET, ...(mode.startsWith('rehearse') ? { FOLLOW_URL: MOVER, FOLLOW_SECRET: SECRET } : FOLLOW_KEY ? { FOLLOW_URL: env.OLD_TEST_URL || `https://script.google.com/macros/s/${env.OLD_DEPLOYMENT_ID}/exec`, FOLLOW_SECRET: FOLLOW_KEY } : {}) } });
/** Runs the copy until it is complete. Gives '' when everything is the same, otherwise what is wrong (without numbers). */
async function copy(live, S = A) {
  let none = 0;
  for (let i = 0; i < 40; i++) {
    const r = post(MOVER, { secret: SECRET, do: 'copy', live, SHEET_ID: S.sheet, sandbox: rehearse && S === A, only: S.only, prefix: S.prefix, add: S !== A, formulas: S.formulas === true, WORKER_URL, IMPORT_SECRET }), err = r ? String(r.error || '') : 'BUSY', notes = (r && r.notes) || []; if (!r && ++none > 4) return 'Google gave no answer five times.';
    if (/The app is live/.test(err)) return live && i ? '' : 'The app is live already.'; // its last answer was lost on the way
    if (/^BUSY$|^\w+: Not allowed\.$/.test(err) || /did not answer/.test(err)) { if (i > 30) return 'No answer from the mover or the server.'; await sleep(WAIT * 2); continue; }
    if (notes.includes('MORE')) { console.log('Still copying files…'); continue; }
    const wrong = notes.filter(n => /^NOT EQUAL|^Files not copied/.test(n)).map(n => (/^NOT/.test(n) ? 'Rows differ in: ' + [...n.matchAll(/(\w+): Sheet/g)].map(m => m[1]).join(', ') : 'Files that could not be copied: ' + n.split(' | ').length));
    if (wrong.length) return wrong.join('. ');
    if (err) return 'The copy stopped: ' + err.replace(/\d{3,}/g, '#').slice(0, 200);
    if (!notes.some(n => /^All rows match/.test(n)) || (live && !notes.some(n => /is LIVE/.test(n)))) return 'The copy gave no clear answer.';
    return '';
  }
  return 'The copy did not finish.';
}

/** What the new server is asked directly (same secret). Several tries: the secret needs a moment to arrive everywhere. */
async function server(step, body = {}, tries = 8) {
  for (let i = 0; ; i++) {
    const r = await fetch((env.WORKER_TEST_URL || WORKER_URL) + '/import/' + step, { method: 'POST', headers: { 'X-Secret': IMPORT_SECRET }, body: JSON.stringify(body) }).then(x => x.json()).catch(() => null);
    if (r && r.ok) return r.result;
    if (i >= tries) throw new Error('The new server did not answer: ' + step + (r && r.error ? ' (' + String(r.error).slice(0, 160) + ')' : '')); await sleep(WAIT);
  }
}
/** The same questions to both servers, on the same data. '' = every answer is the same. */
async function compare(loose = false) {
  const old = await asked({ do: 'check', SHEET_ID: A.sheet, sandbox: rehearse, loose }), now = await server('check', { loose });
  if (!old || !old.ok) return 'The old side could not be asked: ' + String((old && old.error) || 'no answer').slice(0, 150);
  const names = [...new Set([...Object.keys(old.check), ...Object.keys(now)])], bad = names.filter(n => old.check[n] !== now[n]);
  if (bad.length) return `Not the same (${bad.length} of ${names.length}): ` + bad.slice(0, 12).join(', ');
  const what = A.asks ? A.asks.replace('TABS', now.tabs) : app === 'shipment' ? `dashboard, shipments, POs, invoices, PODs, and every cell and note of ${now.tabs} tabs` : app === 'planner' ? `dashboard, RO Log, stock, plans, and every cell, note and formula of ${now.tabs} tabs` : now.tabs ? `stock, dashboard, reports, entries, and every cell and note of ${now.tabs} tabs` : `payroll, summary, register and export of ${now.months} months, everybody's month and payslip`;
  say(`✅ ${names.filter(n => !['tabs', 'people', 'months'].includes(n)).length} questions to the old and the new server (${what}): all answers the same.`); return '';
}
async function photos() {
  for (let round = 0; round < 6; round++) {
    const { files } = await server('wanted'); if (!files.length) return '';
    console.log(`Photos to copy: ${files.length}`); let failed = 0, gone = 0; const parts = []; for (let i = 0; i < files.length; i += 40) parts.push(files.slice(i, i + 40));
    const one = async () => { for (let p; (p = parts.shift());) { const r = await postLater(MOVER, { secret: SECRET, do: 'files', ids: p, WORKER_URL, IMPORT_SECRET }); if (r && r.ok) { failed += r.files.failed; gone += r.files.gone; } else failed += p.length; } };
    await Promise.all(Array.from({ length: 8 }, one));
    if (!failed) { say(`✅ Photos copied${gone ? ` (${gone} were already deleted in Drive)` : ''}.`); return ''; }
    await sleep(WAIT);
  }
  return 'Some photos could not be copied.';
}
/** Settings that the app keeps outside its Sheet (never logins or keys); the shared secret of the apps comes from GitHub. */
async function settings() {
  const url = env.OLD_TEST_URL || `https://script.google.com/macros/s/${env.OLD_DEPLOYMENT_ID}/exec`, r = post(url, { action: 'moveSettings', secret: env.SHARED_SECRET });
  if (!r || !r.success) return 'The settings could not be read from the live app.';
  if (r.settings.SHIP_SHEET_ID) console.log('::add-mask::' + r.settings.SHIP_SHEET_ID);
  await server('props', { ...r.settings, TI_SECRET: env.SHARED_SECRET, INV_MOVED: '1' }); say(`✅ Settings copied${r.settings.SHIP_SHEET_ID ? '' : ' (no link to the Shipment Manager)'}.`); return '';
}
async function copyRaw(closed = false) {
  let wrong = '';
  for (let i = 0; i < 3; i++) { wrong = await copy(false) || await compare() || (A.second ? await copy(false, A.second) : '') || (A.settings && !closed ? await settings() : ''); if (!wrong && A.props) await server('props', A.props); if (!wrong) return photos(); console.log(wrong + ' Trying again: somebody may have used the app just now.'); }
  return wrong;
}

// 3. The old app: closed with a page that shows the new address, or opened again with its own code
const gas = join(dir, 'old'), NEW = env.OLD_APP_ID, OLD_URL = env.OLD_TEST_URL || `https://script.google.com/macros/s/${env.OLD_DEPLOYMENT_ID}/exec`;
const own = f => readFileSync(tool(`../../${A.folder}/${f}`), 'utf8');
function download() {
  mkdirSync(gas); run(gas, 'Opening the old app', 'clone', NEW, '--rootDir', '.');
  const files = readdirSync(gas).filter(f => /\.(js|gs|html)$/.test(f)).sort();
  const main = files.filter(f => !f.endsWith('.html') && (A.api ? new RegExp('const ' + A.api + ' = \\{') : /API_FUNCTIONS = \{/).test(readFileSync(join(gas, f), 'utf8'))), rest = files.filter(f => !f.endsWith('.html') && !main.includes(f)), known = (A.files || []).map(f => f.replace(/\.gs$/, ''));
  if (main.length !== 1 || rest.some(f => !known.includes(f.replace(/\.\w+$/, '')))) throw new Error('The old app has other files than expected: ' + files.join(', '));
  if (!JSON.parse(readFileSync(join(gas, 'appsscript.json'), 'utf8')).webapp) throw new Error('The old app has no web-app settings.');
  before = readFileSync(join(gas, main[0]), 'utf8'); others = rest.map(f => [f, readFileSync(join(gas, f), 'utf8')]); return main[0];
}
async function state(closed) { // what does the old link answer?
  for (let i = 0; i < 8; i++) { const r = post(OLD_URL, { fn: 'maintStatus', args: [] }); if (r && (closed ? r.ok === false && / has moved\. /.test(r.error) : r.ok === true)) return true; await sleep(WAIT); }
  return false;
}

/** The last copy with the old app closed, then logins and settings, then live. */
async function finishRaw(KEY, stub) {
  const wrong = await copyRaw(); if (wrong) return wrong;
  const got = post(OLD_URL, { secret: KEY, do: 'props' }); if (!got || !got.ok || !got.props) return 'The logins could not be read from the old app.';
  delete got.props.MAINT_LAST; await server('props', got.props);
  writeFileSync(join(gas, code), stub(false)); deploy(gas, A.name + ' has moved', env.OLD_DEPLOYMENT_ID);
  if (!(await state(true))) return 'The old app does not answer as it should.';
  if (!(await server('finish', { live: true })).live) return 'The new server did not go live.';
  return '';
}
/** The copy of the Sheet follows the new server through many random changes; after every round both are compared cell by cell. */
const asked = async body => { for (let i = 0, none = 0; ; i++) { const t0 = Date.now(), r = post(MOVER, { secret: SECRET, ...body }), s = Math.round((Date.now() - t0) / 1000); if (s > 60) console.log(`${body.do}: Google needed ${s} s${r ? '' : ' and gave no answer'}.`); if (!r) none++; if (i >= 20 || none > 2 || (r && r.error !== 'BUSY')) return r; await sleep(WAIT); } };
async function rehearsal() {
  const cf = async (n, body) => { const r = await server(n, body, 2); return r; }, rounds = Number(env.ROUNDS) || 10, total = {};
  let w = await cf('follow', { on: true });
  try {
    for (let i = 1; i <= rounds; i++) {
      const t0 = Date.now();
      const seed = (Number(env.GITHUB_RUN_NUMBER) || 1) * 100 + i, d = await cf('play', { seed, n: Number(env.ACTIONS) || 14 }); for (const [k, v] of Object.entries(d)) if (k !== 'errors') total[k] = (total[k] || 0) + v; if (d.errors) console.log('Refused: ' + [...new Set(d.errors)].join(' | '));
      for (let k = 0; k < 12; k++) { w = await cf('drain'); if (!w.n) break; await sleep(WAIT); } if (w.n || w.error) return `Round ${i}: the Sheet did not follow (${w.error || 'still waiting'}).`;
      const a = await asked({ do: 'check2' }), b = await cf('check2'); if (!a || !a.ok) return 'The copy of the Sheet could not be asked: ' + String((a && a.error) || 'no answer').slice(0, 150);
      const bad = [...new Set([...Object.keys(a.check), ...Object.keys(b)])].filter(n => a.check[n] !== b[n]); if (bad.length) {
        for (const only of bad.slice(0, 3)) { const x = (await asked({ do: 'check2', only }) || {}).check || {}, y = await cf('check2', { only }), l = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(k => String(x[k]).replace(/^\w+ /, '') !== String(y[k]).replace(/^\w+ /, '')); console.log(`${only}: ${l.length} cells differ (row column: Sheet / app = kind, length, note length, fingerprint): ` + l.slice(0, 12).map(k => `[${k}: ${x[k] || '-'} / ${y[k] || '-'}]`).join(' ')); }
        return `Round ${i} (${seed}): not the same in ` + bad.join(', ');
      }
      console.log(`Round ${i}: ${Object.keys(b).length} tabs the same (${Math.round((Date.now() - t0) / 1000)} s).`);
    }
    const p = await cf('pull'); if (!p.done) return 'What changed in the Sheet could not be fetched.'; const c = await compare(true); if (c) return 'After fetching: ' + c;
  } finally { await cf('follow', { on: false }).catch(() => {}); }
  say(`✅ Rehearsal: ${rounds} rounds, ${Object.entries(total).filter(([k]) => !/^(getBoot|listROs)/.test(k)).reduce((s, [, v]) => s + v, 0)} changes on the new server; the copy of the ${A.book} followed every one. ${Object.entries(total).map(x => x.join(' ')).join(', ')}`); return '';
}
/** The switch of an app whose Sheet follows it. The old project keeps its other files; the app's own code is replaced by what planner-google.mjs or shipment-google.mjs makes. */
const page = () => { mkdirSync(gas); run(gas, 'Opening the old app', 'clone', NEW, '--rootDir', '.'); }, putDeploy = (what, name) => { if (what) put(gas, what); else { takeOut(gas); writeFileSync(nameIn(gas, MAIN), code0()); } deploy(gas, name, env.OLD_DEPLOYMENT_ID); };
async function followLive() {
  page(); if (keyIn(gas) || readFileSync(nameIn(gas, MAIN), 'utf8').replace(/\r\n/g, '\n').trim() !== code0().trim()) throw new Error(`The ${A.name} in Google is not the one in GitHub. Nothing was changed.`);
  const what = shut => followFiles({ fingerprint: print(FOLLOW_KEY), closed: shut }), follow = (step, more) => ({ secret: FOLLOW_KEY, do: 'follow', step, ...more });
  closed = true; putDeploy(what(true), `The ${A.name} is being moved`); if (!(await state(true))) throw new Error('The old app could not be closed.'); say('✅ The old app is closed and shows the new address.');
  const bad = await copyRaw(true); if (bad) return bad;
  let got = null; for (let i = 0; i < 20 && !(got && got.ok); i++) { if (i) await sleep(WAIT); got = post(OLD_URL, { secret: FOLLOW_KEY, do: 'props' }); } if (!got || !got.ok || !got.props || (A.need && !got.props[A.need])) return 'The settings could not be read from the old app.';
  for (const k of Object.keys(got.props)) if (/^(MAINT_LAST$|FOLLOW_)/.test(k)) delete got.props[k]; await server('props', { ...got.props, INV_MOVED: '1' }); if (A.google === shipmentGoogle) { const no = ['GEMINI_API_KEY', 'QZ_PRIVATE_KEY_2', 'PLANNER_API_SECRET'].filter(k => !got.props[k]); say(no.length ? 'Not set in the old app either: ' + no.join(', ') : '✅ The keys for the photo check, the label printer and the Planner came along.'); }
  await server('follow', { on: true }); let a = null; for (let i = 0; i < 20; i++) { a = post(OLD_URL, follow('check2')); if (a && a.error !== 'BUSY') break; await sleep(WAIT); } if (!a || !a.ok) return 'The Sheet does not follow: ' + String((a && a.error) || 'no answer').slice(0, 150);
  const b = await server('check2'), diff = [...new Set([...Object.keys(a.check), ...Object.keys(b)])].filter(n => a.check[n] !== b[n]); if (diff.length) return 'The Sheet and the app are not the same in: ' + diff.join(', ');
  say(`✅ The ${A.book} is connected and follows the app (${Object.keys(b).length} tabs, every cell the same).`);
  putDeploy(what(false), `The ${A.name} has moved`); if (!(await state(true))) return 'The old app does not answer as it should.';
  try { if (!(await server('finish', { live: true })).live) return 'The new server did not go live.'; } catch (e) { const l = await fetch((env.WORKER_TEST_URL || WORKER_URL) + '/live').then(r => r.json()).catch(() => null); if (!l || !l.live) throw e; } // its last answer was lost on the way
  return '';
}
/** Back to Google. The Sheet already has every change; the new server closes, hands over its settings, and the old code goes back in. */
async function followBack() {
  page(); if (!keyIn(gas)) throw new Error(`The ${A.name} in Google has not moved.`); BACK_KEY = keyIn(gas); await server('back', {}, 1); say(`✅ The new server is closed; the ${A.book} has every change and all settings.`);
  try { putDeploy(null, `The ${A.name} is back`); if (!(await state(false))) throw new Error('The old app does not open.'); } catch (e) { const l = await server('back', { undo: true }); put(gas, followFiles({ fingerprint: BACK_KEY, closed: false })); try { deploy(gas, `The ${A.name} has moved`, env.OLD_DEPLOYMENT_ID); } catch { /* it was not changed */ } return e.message + (l.live ? ' The new server is open again.' : ' The new server is NOT open.'); }
  await server('back', { done: true }); say(`✅ The ${A.name} is back on Google, with everything that was done on Cloudflare.`); return '';
}
let before = '', others = [], closed = false, code = '', wrong = '', BACK_KEY = '';
const reopen = async () => { if (A.follows) { await server('follow', { on: false }).catch(() => {}); putDeploy(null, 'the old app'); return state(false); } writeFileSync(join(gas, code), before); others.forEach(([f, t]) => writeFileSync(join(gas, f), t)); deploy(gas, 'the old app', env.OLD_DEPLOYMENT_ID); return state(false); };
try {
  if (rehearse) { const s = post(MOVER, { secret: SECRET, do: 'sandbox', SHEET_ID: A.sheet, fresh: mode === 'rehearse-new-copy' }); if (!s || !s.ok) throw new Error('No copy of the Sheet: ' + ((s && s.error) || 'no answer')); console.log(s.made ? 'A new copy of the Sheet was made.' : 'The copy of the Sheet from before is used.'); }
  install('secrets'); await sleep(WAIT * 6); // a new secret reaches Cloudflare's servers one after the other: a refusal just means again
  if (mode === 'back') wrong = await followBack(); else wrong = A.raw ? await copyRaw() : await copy(false);
  if (!wrong && mode !== 'back') say('✅ Test copy: all rows and files are the same.');
  if (!wrong && rehearse) wrong = await rehearsal();
  if (!wrong && mode === 'live') {
    if (!ID.test(NEW || '') || !ID.test(env.OLD_DEPLOYMENT_ID || '')) throw new Error('The secrets with the old app\'s script ID and deployment ID are missing.');
    if (A.follows) { wrong = await followLive(); if (!wrong) { closed = false; say(`✅ ${A.name} is LIVE on Cloudflare: ${WORKER_URL}`); } }
    else {
    code = download();
    const names = [...own('Code.gs').match(new RegExp((A.api || 'API_FUNCTIONS') + ' = \\{([^}]*)\\}'))[1].matchAll(/\w+/g)].map(m => m[0]);
    const KEY = secret(), at = Date.now(), post1 = 'function doPost(e) { var p = {}; try { p = JSON.parse(e.postData.contents); } catch (err) { /* no matter */ } ' + (A.passOn ? `if (${A.passOn}) return ContentService.createTextOutput(UrlFetchApp.fetch('${WORKER_URL}/exec', { method: 'post', contentType: 'application/json', payload: e.postData.contents, muteHttpExceptions: true }).getContentText()).setMimeType(ContentService.MimeType.JSON); ` : '') + 'return moved_(p); }';
    const stub = withKey => readFileSync(tool('../google-mover/moved.gs.txt'), 'utf8').replace('__POST__', () => (withKey ? readFileSync(tool('../google-mover/export.gs.txt'), 'utf8').replace('__SECRET__', KEY) : post1)).replace('__RELOAD__', JSON.stringify(A.reload || null)).replace('__AT__', at).replace('__HOW__', A.how).replaceAll('__NAME__', A.name).replaceAll('__NEW__', WORKER_URL).replaceAll('__FOLDER__', A.folder).replace('__STUBS__', () => names.map(n => `function ${n}() { throw new Error(MOVED); }`).concat((A.stub || []).map(n => `function ${n}() {}`)).join('\n'));
    writeFileSync(join(gas, code), stub(A.raw)); others.forEach(([f]) => writeFileSync(join(gas, f), '// Moved to Cloudflare with the rest of the app.\n')); closed = true; deploy(gas, A.name + ' has moved', env.OLD_DEPLOYMENT_ID);
    if (!(await state(true))) throw new Error('The old app could not be closed.');
    say('✅ The old app is closed and shows the new address.');
    wrong = A.raw ? await finishRaw(KEY, stub) : await copy(true);
    if (!wrong) { closed = false; say(`✅ ${A.name} is LIVE on Cloudflare: ${WORKER_URL}`); }
    }
  }
} catch (e) { wrong = e.message; }
if (closed) { let back = false; try { back = await reopen(); } catch (e) { console.log(e.message); } say(back ? 'The old app is open again. Nothing has moved.' : '⚠️ The old app could NOT be opened again by itself: do it now.'); }
try { install('forget'); } catch { console.log('::warning::IMPORT_SECRET is still in Cloudflare.'); }
if (wrong) stop(wrong);
