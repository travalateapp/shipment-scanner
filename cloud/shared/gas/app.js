// The front door of an app whose Code.gs runs unchanged (engine.js):  export const { worker, Book } = gasApp({ ... })
//   name, app       'Attendance', 'attendance'
//   code            the generated src/code.js (tools/build-gas.mjs)
//   memoryOnly      cache keys that need not survive a restart
//   hourly          function of Code.gs for the hourly timer
//   jobs            [{ fn, at: 'HH:mm' (or several: ['09:00', '12:00']), day: 1 (of the month), weekday: 6 (Saturday) }] India time; what Google's timers did
//   onLive          jobs to run once more at the moment of going live: Google's own time for them is not exact
//   india           true: Date works in India time, as in Apps Script (ist-date.js)
//   wide            tabs with long rows or many notes: saved in smaller pieces
//   formulas        true: a text that starts with = is a formula
//   other           'SM/': tabs of a second Sheet, which Code.gs opens by its id, carry this in front of their name
//   bind            { 'host': 'BINDING' }: other apps of ours that Code.gs asks
//   follow          a Google Sheet that follows the app (follow.js)
//                   follow.portal: a function that Code.gs only allows ({ success, go: true }); the rows then go to the Sheet's script (do: 'portal')
//   replay          true: Code.gs saves first and then asks another app (runReplay)
//   jobsFree        true: the timers do not make everybody wait (with replay, and only if what they send may come twice)
//   reads           functions that only look something up; with it everything else is done one after the other
//   testCopy        (url, o) => the answer that a test copy gets instead of really asking another app to change something
//   gets            { name: { every: minutes } }: links ?name=1 that another program opens; the second Sheet is fetched first
//   most            with replay: so many questions to the outside in one request; the rest gets an error and comes later
//   ping            true: Code.gs answers GET itself (doGet with ping / perf)
//   gate            who may ask what before signing in (gate.js)
//   portal          signing in from portals.travalate.workers.dev (portal.js)
//   rights          what each person may do, set in Portals (rights.js)
//   wanted(engine)  Drive file ids that the moved tabs still point to
//   secretColumns   { Tab: ['Header'] } and privateTabs: never in the nightly copy
import { sameSecret } from '../lib.js';
import { Engine, shown } from './engine.js';
import { Gate } from './gate.js';
import { Follow } from './follow.js';
import { Portal } from './portal.js';
import { Rights } from './rights.js';
import { answerLink, failPage, openPage } from '../portal.js';
import { hide } from '../rights/engine.js';

const HOUR = 3600000, IST = 19800000, DAY = 86400000, blobOf = async r => new Uint8Array(await r.arrayBuffer());
async function allow(env, request, name) {
  const secret = String(env[name] || '');
  if (secret.length < 20 || !(await sameSecret(request.headers.get('X-Secret') || '', secret))) throw new Error('Not allowed.');
}
/** When was this job last due, at or before t? (ms) */
export function lastDue(j, t) {
  if (Array.isArray(j.at)) return Math.max(...j.at.map(at => lastDue({ ...j, at }, t)));
  const [h, m] = j.at.split(':').map(Number);
  for (let d = Math.floor((t + IST) / DAY); ; d--) { const x = d * DAY + (h * 60 + m) * 60000, day = new Date(d * DAY); if (x - IST <= t && (!j.day || day.getUTCDate() === j.day) && (j.weekday === undefined || day.getUTCDay() === j.weekday)) return x - IST; }
}
const nextTime = (all, t) => { let n = t + HOUR; const jobs = all.flatMap(j => [j.at].flat().map(at => ({ at }))); for (const j of jobs) for (let d = 0; d < 2; d++) { const x = Math.floor((t + IST) / DAY + d) * DAY + j.at.split(':').reduce((a, y) => a * 60 + Number(y), 0) * 60000 - IST; if (x > t && x < n) n = x; } return n; };
export function gasApp(app) {
  const jobs = app.jobs || [];
  class Book {
    constructor(ctx, env) {
      this.ctx = ctx; this.env = env; this.app = app; this.maintAt = 0;
      this.eng = new Engine(ctx.storage.sql, env, app); this.code = app.code(this.eng.google()); this.gate = app.gate ? new Gate(this.eng, app.gate) : null; this.follow = app.follow ? new Follow(this, app.follow) : null; this.turn = Promise.resolve(); this.signIn = app.portal ? new Portal(this, app) : null; this.rights = app.rights ? new Rights(this, app) : null;
      ctx.blockConcurrencyWhile(async () => { if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(nextTime(jobs, Date.now())); });
    }
    get live() { return this.eng.meta.get('live') === '1'; }
    /** The Maintenance switch and its picture are in TravalBook's database. Not reachable: as it last was. */
    async readMaint(picture) {
      if (!this.env.MAINT_DB || (Date.now() - this.maintAt < 10000 && !picture)) return;
      this.maintAt = Date.now();
      try {
        const r = (await this.env.MAINT_DB.prepare(`SELECT key, value FROM meta WHERE key IN ('maint_on'${picture ? ", 'maint_pic'" : ''})`).all()).results, m = Object.fromEntries(r.map(x => [x.key, x.value]));
        this.eng.maint.on = m.maint_on === '1'; if (picture) this.eng.maint.pic = m.maint_pic || '';
      } catch (e) { console.error('maintenance: ' + e.message); }
    }
    /** One request to Code.gs, start to end without a pause; then everything it changed is saved in one go. */
    async run(fn) {
      if (app.replay) return this.runReplay(fn);
      const E = this.eng, got = new Map();
      for (let i = 0; i < 4; i++) {
        E.got = got; E.need = null; this.code.reset(); let out;
        const before = new Set(E.cache.keys());
        try { out = fn(this.code); } catch (e) { if (!E.need) { this.save(); throw e; } }
        const need = E.need; if (need) for (const k of E.cache.keys()) if (k.startsWith('rid_') && !before.has(k)) { E.cache.delete(k); E.newCache.delete(k); } // "wait" is not the answer
        this.save();
        if (!need) return out;
        got.set(need.key, need.file ? await this.fileBody(need.file) : need.fetch ? await this.outside(need.fetch) : await this.pdf(need.pdf));
      }
      throw new Error('This took too many steps. Please try again.');
    }
    /** replay: true, for an app that saves first and then asks another app: every attempt that has to wait is undone completely. */
    async runReplay(fn) {
      const E = this.eng, got = new Map(), tape = { u: [], r: [], now: Date.now() }, WAIT = {}, clock = Date.now;
      for (let i = 0; i < 60; i++) {
        E.got = got; E.need = null; this.code.reset(); E.begin(tape); let out, err = null; Date.now = () => tape.now;
        try { this.ctx.storage.transactionSync(() => { try { out = fn(this.code); } catch (e) { err = e; } if (E.need) throw WAIT; E.save(); }); } catch (e) { if (e !== WAIT) { E.load(); throw e; } } finally { Date.now = clock; E.tape = null; E.at = null; }
        const need = E.need; if (!need) { this.after(); if (err) throw err; return out; }
        E.undo(); got.set(need.key, need.file ? await this.fileBody(need.file) : need.fetch ? (app.most && got.size >= app.most ? { error: 'Address unavailable: the next ones come later' } : await this.outside(need.fetch)) : await this.pdf(need.pdf));
      }
      throw new Error('This took too many steps. Please try again.');
    }
    /** What waits for the outside once everything is saved. */
    after() {
      const E = this.eng;
      if ([...E.sql.exec('SELECT 1 FROM waiting LIMIT 1')].length) this.ctx.waitUntil(this.storeFiles());
      if ([...E.sql.exec('SELECT 1 FROM outbox LIMIT 1')].length) this.ctx.waitUntil(this.sendMail());
      if (this.follow && this.follow.on && this.follow.waiting().n) this.ctx.waitUntil(this.follow.drain().then(async ok => { const a = ok ? 0 : await this.ctx.storage.getAlarm(); if (a > Date.now() + 60000) await this.ctx.storage.setAlarm(Date.now() + 60000); }));
    }
    /** One at a time, also while another app is asked: nobody can slip in between "is this PO free?" and "saved". */
    alone(fn) { const p = (this.queue || Promise.resolve()).then(fn); this.queue = p.catch(() => {}); return p; }
    save() {
      const E = this.eng;
      if (!E.dirty() && !E.newCache.size) return;
      const told = this.follow && this.follow.on && (app.follow.settings || []).some(k => E.newProps.has(k));
      try { this.ctx.storage.transactionSync(() => E.save()); } catch (e) { E.load(); throw e; } // memory and database never differ
      if ([...E.sql.exec('SELECT 1 FROM waiting LIMIT 1')].length) this.ctx.waitUntil(this.storeFiles());
      if ([...E.sql.exec('SELECT 1 FROM outbox LIMIT 1')].length) this.ctx.waitUntil(this.sendMail());
      if (this.follow && this.follow.on && this.follow.waiting().n) this.ctx.waitUntil(this.follow.drain().then(async ok => { const a = ok ? 0 : await this.ctx.storage.getAlarm(); if (a > Date.now() + 60000) await this.ctx.storage.setAlarm(Date.now() + 60000); })); // Google away: again in a minute
      if (told) this.ctx.waitUntil(this.follow.ask({ step: 'settings', settings: this.follow.settings() }).catch(e => console.error('settings: ' + e.message))); // otherwise with the next fetch
    }
    /** Photos are first safe in the database, then move to the file storage. */
    async storeFiles() {
      if (this.storing) return; this.storing = true;
      try {
        for (;;) {
          const w = [...this.eng.sql.exec('SELECT w.id, w.body, f.mime FROM waiting w LEFT JOIN files f ON f.id = w.id LIMIT 1')][0]; if (!w) break;
          if (w.body) await this.env.FILES.put(w.id, w.body, { httpMetadata: { contentType: w.mime || 'application/octet-stream' } }); else await this.env.FILES.delete(w.id);
          this.eng.sql.exec('DELETE FROM waiting WHERE id = ?', w.id);
        }
      } catch (e) { console.error('files: ' + e.message); /* the hourly timer tries again */ } finally { this.storing = false; }
    }
    /** Emails wait in the database until Google (google/Bridge.gs) has sent them. */
    async sendMail() {
      if (this.mailing || !this.env.BRIDGE_URL || !this.env.BRIDGE_SECRET) return; this.mailing = true;
      try {
        for (const r of [...this.eng.sql.exec('SELECT id, mail FROM outbox ORDER BY id')]) {
          const a = await fetch(this.env.BRIDGE_URL, { method: 'POST', body: JSON.stringify({ secret: this.env.BRIDGE_SECRET, do: 'report', ...JSON.parse(r.mail) }), signal: AbortSignal.timeout(35000) }).then(x => x.json());
          if (!a || a.ok !== true) throw new Error('not sent');
          this.eng.sql.exec('DELETE FROM outbox WHERE id = ?', r.id);
        }
      } catch (e) { console.error('mail: ' + e.message); } finally { this.mailing = false; }
    }
    /** Each job once for every time it was due. One that fails is tried again at the next alarm, at most for a day. */
    async runJobs() {
      const now = Date.now();
      for (const j of jobs) {
        const due = lastDue(j, now), key = 'job ' + j.fn; if (Number(this.eng.meta.get(key) || 0) >= due || now - due > DAY) continue;
        await this.readMaint(false);
        try { const go = () => this.run(c => c[j.fn]()); await (app.reads && !app.jobsFree ? this.alone(go) : go()); this.eng.meta.set(key, due); console.log('job done: ' + j.fn); } catch (e) { console.error('job ' + j.fn + ': ' + e.message); }
      }
    }
    /** UrlFetchApp: asked once per request, however often Code.gs starts again. Another app of ours is asked directly (bind: { host: 'BINDING' }). */
    async outside({ url, o }) {
      if (!this.live && app.testCopy) { const no = app.testCopy(url, o); if (no) return { status: 200, text: JSON.stringify(no), bytes: null, mime: 'application/json' }; } // a test copy changes nothing in the other apps
      const b = (app.bind || {})[new URL(url).hostname], init = { method: String(o.method || 'get').toUpperCase(), headers: { ...(o.contentType ? { 'Content-Type': o.contentType } : {}), ...o.headers }, ...(o.payload !== undefined ? { body: String(o.payload) } : {}), signal: AbortSignal.timeout(60000) };
      try { const r = await (b ? this.env[b] : globalThis).fetch(url, init); const bytes = new Uint8Array(await r.arrayBuffer()); return { status: r.status, text: new TextDecoder().decode(bytes), bytes, mime: r.headers.get('Content-Type') || '' }; } catch (e) { return { error: 'Address unavailable: ' + e.message }; }
    }
    async fileBody(id) { const o = await this.env.FILES.get(id); if (!o) throw new Error('This photo could not be found.'); return blobOf(o); }
    async pdf(html) {
      if (!this.env.BRIDGE_URL || !this.env.BRIDGE_SECRET) throw new Error('The PDF cannot be made yet: the Google helper is not set up.');
      const r = await fetch(this.env.BRIDGE_URL, { method: 'POST', body: JSON.stringify({ secret: this.env.BRIDGE_SECRET, do: 'pdf', html }), signal: AbortSignal.timeout(35000) }), j = await r.json().catch(() => null);
      if (!j || !j.ok || !j.pdf) throw new Error('The PDF could not be made. Please try again.');
      return new Uint8Array(Buffer.from(j.pdf, 'base64'));
    }
    /** x.head: what this person may do, for the page (shared/rights). */
    async exec(contents, ip, x = {}) {
      let b = null; try { b = JSON.parse(contents); } catch { /* Code.gs answers */ }
      if (b && b.fn !== undefined && typeof b.fn !== 'string') return JSON.stringify({ ok: false, error: 'Unknown action.' }); // ["name"] would pass every check here and still be found by Code.gs
      if (b && this.signIn) contents = this.signIn.withPin(b, contents);
      if (this.eng.meta.get('back') === '1') return JSON.stringify({ ok: false, success: false, error: app.name + ' has moved back. Please open the app again.' });
      const fn = b && b.fn, g = this.gate && typeof fn === 'string' ? this.gate.before(b, ip) : null; if (g && g.no) return JSON.stringify({ ok: false, error: g.no });
      const R = typeof fn === 'string' ? this.rights : null, no = R ? await R.before(b) : ''; if (no) { x.head = R.after(b, ''); return JSON.stringify({ ok: false, error: no }); }
      const out = await this.ready(b, contents, fn, g); if (R) x.head = R.after(b, out); return out;
    }
    async ready(b, contents, fn, g) {
      await this.readMaint(fn === 'maintImage');
      if (this.follow && this.follow.on) { this.follow.usedAt = Date.now(); await this.turn; if (app.follow.fresh && app.follow.fresh.fn === fn) await this.follow.newest(); else this.ctx.waitUntil(this.follow.tick()); if (app.follow.google.includes(fn) && Array.isArray(b.args)) return this.inSheet(b); }
      const go = () => this.run(c => c.doPost({ postData: { contents } })), inner = fn === 'maintCall' && Array.isArray(b.args) ? String(b.args[1]) : fn;
      const out = (await (app.reads && !(typeof inner === 'string' && app.reads.test(inner)) ? this.alone(go) : go())).text, text = typeof fn === 'string' && this.gate ? this.gate.seen(b, out) : out; if (app.follow && app.follow.portal && inner === app.follow.portal) return this.portal(b, text); return g ? this.gate.after(g, text) : text;
    }
    /** Rows from the portals: Code.gs has said yes; the Sheet's script counts or writes them in the second Sheet, and they are fetched from there. */
    async portal(b, text) {
      const a = JSON.parse(text); let r; try { r = JSON.parse(a.result); } catch { return text; } if (a.ok !== true || !r || r.go !== true) return text;
      const say = x => JSON.stringify({ ok: true, result: JSON.stringify(x) }), args = b.fn === 'maintCall' ? b.args[2] : b.args, id = this.gate.known(b.pass), who = id ? this.gate.one('SELECT who FROM passes WHERE id = ?', id).who : '';
      if (who.trim().toLowerCase() !== String(args[0] || '').trim().toLowerCase()) return say({ success: false, message: 'Please sign in again.' });
      if (!this.live || !this.follow || !this.follow.on) return say({ success: false, message: 'This is only a test copy: nothing can be saved to the tracker.' });
      const write = args[3] === true;
      try {
        const x = await this.follow.ask({ do: 'portal', data: args[2], write }); if (!x.ok) throw new Error(x.error);
        if (write) {
          this.eng.meta.set('portal_last', JSON.stringify({ who, at: Date.now() })); console.log('portal rows saved'); let got = false;
          for (let i = 0; i < 3 && !got; i++) got = await this.follow.pull().catch(e => { console.error('portal, pull: ' + e.message); return false; });
          x.sum.shown = got; this.ctx.waitUntil(this.alone(() => this.run(c => c.doGet({ parameter: { archiveDnPdfs: '1' } }))).catch(e => console.error('portal, PDFs: ' + e.message)));
        }
        return say({ success: true, saved: write, sum: x.sum });
      } catch (e) { return say({ success: false, message: String((e && e.message) || e) }); }
    }
    /** A function that runs in the Sheet: everybody else waits until it is done and fetched. Tapped twice: done once. */
    async inSheet(b) {
      const E = this.eng, key = /^[\w-]{8,64}$/.test(String(b.rid || '')) ? 'rid_' + b.rid : '', hit = key && E.cache.get(key); if (hit) return hit.v;
      let free; this.turn = new Promise(r => { free = r; }); let v;
      try { v = JSON.stringify({ ok: true, result: await this.follow.google(b) }); } catch (e) { v = JSON.stringify({ ok: false, error: String((e && e.message) || e) }); } finally { free(); }
      if (key && v.length < 95000) { E.cache.set(key, { v, until: Date.now() + 600000 }); E.newCache.add(key); this.save(); } return v;
    }
    async alarm() {
      const follows = this.follow && this.follow.on; await this.ctx.storage.setAlarm(Math.min(nextTime(jobs, Date.now()), follows ? Date.now() + (this.follow.waiting().n ? 1 : app.follow.every || 10) * 60000 : Infinity));
      if (follows) await this.follow.tick();
      if (this.live) await this.runJobs();
      if (follows && this.live) await this.follow.night();
      if (this.live && app.hourly) { await this.readMaint(false); try { await this.run(c => c[app.hourly]()); } catch (e) { console.error('hourly: ' + e.message); } }
      this.eng.sql.exec('DELETE FROM cache WHERE until < ?', Date.now()); if (this.gate) this.gate.tidy(); await this.storeFiles(); await this.sendMail();
    }
    async fetch(request) {
      const url = new URL(request.url), path = url.pathname, q = k => url.searchParams.get(k) || '', json = x => new Response(JSON.stringify(x), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
      try {
        if (path === '/live') return json({ ok: true, app: app.name, live: this.live }); // the other apps ask when to change over
        if (path === '/portal/use' && this.signIn) return json({ ok: true, result: this.signIn.use(q('code')) }); // the front door lets only these two pass
        if (path === '/portal/ask' && this.signIn) { const { step, b } = await request.json(); if (/^(r|setR)ights$/.test(step) && this.rights) return json({ ok: true, result: await this.rights.ask(step, b) }); return json({ ok: true, result: app.portal.more && step in app.portal.more ? await app.portal.more[step](this, b) : this.signIn.ask(step, b) }); }
        if (path === '/sync') return json({ ok: true, ...(this.follow ? this.follow.waiting() : { on: false }) });
        if (path === '/exec') {
          if (request.method === 'POST') { const x = {}, text = await this.exec(await request.text(), request.headers.get('CF-Connecting-IP') || '', x); return new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8', ...(x.head ? { 'X-Rights': x.head } : {}) } }); }
          for (const [n, o] of Object.entries(app.gets || {})) if (q(n) === '1') { // at most once in so many minutes, whoever opens it
            if (!this.live) return json({ ok: false, error: 'Only a test copy.' }); this.lastGet = this.lastGet || {}; if (Date.now() - (this.lastGet[n] || 0) < (o.every || 5) * 60000) return json({ success: true, message: 'Just done.' }); this.lastGet[n] = Date.now();
            if (this.follow && this.follow.on) await this.follow.pull().catch(e => console.error('pull: ' + e.message)); const go = () => this.run(c => c.doGet({ parameter: { [n]: '1' } })); return new Response((await (app.reads ? this.alone(go) : go())).text, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
          }
          if (!app.ping) return json({ ok: true, app: app.app });
          return new Response((await this.run(c => c.doGet({ parameter: q('perf') ? { perf: '1' } : { ping: '1' } }))).text, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
        }
        if (path.startsWith('/import/')) { await allow(this.env, request, 'IMPORT_SECRET'); return json({ ok: true, result: await this.import(path.slice(8), request, q) }); }
        if (path.startsWith('/backup/')) { await allow(this.env, request, 'BACKUP_SECRET'); return json({ ok: true, result: this.backup(path.slice(8), q) }); }
        return json({ ok: false, error: 'Not found.' });
      } catch (e) { return json({ ok: false, error: String((e && e.message) || e) }); }
    }

    /** Moving in: whole tabs, exactly as they are. Switched off for good once the app is live. */
    async import(step, request, q) {
      const E = this.eng, sql = E.sql;
      if (step === 'back' && this.follow) return this.back(await request.json());
      if (this.live) throw new Error('The app is live: copying is switched off so nothing can be overwritten.');
      if (step === 'start') { this.ctx.storage.transactionSync(() => { for (const t of ['tabs', 'pieces', 'parts', 'props', 'cache', 'outbox']) sql.exec('DELETE FROM ' + t); }); E.meta.set('back', '0'); E.load(); return { raw: true }; }
      if (step === 'rows') {
        const { sheet, from, rows } = await request.json(); let t = E.tabs.get(sheet) || E.addTab(sheet);
        if (t.rows.length !== from) throw new Error('rows out of order');
        rows.forEach(r => { const x = (Array.isArray(r) ? r : r.r).map(v => (v && v.$d ? new Date(Date.parse(v.$d + 'Z') - IST) : v ?? '')); if (r.n) x.notes = r.n; if (r.f) x.forms = r.f; t.rows.push(x); }); t.touch(from, true); this.ctx.storage.transactionSync(() => E.save()); return { rows: t.rows.length };
      }
      if (step === 'follow') { const { on } = await request.json(); if (on) { const a = await this.follow.ask({ step: 'begin' }); if (!a.ok) throw new Error(a.error); sql.exec("DELETE FROM sqlite_sequence WHERE name = 'journal'"); } this.follow.turn(on === true); if (on) await this.ctx.storage.setAlarm(Date.now() + 60000); return this.follow.waiting(); }
      if (step === 'check2') { const o = this.code.check2((await request.json().catch(() => ({}))).only); this.code.reset(); return o; }
      if (step === 'drain') { await this.follow.drain(); return this.follow.waiting(); }
      if (step === 'pull') return { done: await this.follow.pull() };
      if (step === 'play') { const { seed, n } = await request.json(); return app.play(this, seed, n); }
      if (step === 'wanted') return { files: app.wanted ? app.wanted(E).filter(id => !E.file(id)) : [] };
      if (step === 'file') { // the photo keeps its Drive id, so the tabs need no change
        const id = q('id'), mime = q('mime') || 'application/octet-stream', body = await request.arrayBuffer(); if (!/^[\w-]{10,100}$/.test(id)) throw new Error('Bad file id.');
        await this.env.FILES.put(id, body, { httpMetadata: { contentType: mime } }); sql.exec('INSERT OR REPLACE INTO files (id, name, mime, at) VALUES (?, ?, ?, ?)', id, q('name') || 'file', mime, Number(q('at')) || Date.now()); return { id };
      }
      if (step === 'check') { const out = this.code.check ? this.code.check((await request.json().catch(() => ({}))).loose === true) : {}; this.code.reset(); if (E.dirty()) E.load(); return out; }
      if (step === 'props') { for (const [k, v] of Object.entries(await request.json())) { E.props.set(k, String(v)); E.newProps.add(k); } this.ctx.storage.transactionSync(() => E.save()); return {}; }
      if (step === 'finish') {
        const live = JSON.parse(await request.text() || '{}').live === true, counts = Object.fromEntries([...E.tabs.values()].map(t => [t.name, t.getLastRow()]));
        E.load(); if (live) { for (const j of jobs) E.meta.set('job ' + j.fn, lastDue(j, Date.now())); /* Google did those */ E.meta.set('live', '1'); E.meta.set('back', '0'); } for (const f of live ? app.onLive || [] : []) await this.run(c => c[f]()); return { counts, live };
      }
      throw new Error('Unknown step.');
    }
    /** Back to Google, for an app whose Sheet followed: closed here, the last changes and the settings go to the Sheet, both are compared. undo: open here again. done: Google has taken over. */
    async back({ undo, done }) {
      const E = this.eng, open = on => { E.meta.set('back', on ? '0' : '1'); E.meta.set('live', on ? '1' : '0'); };
      if (done) { if (E.meta.get('back') === '1') this.follow.turn(false); return {}; } if (undo) { if (E.meta.get('back') === '1') open(true); return { live: this.live }; }
      if (!this.live && E.meta.get('back') !== '1') throw new Error('The app is not live here.'); open(false);
      try {
        await this.turn; if (!(await this.follow.pull())) throw new Error('The Sheet has not caught up: ' + this.follow.waiting().error); const bad = await this.follow.differs(true); if (!bad || bad.length) throw new Error('Not the same: ' + (bad || ['somebody is still working']).join(', '));
        const a = await this.follow.ask({ step: 'settings', all: true, settings: Object.fromEntries([...E.props].filter(([k]) => !k.startsWith('doc '))) }); if (!a.ok) throw new Error(a.error); return { tabs: true };
      } catch (e) { open(true); throw e; }
    }
    /** Reading everything back. PINs and fingerprints of faces only with full=1 (going back to Google). */
    backup(step, q) {
      const E = this.eng, full = q('full') === '1', tabs = [...E.tabs.values()].filter(t => t.getLastRow() && (full || !app.privateTabs.includes(t.name)));
      const heads = t => t.rows[0].map((h, i) => [shown(h).trim(), i]).filter(([h]) => h && (full || !((app.secretColumns || {})[t.name] || []).includes(h)));
      if (step === 'tabs') return { info: {}, tabs: tabs.map(t => { const H = heads(t), d = t.rows.slice(1), all = (i, k) => { const v = d.map(r => r[i]).filter(x => x !== '' && x !== undefined); return v.length > 0 && v.every(x => typeof x === k); };
        return { name: t.name, headers: H.map(h => h[0]), numbers: H.filter(h => all(h[1], 'number')).map(h => h[0]), flags: H.filter(h => all(h[1], 'boolean')).map(h => h[0]), files: [] }; }) };
      if (step === 'rows') {
        const t = tabs.find(x => x.name === q('tab')), at = Number(q('after')) || 0, max = 1000; if (!t) throw new Error('Unknown tab.');
        const H = heads(t), end = t.getLastRow(); return { rows: t.rows.slice(at + 1, Math.min(end, at + 1 + max)).map(r => H.map(([, i]) => { const v = r[i] ?? ''; return v instanceof Date ? shown(v) : typeof v === 'string' ? v.slice(0, 49000) : v; })), next: at + 1 + max < end ? at + max : null };
      }
      throw new Error('Unknown step.');
    }
  }
  const book = env => env.BOOK.get(env.BOOK.idFromName(app.app), { locationHint: 'apac' });
  /** Only for our own Workers (service binding with entrypoint = "PortalLink"); not reachable from the internet. */
  const PortalLink = { fetch: (request, env) => answerLink(request, async (step, b) => { const a = await (await book(env).fetch('https://book/portal/ask', { method: 'POST', body: JSON.stringify({ step, b }) })).json(); if (!a.ok) throw new Error(a.error); return a.result; }) };
  const worker = {
    async fetch(request, env) {
      const url = new URL(request.url), path = url.pathname, origin = request.headers.get('Origin') || '', allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
      const h = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
      if (origin && (allowed.includes(origin) || origin === url.origin)) Object.assign(h, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Expose-Headers': 'X-Rights', 'Access-Control-Max-Age': '86400' });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
      if (path === '/health') return Response.json({ ok: true, app: app.name, portal: !!app.portal }, { headers: h });
      if (path === '/rights' && request.method === 'GET' && app.rights) return Response.json(hide(app.rights.cat, url.searchParams.get('r')), { headers: h });
      if (path === '/portal' && request.method === 'GET' && app.portal) { const a = await (await book(env).fetch('https://book/portal/use?code=' + encodeURIComponent(url.searchParams.get('code') || ''))).json(); return a.ok ? openPage(a.result) : failPage(a.error); }
      if (path !== '/exec' && path !== '/live' && path !== '/sync' && !/^\/(import|backup)\/\w+$/.test(path)) return Response.json({ ok: false, error: 'Not found.' }, { status: 404, headers: h });
      const r = await book(env).fetch(request), out = new Response(r.body, r); for (const [k, v] of Object.entries(h)) out.headers.set(k, v); return out;
    },
  };
  return { worker, Book, PortalLink };
}
