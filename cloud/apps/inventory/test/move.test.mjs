// The test copy of the Inventory with stand-ins for Google and clasp, and the real new server.
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventory, made } from './worker.mjs';
import { fakeClasp } from '../../../test/clasp.mjs';
import { runScript } from '../../../test/run-script.mjs';
process.env.TZ = 'Asia/Kolkata'; const done = m => console.log('ok  ' + m), here = f => new URL('../../../' + f, import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), 'mvi-')), OLD = { id: 'O'.repeat(40), dep: 'P'.repeat(50) };
const SHEET = 'SECRETSHEET' + 'z'.repeat(30), stage = fakeClasp(dir, { [OLD.id]: { 'Code.js': 'x', 'appsscript.json': '{}' } }), clasp = stage.get;
const m = made(new Date(Date.now() + 198e5).toISOString().slice(0, 10), 5), sheets = Object.fromEntries(Object.entries(m.tabs).map(([n, d]) => [n, { d, notes: Object.fromEntries((m.notes[n] || []).map((r, i) => [i, Object.fromEntries(Object.entries(r).filter(x => x[1]))])) }]));
const before = JSON.stringify(sheets), neu = await inventory(), books = { [SHEET]: sheets }; let secrets = {}, breakIt = null;
const toWorker = async (path, o = {}) => { const h = { ...o.headers }; h['X-Secret'] = secrets.IMPORT_SECRET && h['X-Secret'] === secrets.IMPORT_SECRET ? 'i'.repeat(32) : 'x'; if (breakIt && path === '/import/rows') o = { ...o, body: String(o.body).replace(...breakIt) }; return neu.http(path, { ...o, headers: h }); };
const text = { ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }, Session: { getScriptTimeZone: () => 'Asia/Kolkata' } };
const server = http.createServer((q, s) => { let b = ''; q.on('data', d => (b += d)).on('end', async () => {
  try {
    const j = (x, c = 200) => { s.writeHead(c, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(x)); };
    if (q.url === '/token') return j({ access_token: /refresh_token=e/.test(b) ? 'tok' : '' }); if (q.url.startsWith('/projects/')) return j(q.headers.authorization === 'Bearer tok' && q.url.endsWith(OLD.id) ? { parentId: SHEET } : {});
    if (q.url === '/mover') { const p = clasp().projects['M'.repeat(40)], f = join(dir, 'mover' + Math.random() + '.js'), log = []; writeFileSync(f, ['Config.gs', 'Copy.gs', 'App.gs', 'Mover.gs'].map(n => p[n]).join('\n') + `\nfunction T() { Logger.log(doPost({ postData: { contents: ${JSON.stringify(b)} } })); }`); await runScript(f, 'T', { props: {}, books, http: toWorker, log, driveFile: () => null, extra: { ...text, DriveApp: { getRootFolder: () => ({ getName: () => 'x' }), getFileById: () => null } } }); return s.end(log.at(-1)); }
    if (q.url.startsWith('/import/')) { const r = await toWorker(q.url, { method: 'POST', headers: { 'X-Secret': q.headers['x-secret'] }, body: b }); return s.end(await r.text()); }
    const u = q.url.replace(/^.*accounts\/\w+/, ''), m = u.match(/secrets\/(\w+)$/); if (m && q.method === 'DELETE') { delete secrets[m[1]]; return j({ success: true }); }
    if (u.endsWith('/secrets')) { if (q.method === 'PUT') { const x = JSON.parse(b); secrets[x.name] = x.text; return j({ success: true, result: {} }); } return j({ success: true, result: [] }); } j({ success: false, errors: [] }, 404);
  } catch (e) { console.error(e); s.writeHead(500); s.end('x'); } }); });
await new Promise(r => server.listen(0, r)); const at = 'http://127.0.0.1:' + server.address().port;
const move = mode => new Promise(r => execFile('node', [here('tools/move.mjs'), 'inventory', mode], { env: { PATH: stage.bin + ':' + process.env.PATH, HOME: dir, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', WAIT: '1', CLOUDFLARE_API: at, WORKER_TEST_URL: at, CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), MOVER_TEST_URL: at + '/mover', OLD_TEST_URL: at + '/old', GOOGLE_TOKEN_URL: at + '/token', GOOGLE_SCRIPT_API: at + '/projects/', OLD_APP_ID: OLD.id, OLD_DEPLOYMENT_ID: OLD.dep } }, (e, out, err) => r({ code: e ? e.code : 0, out: out.split('\n').filter(l => !l.startsWith('::add-mask::')).join('\n'), err })));
writeFileSync(join(dir, '.clasprc.json'), JSON.stringify({ tokens: { default: { client_id: 'c', client_secret: 'd', refresh_token: 'e' } } }));
let r = await move('test'); assert.doesNotMatch(r.out, /SECRETSHEET/); assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /questions to the old and the new server .*all answers the same/); assert.match(r.out, /all rows and files are the same/); assert.ok(!secrets.IMPORT_SECRET); assert.equal(JSON.stringify(sheets), before); assert.doesNotMatch(r.out, /Asha|TR-|2222|[0-9a-f]{40}/); console.log(r.out.split('\n').filter(l => /questions/.test(l)).join('')); done('test copy: every cell, note and answer the same; the Sheet and the old app untouched');
for (const [what, b] of [['note', [/\| \+5 \(In\)/, '| +6 (In)']], ['number', [/"Out","TR-Belt-(\d+)",(\d)/, '"Out","TR-Belt-$1",9$2']]]) { breakIt = b; r = await move('test'); assert.equal(r.code, 1, what); assert.match(r.out, /Not the same \(\d+ of \d+\): /); } breakIt = null; done('one wrong note or one wrong number is found');
r = await move('live'); assert.equal(r.code, 1); assert.match(r.out, /not ready yet/); assert.equal(clasp().projects[OLD.id]['Code.js'], 'x'); assert.ok(!clasp().deps[OLD.id]); done('the real switch is locked; the old app is never touched');
await neu.stop(); process.exit(0);
