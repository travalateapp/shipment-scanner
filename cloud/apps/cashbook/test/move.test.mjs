// The whole move, with stand-ins for Google, clasp and Cloudflare's settings, and the real new server: test copy, switch, and
// what happens when something goes wrong half-way. Also: the nightly copy of a second app, and going back.
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { oldBackend } from '../../../test/apps-script.mjs';
import { worker } from '../../../test/worker.mjs';
import { runScript } from '../../../test/run-script.mjs';
const SRC = process.argv[2] || '../cashbook-app/Code.gs', done = m => console.log('ok  ' + m), here = f => new URL('../../../' + f, import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'mv-')), SHEET = '105L7SMkPJSoIxJh8gPxSiLFvIMT0JYGT3TC1p92GJ4Y', OLD = { id: 'O'.repeat(40), dep: 'P'.repeat(50) };
const old = oldBackend(SRC, 'Drive_'), C = (fn, ...args) => { const r = old.call({ fn, args }); assert.ok(r.ok, fn + ' ' + r.error); return r.result; };
const boss = C('setupOwner', 'Travalate', 'Boss', '1234').users[0].id, T = C('login', boss, '1234', '2026-12-01', '2026-12-31').token, bill = C('uploadAttachment', T, { name: 'bill.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF 1').toString('base64') });
const e1 = C('saveEntry', T, { type: 'IN', amount: 500.25, date: '2026-12-05', time: '09:15', partyName: 'Meena', mode: 'Cash', attachments: [bill] }); C('saveUser', T, { name: 'Ravi', role: 'STAFF', pin: '4321' });
const S = C('login', C('listUsers', T).find(u => u.name === 'Ravi').id, '4321', '2026-12-01', '2026-12-31').token; C('createEditRequest', S, e1.id, 'EDIT', { ...e1, attachments: [bill], amount: 400 }, 'wrong');
// Stand-in clasp: remembers what is uploaded. A deployment runs the files uploaded last.
mkdirSync(join(dir, 'bin')); const state = join(dir, 'clasp.json'); writeFileSync(state, JSON.stringify({ scripts: [], projects: { [OLD.id]: { 'Code.js': readFileSync(SRC, 'utf8'), 'Index.html': '<p>', 'appsscript.json': '{"webapp":{"access":"ANYONE_ANONYMOUS"}}' } }, deps: {}, v: 0, fail: '' }));
writeFileSync(join(dir, 'bin', 'clasp'), `#!/usr/bin/env node
const fs=require('fs'),p=require('path'),F=${JSON.stringify(state)},s=JSON.parse(fs.readFileSync(F)),a=process.argv.slice(3),out=x=>console.log(JSON.stringify(x,null,2)),proj=()=>JSON.parse(fs.readFileSync('.clasp.json'));
const at=n=>a[a.indexOf(n)+1];
if(s.fail&&a.join(' ').includes(s.fail)){console.error('Something went wrong');process.exit(1)}
if(a[0]==='list-scripts')out(s.scripts);
if(a[0]==='create-script'){const id='M'.repeat(40);s.scripts.push({id,name:at('--title')});out({scriptId:id})}
if(a[0]==='clone'){for(const[f,t]of Object.entries(s.projects[a[1]]))fs.writeFileSync(f,t);fs.writeFileSync('.clasp.json',JSON.stringify({scriptId:a[1],rootDir:'.'}));out({scriptId:a[1],files:[]})}
if(a[0]==='push'){const c=proj(),r=p.join('.',c.rootDir);s.projects[c.scriptId]=Object.fromEntries(fs.readdirSync(r).filter(f=>/\\.(gs|js|html|json)$/.test(f)&&f!=='.clasp.json').map(f=>[f,fs.readFileSync(p.join(r,f),'utf8')]));out([])}
if(a[0]==='list-deployments')out(s.deps[proj().scriptId]||[]);
if(a[0]==='create-deployment'){const c=proj().scriptId,id=a.includes('--deploymentId')?at('--deploymentId'):'N'.repeat(50),l=s.deps[c]=s.deps[c]||[];s.v++;const d=l.find(x=>x.deploymentId===id);d?d.versionNumber=s.v:l.push({deploymentId:id,versionNumber:s.v});out({deploymentId:id,versionNumber:s.v})}
fs.writeFileSync(F,JSON.stringify(s));
`); chmodSync(join(dir, 'bin', 'clasp'), 0o755);
const clasp = () => JSON.parse(readFileSync(state)), set = x => writeFileSync(state, JSON.stringify({ ...clasp(), ...x }));
let neu, secrets = {}, allowed = false, breakRows = '', loseLive = false, late = 0, books = { [SHEET]: old.sheets }, seen = [];
const toWorker = async (path, o = {}) => { // the secret of this run is the one GitHub gave to Cloudflare
  const h = { ...o.headers }; if (h['X-Secret']) h['X-Secret'] = secrets.IMPORT_SECRET && h['X-Secret'] === secrets.IMPORT_SECRET ? 'i'.repeat(32) : 'x';
  if (path === '/import/rows' && late-- > 0) h['X-Secret'] = 'x';
  if (breakRows && path === '/import/rows' && String(o.body).includes('"' + breakRows + '"')) o = { ...o, body: String(o.body).replace(/"ID":/g, '"Lost":') };
  const live = path === '/import/finish' && /"live":true/.test(String(o.body)), r = await neu.http(path, { ...o, headers: h });
  if (live && loseLive) { loseLive = false; await r.text(); return new Response('<html>', { headers: { 'Content-Type': 'text/html' } }); }
  return r;
};
const text = { ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) } };
const server = http.createServer((q, s) => { let b = ''; q.on('data', d => (b += d)).on('end', async () => {
  try {
    const j = (x, c = 200) => { s.writeHead(c, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(x)); };
    if (q.url === '/mover') {
      if (!allowed) return s.end('<html>Authorization needed</html>');
      const p = clasp().projects['M'.repeat(40)], f = join(dir, 'mover.js'), log = []; seen.push(JSON.parse(b).do);
      writeFileSync(f, ['Config.gs', 'Copy.gs', 'Mover.gs'].map(n => p[n]).join('\n') + `\nfunction T() { Logger.log(doPost({ postData: { contents: ${JSON.stringify(b)} } })); }`);
      const drive = id => old.run(`DriveApp.getFileById(${JSON.stringify(id)})`);
      await runScript(f, 'T', { props: {}, books, http: toWorker, log, driveFile: drive, extra: { ...text, DriveApp: { getRootFolder: () => ({ getName: () => 'My Drive' }), getFileById: drive } } });
      return s.end(log.at(-1));
    }
    if (q.url === '/old') { const code = clasp().projects[OLD.id]['Code.js']; if (/MOVED/.test(code)) { const g = { ...text }; vm.createContext(g); vm.runInContext(code, g); return s.end(g.doPost()); } return j(old.call(JSON.parse(b))); }
    const u = q.url.replace(/^.*accounts\/\w+/, ''), m = u.match(/secrets\/(\w+)$/);
    if (m && q.method === 'DELETE') { delete secrets[m[1]]; return j({ success: true }); }
    if (u.endsWith('/secrets')) { if (q.method === 'PUT') { const x = JSON.parse(b); secrets[x.name] = x.text; return j({ success: true, result: {} }); } return j({ success: true, result: Object.keys(secrets).map(name => ({ name })) }); }
    j({ success: false, errors: [] }, 404);
  } catch (e) { console.error(e); s.writeHead(500); s.end('x'); } }); });
await new Promise(r => server.listen(0, r)); const at = 'http://127.0.0.1:' + server.address().port;
const move = mode => new Promise(r => execFile('node', [here('tools/move.mjs'), 'cashbook', mode], { env: { PATH: join(dir, 'bin') + ':' + process.env.PATH, HOME: dir, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', WAIT: '1', CLOUDFLARE_API: at, CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), MOVER_TEST_URL: at + '/mover', OLD_TEST_URL: at + '/old', OLD_APP_ID: OLD.id, OLD_DEPLOYMENT_ID: OLD.dep } }, (e, out, err) => r({ code: e ? e.code : 0, out: out.split('\n').filter(l => !l.startsWith('::add-mask::')).join('\n'), err, all: out })));
const isOpen = () => clasp().projects[OLD.id]['Code.js'] === readFileSync(SRC, 'utf8'), before = JSON.stringify(old.sheets);

neu = await worker('cashbook'); let r = await move('setup'); assert.equal(r.code, 0, r.err); assert.match(r.out, /One step left for Pramil/); allowed = true; late = 2; r = await move('setup'); assert.match(r.out, /The mover is ready/); assert.equal(clasp().scripts.length, 1); done('setup: the mover is made once and asks for one Allow');
r = await move('test'); assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /all rows and files are the same/); assert.ok(isOpen()); assert.ok(!secrets.IMPORT_SECRET); assert.doesNotMatch(r.out, /[0-9a-f]{40}|Meena|"Entries"|\d+ rows/); assert.ok((await neu.call({ fn: 'getBook', args: [T, '2026-12-01', '2026-12-31'] })).ok); done('test copy: everything is there, the old app is untouched, no secret or number in the log');
breakRows = 'Entries'; r = await move('live'); assert.equal(r.code, 1); assert.match(r.out, /Rows differ in: Entries/); assert.ok(isOpen()); assert.ok(!clasp().deps[OLD.id]); breakRows = ''; done('a difference in the test copy: the old app is never closed');
{ const f = toWorker; let n = 0; const orig = neu.http; neu.http = (p, o) => { if (p === '/import/start' && ++n === 2) breakRows = 'Users'; return orig(p, o); }; r = await move('live'); neu.http = orig; breakRows = ''; }
assert.equal(r.code, 1); assert.match(r.out, /closed and shows[^]*Rows differ in: Users|closed and shows[^]*open again/); assert.ok(isOpen()); assert.match(r.out, /The old app is open again/); assert.equal((await neu.db.prepare("SELECT COUNT(*) AS c FROM meta WHERE key = 'live'").first()).c, 0); done('a difference in the last copy: the old app is open again by itself');
C('saveEntry', T, { type: 'OUT', amount: 10.1, date: '2026-12-06', mode: 'Bank' }); loseLive = true; r = await move('live'); assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /is LIVE on Cloudflare/); assert.ok(!isOpen()); assert.ok(!secrets.IMPORT_SECRET);
assert.equal((await neu.call({ fn: 'getBook', args: [T, '2026-12-01', '2026-12-31'] })).result.entries.length, 2); assert.match(clasp().projects[OLD.id]['Code.js'], /function saveEntry\(\) \{ throw new Error\(MOVED\)/); assert.equal(clasp().deps[OLD.id][0].deploymentId, OLD.dep); done('the switch: old app closed with the new address, last entries included, live even when the last answer was lost');
r = await move('live'); assert.equal(r.code, 1); assert.match(r.out, /live already/); r = await move('test'); assert.equal(r.code, 1); assert.equal((await neu.call({ fn: 'getBook', args: [T, '2026-12-01', '2026-12-31'] })).result.entries.length, 2); done('once live, nothing can copy over it any more');

// Nightly copy: TravalBook's place fails, the Cash Book still gets its own Sheet. Then going back to the old Sheet.
const b = await neu.call({ fn: 'login', args: [boss, '1234', '2026-12-01', '2026-12-31'] }), up = await (await neu.http('/upload?name=new.pdf&mime=application/pdf', { method: 'POST', headers: { Authorization: 'Bearer ' + b.result.token }, body: '%PDF 2' })).json();
const f2 = await neu.call({ fn: 'uploadAttachment', args: [b.result.token, { name: 'new.pdf', mimeType: 'application/pdf', upload: up.result.id }] }); assert.ok((await neu.call({ fn: 'saveEntry', args: [b.result.token, { type: 'IN', amount: 7.5, date: '2026-12-07', mode: 'Cash', attachments: [f2.result] }] })).ok);
const nb = {}, np = {}, log = [], HELPER = { WORKER_URL: 'http://t', BACKUP_SECRET: 'wrong', APPS: { cashbook: { NAME: 'Cash Book', WORKER_URL: 'http://t', BACKUP_SECRET: 'b'.repeat(32) } } };
writeFileSync(join(dir, 'night.js'), readFileSync(here('google/Bridge.gs'), 'utf8') + readFileSync(here('google/Backup.gs'), 'utf8') + "\nfunction N() { try { nightlyCopy(); } catch (e) { Logger.log('ERR ' + e.message); } }"); for (let i = 0; i < 2; i++) await runScript(join(dir, 'night.js'), 'N', { props: np, books: nb, http: neu.http, log, extra: { HELPER } });
assert.match(log.join('\n'), /Nightly copy done \(cashbook\).*Entries 3[^]*ERR travalbook: /); assert.deepEqual(Object.keys(nb), ['new Cash Book nightly copy (from Cloudflare)']); assert.equal(np.BACKUP_ID_cashbook, 'new Cash Book nightly copy (from Cloudflare)'); done('nightly copy: each app its own Sheet, one failing app does not stop the other');
const made = []; await runScript(here('google/Backup.gs'), 'copyBackToOldApp', { props: { WORKER_URL: 'http://t', BACKUP_SECRET: 'b'.repeat(32), SHEET_ID: SHEET, COPY_BACK: 'YES' }, books, http: neu.http, log: [], newFile: x => { made.push(x); return old.run('DriveApp').createFolder('x').createFile({ getBytes: () => x, getContentType: () => 'application/pdf', getName: () => 'new.pdf', ...x }).getId(); } });
old.cache.clear(); old.run('Object.keys(MEMO_).forEach(k => delete MEMO_[k])'); const again = C('getBook', T, '2026-12-01', '2026-12-31'); assert.equal(again.entries.length, 3); assert.equal(made.length, 1); assert.ok(again.entries.every(e => e.attachments.every(a => !/^[0-9a-f]{8}-/.test(a.id)))); assert.ok(old.call({ fn: 'login', args: [boss, '1234', '2026-12-01', '2026-12-31'] }).ok); done('going back: the new entry, its bill, users and PINs are in the old app again');
await neu.mf.dispose(); process.exit(0);
