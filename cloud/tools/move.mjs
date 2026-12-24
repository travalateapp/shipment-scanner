// Used by .github/workflows/move-app.yml. Moves an app's data from Google to Cloudflare. Never prints a secret or how many rows there are.
//   node tools/move.mjs cashbook setup     makes or updates the mover (google-mover/) and says if it still needs the one Allow
//   node tools/move.mjs cashbook test      a test copy. The old app is not touched
//   node tools/move.mjs cashbook live      test copy → old app closed → last copy → live. Anything wrong: the old app is opened again
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const APPS = { cashbook: { name: 'Cash Book', folder: 'cashbook-app', sheet: '105L7SMkPJSoIxJh8gPxSiLFvIMT0JYGT3TC1p92GJ4Y' } }; // private Sheets: an ID opens nothing by itself
const env = process.env, [app, mode] = process.argv.slice(2), A = APPS[app], NAME = 'Travalate mover (Cloudflare)', ID = /^[\w-]{20,}$/, WAIT = Number(env.WAIT) || 8000;
const stop = m => { console.log('::error::' + m); process.exit(1); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const say = m => { console.log(m); if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, m + '\n\n'); };
if (!A || !['setup', 'test', 'live'].includes(mode)) stop('Unknown app or mode.');
const dir = mkdtempSync(join(tmpdir(), 'move-')), tool = f => new URL(f, import.meta.url), secret = () => { const s = randomBytes(32).toString('hex'); console.log('::add-mask::' + s); return s; };
function run(cwd, what, ...args) { // throws, so that a closed app can be opened again
  try { const out = execFileSync('clasp', ['--json', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), at = out.search(/[[{]/); return at < 0 ? null : JSON.parse(out.slice(at)); }
  catch (e) { throw new Error(what + ' failed: ' + String(e.stderr || e.message).trim().split('\n').slice(-2).join(' ').slice(0, 200)); }
}
/** POST to an Apps Script web app and wait up to 7 minutes for the answer (curl follows Google's redirect the right way). */
function post(url, body) {
  const f = join(dir, 'body.json'), c = join(dir, 'curl.txt'); writeFileSync(f, JSON.stringify(body), { mode: 0o600 }); writeFileSync(c, `url = "${url}"\n`, { mode: 0o600 });
  try { return JSON.parse(execFileSync('curl', ['-sS', '-L', '--max-time', '420', '-H', 'Content-Type: text/plain', '--data-binary', '@' + f, '-K', c], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 5e7 })); } catch { return null; }
}

// 1. The mover
const mine = run(dir, 'Looking for the mover', 'list-scripts').filter(s => s.name === NAME);
if (mine.length > 1) stop(`There are ${mine.length} projects called "${NAME}". Delete the ones you do not use, then run this again.`);
let id = mine[0] && mine[0].id;
if (!id) { mkdirSync(join(dir, 'new')); id = run(dir, 'Making the mover', 'create-script', '--type', 'standalone', '--title', NAME, '--rootDir', 'new').scriptId; say('Made: ' + NAME); }
if (!ID.test(id)) stop('No project ID came back.');
const SECRET = secret(), src = join(dir, 'mover', 'src'); mkdirSync(src, { recursive: true });
for (const f of ['Mover.gs', 'appsscript.json']) cpSync(tool('../google-mover/' + f), join(src, f));
cpSync(tool('copy-from-sheet.gs'), join(src, 'Copy.gs'));
writeFileSync(join(src, 'Config.gs'), '// Written by GitHub, new with every run.\nvar MOVER = ' + JSON.stringify({ SECRET, CHECK_SHEET: A.sheet }) + ';\n');
writeFileSync(join(dir, 'mover', '.clasp.json'), JSON.stringify({ scriptId: id, rootDir: 'src' }));
const deploy = (cwd, what, dep) => { run(cwd, 'Uploading ' + what, 'push', '--force'); const d = run(cwd, 'Deploying ' + what, 'create-deployment', '--description', what, ...(dep ? ['--deploymentId', dep] : [])); if (!d || !ID.test(d.deploymentId) || !d.versionNumber) throw new Error(what + ': no version came back.'); return d; };
const had = run(join(dir, 'mover'), 'Reading the deployments', 'list-deployments').filter(d => d.versionNumber)[0];
const mover = `https://script.google.com/macros/s/${deploy(join(dir, 'mover'), 'the mover', had && had.deploymentId).deploymentId}/exec`; console.log('::add-mask::' + mover);
const MOVER = env.MOVER_TEST_URL || mover;
let ready = false; for (let i = 0; i < 3 && !ready; i++) { if (i) await sleep(WAIT); ready = (post(MOVER, { secret: SECRET, do: 'ready' }) || {}).ok === true; }
if (!ready) { say(`One step left for Pramil: open https://script.google.com/d/${id}/edit , choose "allow", press Run and allow the permissions.`); process.exit(mode === 'setup' ? 0 : 1); }
say('✅ The mover is ready.'); if (mode === 'setup') process.exit(0);

// 2. Copying
const WORKER_URL = `https://${app}.travalate.workers.dev`, IMPORT_SECRET = secret();
const install = step => execFileSync('node', [tool('install.mjs').pathname, step, app], { stdio: 'inherit', env: { ...env, IMPORT_SECRET } });
/** Runs the copy until it is complete. Gives '' when everything is the same, otherwise what is wrong (without numbers). */
async function copy(live) {
  for (let i = 0; i < 40; i++) {
    const r = post(MOVER, { secret: SECRET, do: 'copy', live, SHEET_ID: A.sheet, WORKER_URL, IMPORT_SECRET }), err = r ? String(r.error || '') : 'BUSY', notes = (r && r.notes) || [];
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

// 3. The old app: closed with a page that shows the new address, or opened again with its own code
const gas = join(dir, 'old'), NEW = env.OLD_APP_ID, OLD_URL = env.OLD_TEST_URL || `https://script.google.com/macros/s/${env.OLD_DEPLOYMENT_ID}/exec`;
const own = f => readFileSync(tool(`../../${A.folder}/${f}`), 'utf8');
function download() {
  mkdirSync(gas); run(gas, 'Opening the old app', 'clone', NEW, '--rootDir', '.');
  const files = readdirSync(gas).filter(f => /\.(js|gs|html)$/.test(f)).sort();
  if (files.join() !== 'Code.js,Index.html' && files.join() !== 'Code.gs,Index.html') throw new Error('The old app has other files than expected: ' + files.join(', '));
  if (!JSON.parse(readFileSync(join(gas, 'appsscript.json'), 'utf8')).webapp) throw new Error('The old app has no web-app settings.');
  return files[0];
}
async function state(closed) { // what does the old link answer?
  for (let i = 0; i < 8; i++) { const r = post(OLD_URL, { fn: 'maintStatus', args: [] }); if (r && (closed ? r.ok === false && / has moved\. /.test(r.error) : r.ok === true)) return true; await sleep(WAIT); }
  return false;
}

let closed = false, code = '', wrong = '';
const reopen = async () => { writeFileSync(join(gas, code), own('Code.gs')); deploy(gas, 'the old app', env.OLD_DEPLOYMENT_ID); return state(false); };
try {
  install('secrets'); await sleep(WAIT * 6); // a new secret reaches Cloudflare's servers one after the other: a refusal just means again
  wrong = await copy(false);
  if (!wrong) say('✅ Test copy: all rows and files are the same.');
  if (!wrong && mode === 'live') {
    if (!ID.test(NEW || '') || !ID.test(env.OLD_DEPLOYMENT_ID || '')) throw new Error('The secrets with the old app\'s script ID and deployment ID are missing.');
    code = download();
    const names = [...own('Code.gs').match(/API_FUNCTIONS = \{([^}]*)\}/)[1].matchAll(/\w+/g)].map(m => m[0]);
    const text = readFileSync(tool('../google-mover/moved.gs.txt'), 'utf8').replaceAll('__NAME__', A.name).replaceAll('__NEW__', WORKER_URL).replaceAll('__FOLDER__', A.folder).replace('__STUBS__', () => names.map(n => `function ${n}() { throw new Error(MOVED); }`).join('\n'));
    writeFileSync(join(gas, code), text); closed = true; deploy(gas, A.name + ' has moved', env.OLD_DEPLOYMENT_ID);
    if (!(await state(true))) throw new Error('The old app could not be closed.');
    say('✅ The old app is closed and shows the new address.');
    wrong = await copy(true);
    if (!wrong) { closed = false; say(`✅ ${A.name} is LIVE on Cloudflare: ${WORKER_URL}`); }
  }
} catch (e) { wrong = e.message; }
if (closed) { let back = false; try { back = await reopen(); } catch (e) { console.log(e.message); } say(back ? 'The old app is open again. Nothing has moved.' : '⚠️ The old app could NOT be opened again by itself: do it now.'); }
try { install('forget'); } catch { console.log('::warning::IMPORT_SECRET is still in Cloudflare.'); }
if (wrong) stop(wrong);
