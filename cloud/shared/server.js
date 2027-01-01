// The front door, the same for every app. An app only says what it can do:
//   export default server({ name, api, reads, user, file, sheets, afterImport, backupInfo, tick })
import { context, parseJson, row, SameRequest } from './lib.js';
import { MAX_FILE, openStored, storeFile } from './files.js';
import { backupStep, importStep } from './sheets.js';
import { answerLink, tableLink, tableOpen } from './portal.js';
import { hide } from './rights/engine.js';
import { check, only, rightsHead } from './rights/table.js';

export const pick = (from, names) => Object.fromEntries(names.trim().split(/\s+/).map(n => { if (typeof from[n] !== 'function') throw new Error('missing ' + n); return [n, from[n]]; }));
/** For older pages that still ask for a file as text. */
export const base64File = find => async (cx, ...args) => {
  const a = await find(cx, ...args), u8 = new Uint8Array(await (await openStored(cx, a)).arrayBuffer());
  let s = '';
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
  return { name: a.name, mime: a.mime, data: btoa(s) };
};

/** { fn, args, rid } → { ok, result } or { ok: false, error }. */
async function call(app, cx, req) {
  try {
    const fn = Object.prototype.hasOwnProperty.call(app.api, req.fn) ? app.api[req.fn] : null;
    if (!fn) throw new Error('Unknown action.');
    const args = Array.isArray(req.args) ? req.args : [], ask = app.rights ? check(cx, app, req.fn, args) : '', looks = app.reads.has(req.fn), run = () => fn(cx, ...args);
    const refused = no => { const soft = app.rights.cat.soft; if (soft && Object.hasOwn(soft, req.fn)) return { ok: true, result: soft[req.fn] }; return { ok: false, error: no }; };
    if (app.rights && looks) { const [no, got] = await Promise.all([ask, run().then(v => ({ v }), e => ({ e }))]); if (no) return refused(no); if (got.e) throw got.e; return { ok: true, result: (await only(cx, app, req.fn, got.v)) ?? null }; } // asked at the same time: nobody waits longer
    const no = await ask; if (no) return refused(no);
    const rid = !app.reads.has(req.fn) && /^[\w-]{8,64}$/.test(String(req.rid || '')) ? String(req.rid) : '';
    if (rid) { const again = await answered(cx, rid, 0); if (again) return again; }
    cx.rid = rid;
    let out;
    try { out = { ok: true, result: (await run()) ?? null }; } catch (e) {
      if (!(e instanceof SameRequest)) throw e;
      return (await answered(cx, rid, 6)) || { ok: false, error: 'This was already saved. Refresh to see it.' };
    }
    if (cx.savedRid) await cx.db.prepare('UPDATE rids SET response = ? WHERE rid = ?').bind(JSON.stringify(out), cx.savedRid).run();
    return out;
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (e instanceof TypeError || /D1_ERROR|SQLITE|TypeError/.test(msg)) {
      console.error(app.name + ' ' + req.fn + ': ' + msg);
      return { ok: false, error: /daily row|daily limit/i.test(msg) ? 'The free daily limit was reached. The app works again at 5:30 am.' : 'Something went wrong on the server. Please try again.' };
    }
    return { ok: false, error: msg };
  }
}
async function answered(cx, rid, tries) {
  for (let i = 0; ; i++) {
    const r = await row(cx, 'SELECT response FROM rids WHERE rid = ?', rid);
    if (r && r.response) return JSON.parse(r.response);
    if (i >= tries) return null;
    await new Promise(x => setTimeout(x, 500));
  }
}

/** Only for our own Workers: export const PortalLink = portalLink(app). See portal.js. */
export const portalLink = app => ({ fetch: (request, env, exec) => answerLink(request, (step, b) => tableLink(context(env, exec), app, step, b)) });

export function server(app) {
  app.reads = new Set(app.reads.trim().split(/\s+/));
  return {
    async fetch(request, env, exec) {
      const url = new URL(request.url), cx = context(env, exec), path = url.pathname, post = request.method === 'POST', get = request.method === 'GET';
      const origin = request.headers.get('Origin') || '', allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
      const h = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
      if (origin && (allowed.includes(origin) || origin === url.origin)) Object.assign(h, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Expose-Headers': 'X-File-Name, X-Rights', 'Access-Control-Max-Age': '86400' });
      const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { ...h, 'Content-Type': 'application/json; charset=utf-8' } });
      const send = async a => new Response((await openStored(cx, a)).body, { headers: { ...h, 'Content-Type': a.mime || 'application/octet-stream', 'Content-Disposition': 'attachment', 'Content-Security-Policy': 'sandbox', 'X-File-Name': encodeURIComponent(a.name || 'file') } });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
      const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
      try {
        if (path === '/api' && post) {
          const req = parseJson(await request.text(), {}), out = await call(app, cx, req), r = json(out); if (!app.rights) return r;
          for (const [k, v] of Object.entries(await rightsHead(cx, app, /^login/.test(req.fn) && out.ok && out.result && out.result.token))) r.headers.set(k, v); return r;
        }
        const may = async () => { const no = app.rights ? await check(cx, app, path, [], token) : ''; if (no) throw new Error(no); };
        if (path === '/rights' && get && app.rights) return json(hide(app.rights.cat, url.searchParams.get('r')));
        if (path === '/upload' && post) {
          await may(); const who = await app.user(cx, token), name = url.searchParams.get('name') || 'file';
          if (Number(request.headers.get('Content-Length')) > MAX_FILE) throw new Error(name + ' is too big (8 MB at most).');
          const body = await request.arrayBuffer();
          return json({ ok: true, result: { id: (await storeFile(cx, who, body, body.byteLength, name, url.searchParams.get('mime'))).id } });
        }
        if (path === '/file' && get && app.file) { await may(); return await send(await app.file(cx, token, k => url.searchParams.get(k))); }
        if (path.startsWith('/import/') && post) return json({ ok: true, result: await importStep(cx, request, url, app) });
        if (path === '/backup/file' && get) { await backupStep(cx, request, new URL('/backup/tabs', url), app); return await send({ fileId: url.searchParams.get('id') || '-' }); }
        if (path.startsWith('/backup/') && get) return json({ ok: true, result: await backupStep(cx, request, url, app) });
        if (path === '/health') return json({ ok: true, app: app.name, portal: !!app.portal });
        if (path === '/portal' && get && app.portal) return await tableOpen(cx, app, url.searchParams.get('code') || '');
        return json({ ok: false, error: 'Not found.' }, 404);
      } catch (e) { return json({ ok: false, error: String((e && e.message) || e) }); }
    },
    async scheduled(event, env, exec) { if (app.tick) await app.tick(context(env, exec)); },
  };
}
