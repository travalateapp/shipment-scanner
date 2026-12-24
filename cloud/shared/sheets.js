// Google Sheet ↔ database, for every app. An app lists its tabs once and gets three things:
//  /import/*  the one-time copy from its Sheet (secret IMPORT_SECRET; switched off for good once the app is live)
//  /backup/*  reading everything back (secret BACKUP_SECRET), used for the nightly copy and for going back
//
// tabs = { TabName: { table, key: 'ID', cols: { Header: 'column' or ['column', type, default] }, extra: { column: sql }, files: ['Header'], secret: ['Header'] } }
// types: text (default), int, num (with decimals), clock (HH:mm), bool, on (a bool that is true when empty), json, date (yyyy-MM-dd), when (yyyy-MM-ddTHH:mm)
import { metas, parseJson, row, rows, sameSecret } from './lib.js';

const CELL = 45000; // a Sheet cell holds 50,000 characters
export const cell = h => `COALESCE(CAST(json_extract(value, '$."${h}"') AS TEXT), '')`;
const spec = c => (Array.isArray(c) ? c : [c, 'text']);
function toSql(h, [, type, dflt]) {
  const t = cell(h);
  if (type === 'int') return `COALESCE(CAST(json_extract(value, '$."${h}"') AS INTEGER), 0)`;
  if (type === 'num') return `COALESCE(CAST(json_extract(value, '$."${h}"') AS REAL), 0)`;
  if (type === 'bool') return `CASE WHEN lower(${t}) IN ('true', '1') THEN 1 ELSE 0 END`;
  if (type === 'on') return `CASE WHEN lower(${t}) IN ('false', '0') THEN 0 ELSE 1 END`;
  if (type === 'date') return `substr(${t}, 1, 10)`;
  return dflt === undefined ? t : `CASE WHEN ${t} = '' THEN '${String(dflt).replace(/'/g, "''")}' ELSE ${t} END`;
}
const byType = (tab, ...types) => Object.keys(tab.cols).filter(h => types.includes(spec(tab.cols[h])[1]));
const describe = (tabs, full) => Object.entries(tabs).filter(([, t]) => full || !t.private).map(([name, t]) => ({
  name, key: t.key, headers: Object.keys(t.cols).filter(h => full || !(t.secret || []).includes(h)), dates: byType(t, 'date'), times: byType(t, 'when'), clocks: byType(t, 'clock'), files: t.files || [], numbers: byType(t, 'int', 'num'), flags: byType(t, 'bool', 'on'),
}));
async function allow(cx, request, name) {
  const secret = String(cx.env[name] || '');
  if (secret.length < 20 || !(await sameSecret(request.headers.get('X-Secret') || '', secret))) throw new Error('Not allowed.');
}

export async function importStep(cx, request, url, { sheets: tabs, afterImport }) {
  await allow(cx, request, 'IMPORT_SECRET');
  if ((await metas(cx, 'live')).live === '1') throw new Error('The app is live: copying is switched off so nothing can be overwritten.');
  const step = url.pathname.replace('/import/', '');
  if (step === 'start') {
    await cx.db.batch(Object.values(tabs).map(t => t.table).concat(['rids', 'kv']).map(t => cx.db.prepare('DELETE FROM ' + t)));
    return { tabs: describe(tabs, true), files: (await rows(cx, 'SELECT id FROM files')).map(r => r.id) }; // files copied by an earlier run are skipped
  }
  if (step === 'rows') {
    const { sheet, rows: list } = await request.json(), tab = tabs[sheet];
    if (!tab) throw new Error('Unknown tab: ' + sheet);
    const cols = Object.entries(tab.cols).map(([h, c]) => [spec(c)[0], toSql(h, spec(c))]).concat(Object.entries(tab.extra || {}));
    const good = list.filter(r => r[tab.key]);
    if (good.length) await cx.db.prepare(`INSERT OR REPLACE INTO ${tab.table} (${cols.map(c => c[0]).join(', ')}) SELECT ${cols.map(c => c[1]).join(', ')} FROM json_each(?) ORDER BY key`).bind(JSON.stringify(good)).run();
    return { sheet, sent: good.length };
  }
  if (step === 'file') {
    const q = k => url.searchParams.get(k) || '', id = q('id'), mime = q('mime') || 'application/octet-stream', body = await request.arrayBuffer();
    if (!/^[\w-]{10,100}$/.test(id)) throw new Error('Bad file id.');
    await cx.env.FILES.put(id, body, { httpMetadata: { contentType: mime } });
    await cx.db.prepare("INSERT OR REPLACE INTO files (id, employee_id, name, mime, size, at, used) VALUES (?, '', ?, ?, ?, ?, 1)").bind(id, q('name') || 'file', mime, body.byteLength, Date.now()).run();
    return { id };
  }
  if (step === 'finish') {
    const body = parseJson(await request.text(), {}), counts = {};
    for (const [name, t] of Object.entries(tabs)) counts[name] = (await row(cx, 'SELECT COUNT(*) AS c FROM ' + t.table)).c;
    const set = { ...(afterImport ? await afterImport(cx, body) : {}), ...(body.live ? { live: '1' } : {}) };
    if (Object.keys(set).length) await cx.db.batch(Object.entries(set).map(([k, v]) => cx.db.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2').bind(k, String(v))));
    return { counts, files: (await row(cx, 'SELECT COUNT(*) AS c FROM files')).c, live: !!body.live };
  }
  throw new Error('Unknown step.');
}

/** Passwords, logins and phone keys are only given with full=1 (going back), never for the nightly copy. */
export async function backupStep(cx, request, url, { sheets: tabs, backupInfo }) {
  await allow(cx, request, 'BACKUP_SECRET');
  const step = url.pathname.replace('/backup/', ''), q = k => url.searchParams.get(k) || '', full = q('full') === '1';
  if (step === 'tabs') return { tabs: describe(tabs, full), info: backupInfo ? await backupInfo(cx) : {} };
  if (step === 'rows') {
    const tab = tabs[q('tab')], after = Number(q('after')) || 0, max = 300;
    if (!tab || (tab.private && !full)) throw new Error('Unknown tab.');
    const heads = Object.keys(tab.cols).filter(h => full || !(tab.secret || []).includes(h)), cols = heads.map(h => spec(tab.cols[h]));
    const list = tab.pages === 'offset' ? await rows(cx, `SELECT ${cols.map(c => c[0]).join(', ')} FROM ${tab.table} LIMIT ${max} OFFSET ?`, after)
      : await rows(cx, `SELECT n AS _n, ${cols.map(c => c[0]).join(', ')} FROM ${tab.table} WHERE n > ? ORDER BY n LIMIT ${max}`, after);
    const out = list.map(r => cols.map(([c, type]) => (type === 'bool' || type === 'on' ? !!r[c] : type === 'int' || type === 'num' ? Number(r[c]) || 0 : fit(String(r[c] ?? '')))));
    return { rows: out, next: list.length < max ? null : tab.pages === 'offset' ? after + max : list[list.length - 1]._n };
  }
  throw new Error('Unknown step.');
}
/** Too long for a cell: a JSON list keeps its newest entries, text is cut. */
function fit(s) {
  if (s.length <= CELL) return s;
  const list = parseJson(s, null);
  if (!Array.isArray(list)) return s.slice(0, CELL);
  while (list.length && JSON.stringify(list).length > CELL) list.shift();
  return JSON.stringify(list);
}
