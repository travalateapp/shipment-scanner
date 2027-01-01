// The Control Room: what the portals show, read every day by the Chrome extension on an office computer (portal-extension/daily.js).
// The morning list, profit per SKU and ad suggestions are worked out in the page (public/rules.js) from what is kept here and what Production says.
// The page opens from Portals, for Pramil and the people he gives it to there; the extension comes in with its own key at /collect.
import { change, metas, nowIso, parseJson, row, rows, sha256, localTime, setMeta, write } from '../../../shared/lib.js';
import { newCode } from '../../../shared/portal.js';
import cat from '../../../shared/rights/control.js';
import { portalLink, server } from '../../../shared/server.js';
import { LIMITS, PLATFORMS } from '../public/rules.js';

export const PORTALS = ['Blinkit', 'Zepto', 'Swiggy'], IN_SHEET = ['Zepto', 'Swiggy'], KINDS = ['pos', 'sales', 'stock', 'ads'];
const STATES = ['ok', 'part', 'sign', 'bad', 'todo'], MIN = 60000, TRIES = 3, STUCK = 20 * MIN;
const text = (v, n) => String(v ?? '').trim().slice(0, n), whole = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
const date = v => (/^\d{4}-\d\d-\d\d$/.test(String(v)) ? String(v) : '');

async function user(cx, token) {
  const s = /^portal-[\w-]{10,90}$/.test(String(token)) ? await row(cx, 'SELECT person FROM sessions WHERE token = ? AND until > ?', token, Date.now()) : null;
  if (!s) throw new Error('Please open the Control Room from Portals again.');
  return { id: s.person };
}

/* ── The page ── */
const settings = async cx => { const m = await metas(cx, 'daily_on', 'daily_time', 'asked_at', 'asked_pc'); return { on: m.daily_on === '1', time: m.daily_time || '08:30', askedAt: Number(m.asked_at) || 0, askedPc: m.asked_pc || '' }; };
const partsOf = (cx, ids) => rows(cx, 'SELECT run, portal, kind, state, text, count, at FROM parts WHERE run IN (SELECT value FROM json_each(?))', JSON.stringify(ids));
async function home(cx, token) {
  await user(cx, token);
  const [set, computers, runs, latest, open] = await Promise.all([settings(cx),
    rows(cx, 'SELECT id, name, version, created_at, seen_at FROM computers ORDER BY created_at'),
    rows(cx, 'SELECT r.id, r.day, r.started_at, r.ended_at, c.name AS computer FROM runs r LEFT JOIN computers c ON c.id = r.computer ORDER BY r.id DESC LIMIT 14'),
    rows(cx, "SELECT portal, kind, MAX(at) AS at FROM parts WHERE state IN ('ok', 'part') GROUP BY portal, kind"),
    rows(cx, 'SELECT portal, COUNT(*) AS n, SUM(ordered) AS units FROM pos WHERE open = 1 GROUP BY portal')]);
  return { today: localTime(cx).date, now: Date.now(), ...set, computers, runs, parts: await partsOf(cx, runs.map(r => r.id)), latest, open, portals: PORTALS, kinds: KINDS };
}
const PLANNER = 'The Planner', codesOf = cx => ask(cx, 'skuCodes', {}, 'SHIPMENT', 'The Shipment Manager').catch(e => ({ error: e.message, list: [] }));
/** 'Zepto|924' → our Inventory SKU, from the SKU Master of the Shipment Manager. */
const skuMap = codes => { const by = new Map(); codes.list.forEach(x => { for (const p of PORTALS) (x[p] || []).forEach(c => { const k = p + '|' + c; if (!by.has(k)) by.set(k, x.sku); }); }); return by; };
const skuIn = (by, portal, ...codes) => codes.filter(Boolean).map(c => by.get(portal + '|' + c)).find(Boolean) || '';
async function poList(cx, token, x = {}) {
  await user(cx, token); const portal = PORTALS.includes(x.portal) ? x.portal : '', q = text(x.q, 60).toLowerCase(), like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%', from = Math.max(0, Math.min(1e5, Number(x.from) | 0));
  const where = `(?1 = '' OR portal = ?1) AND (?2 = 0 OR open = 1) AND (?3 = '' OR lower(po || ' ' || location || ' ' || status) LIKE ?4 ESCAPE '\\' OR EXISTS (SELECT 1 FROM po_lines l WHERE l.portal = pos.portal AND l.po = pos.po AND (lower(l.name || ' ' || l.code) LIKE ?4 ESCAPE '\\' OR l.portal || '|' || l.code IN (SELECT value FROM json_each(?5)) OR l.portal || '|' || l.upc IN (SELECT value FROM json_each(?5)))))`;
  const hits = q ? [...skuMap(await codesOf(cx))].filter(([, sku]) => sku.toLowerCase().includes(q)).map(([k]) => k) : [], a = [portal, x.all ? 0 : 1, q, like, JSON.stringify(hits)];
  const [list, n, sheet, open] = await Promise.all([rows(cx, `SELECT portal, po, status, open, location, ordered, received, released, expires, read_at FROM pos WHERE ${where} ORDER BY released DESC, po DESC LIMIT 25 OFFSET ?6`, ...a, from), row(cx, `SELECT COUNT(*) AS n FROM pos WHERE ${where}`, ...a),
    ask(cx, 'controlPos', {}, 'PLANNER', PLANNER).catch(e => ({ error: e.message })), rows(cx, "SELECT portal, po FROM pos WHERE open = 1 AND (?1 = '' OR portal = ?1) ORDER BY released, po", portal)]);
  const state = r => (!IN_SHEET.includes(r.portal) ? '-' : sheet.error ? '' : sheet[r.portal][r.po] || 'no'); // 'in', 'no', '' = not known, '-' = Blinkit: its ROs are made in the Planner
  return { rows: list.map(r => ({ ...r, sheet: state(r) })), total: n.n, from, sheetError: portal === 'Blinkit' ? '' : sheet.error || '', missing: open.filter(r => state(r) === 'no') };
}

/* ── Production: what to make and order ── */
async function ask(cx, step, b = {}, app = 'PRODUCTION', name = 'Production') {
  let j; try { j = await (await cx.env[app].fetch('https://link/' + step, { method: 'POST', body: JSON.stringify(b), signal: AbortSignal.timeout(25000) })).json(); } catch (e) { console.error(name + ' ' + step + ': ' + e.message); throw new Error(name + ' does not answer right now. Please try again in a minute.'); }
  if (!j.ok) throw new Error(name + ': ' + j.error); return j.result;
}

/* ── POs of Zepto and Swiggy into the Blinkit Google Sheet, by the Planner's own rules ── */
/** A PO as the Planner takes it. Zepto's lines have the material code; the long id beside it comes from the list of ids. */
async function forSheet(cx, list) {
  const j = JSON.stringify(list.map(x => [String(x.portal), String(x.po)])), IN = "(SELECT value->>0, value->>1 FROM json_each(?))";
  const [pos, lines, ids, codes] = await Promise.all([rows(cx, `SELECT portal, po, open, location, ordered, received, released, expires FROM pos WHERE (portal, po) IN ${IN} ORDER BY released, po`, j), rows(cx, `SELECT portal, po, code, upc, name, qty FROM po_lines WHERE (portal, po) IN ${IN} AND qty > 0 ORDER BY code`, j), rows(cx, "SELECT id, code FROM ids WHERE portal = 'Zepto' AND code <> ''"), codesOf(cx)]);
  const by = skuMap(codes), id = new Map(ids.map(x => [x.code, x.id]));
  return pos.map(p => {
    const l = lines.filter(i => i.portal === p.portal && i.po === p.po), units = l.reduce((a, i) => a + i.qty, 0), wh = text(list.find(x => x.portal === p.portal && x.po === p.po).wh, 80);
    const problem = !p.open ? 'This PO is no longer open.' : !l.length ? 'Its items were not read yet. Press Read now in Settings.' : !p.released ? 'Its release date was not read yet. Press Read now in Settings.' : p.ordered != null && p.ordered !== units ? `Its items add up to ${units} pieces, but the PO has ${p.ordered}. Press Read now in Settings.` : '';
    return { problem, units, received: p.received || 0, x: { portal: p.portal, po: p.po, location: p.location, released: p.released, expires: p.expires, wh, lines: l.map(i => ({ code: p.portal === 'Zepto' ? id.get(i.code) || '' : i.code, code2: p.portal === 'Zepto' ? i.code : '', qty: i.qty, name: skuIn(by, p.portal, i.code, i.upc) || i.name || i.code })) } };
  });
}
const chosenPos = list => { if (!Array.isArray(list) || !list.length || list.length > 100) throw new Error('1 to 100 POs at a time.'); return list.filter(x => x && IN_SHEET.includes(x.portal)); };
/** What would happen with each of these POs. Nothing is changed. */
async function poCheck(cx, token, list) {
  await user(cx, token); const all = await forSheet(cx, chosenPos(list)), good = all.filter(p => !p.problem), said = good.length ? await ask(cx, 'controlCheck', { list: good.map(p => p.x) }, 'PLANNER', PLANNER) : [];
  return all.map(p => ({ portal: p.x.portal, po: p.x.po, location: p.x.location, units: p.units, lines: p.x.lines.length, received: p.received, state: '', newRows: [], problem: p.problem, ...(p.problem ? {} : said[good.indexOf(p)]) }));
}
/** One PO into the Sheet. Pressed twice, or the answer got lost: the Planner sees that it is there and leaves it. */
async function poAdd(cx, token, x) {
  await user(cx, token); const [p] = await forSheet(cx, chosenPos([x])); if (!p) throw new Error('This PO is no longer here.'); if (p.problem) throw new Error(p.problem);
  const r = await ask(cx, 'controlAdd', { x: p.x }, 'PLANNER', PLANNER); return { already: r.tab === undefined, tab: r.tab || '', warnings: r.warnings || [] };
}

/* ── Morning list, profit, ads ── */
const WEEK = 7 * 864e5, META = 'id, platform, name, from_day AS "from", to_day AS "to", level, clicks, spend, sales, orders, total, lines, auto, at';
/** A number, or null when the field is empty. */
const amount = (v, name, max = 1e7) => { if (v === '' || v === null || v === undefined) return null; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(name + ': enter a number from 0 to ' + max + '.'); return n; };
const known = p => { if (!PLATFORMS.includes(p)) throw new Error('Choose a platform.'); return p; }, need = (v, n, m) => { v = text(v, n); if (!v) throw new Error(m); return v; };
const limitsOf = async cx => ({ ...LIMITS, ...parseJson((await metas(cx, 'limits')).limits, {}) });
/** What the portals sold and have, each product with our SKU. The numbers come from the SKU Master of the Shipment Manager. */
async function figures(cx, day) {
  const [list, days, ids, codes, at, newest, paid, ads] = await Promise.all([
    rows(cx, 'SELECT * FROM figures f WHERE sales_run = (SELECT MAX(sales_run) FROM figures WHERE portal = f.portal) OR stock_run = (SELECT MAX(stock_run) FROM figures WHERE portal = f.portal)'),
    rows(cx, 'SELECT portal, day, units, amount FROM sales_days WHERE day >= ? ORDER BY day', localTime(cx, new Date(Date.parse(day + 'T06:00:00Z') - 75 * 864e5)).date),
    rows(cx, 'SELECT portal, id, code, upc FROM ids'), codesOf(cx),
    rows(cx, "SELECT portal, kind, MAX(at) AS at FROM parts WHERE kind IN ('sales', 'stock') AND state IN ('ok', 'part') GROUP BY portal, kind"),
    // The newest PO rate of every item. SQLite takes the other columns from the line with the MAX. A PO without its release date goes by its expiry.
    rows(cx, "SELECT l.portal, l.code, l.upc, l.price, l.po, p.released AS day, MAX(COALESCE(NULLIF(p.released, ''), p.expires)) AS last FROM pos p JOIN po_lines l ON l.portal = p.portal AND l.po = p.po WHERE l.price > 0 AND COALESCE(NULLIF(p.released, ''), p.expires) >= ? AND p.status NOT LIKE '%cancel%' AND p.status NOT LIKE '%reject%' GROUP BY l.portal, l.code", localTime(cx, new Date(Date.parse(day + 'T06:00:00Z') - 120 * 864e5)).date),
    rows(cx, 'SELECT * FROM payouts WHERE to_day >= ? ORDER BY to_day DESC', localTime(cx, new Date(Date.parse(day + 'T06:00:00Z') - 75 * 864e5)).date), rows(cx, 'SELECT * FROM campaign_products')]);
  const by = skuMap(codes), other = new Map(ids.map(x => [x.portal + '|' + x.id, x])), last = {};
  list.forEach(x => { const l = last[x.portal] ||= { sales: 0, stock: 0 }; l.sales = Math.max(l.sales, x.sales_run); l.stock = Math.max(l.stock, x.stock_run); });
  const rates = newest.map(x => ({ portal: x.portal, sku: by.get(x.portal + '|' + x.code) || by.get(x.portal + '|' + x.upc) || '', price: x.price, po: x.po, day: x.day, last: x.last })).filter(x => x.sku), tax = Object.fromEntries(codes.list.filter(x => x.tax).map(x => [x.sku, x.tax]));
  const campaigns = ads.map(x => { const o = other.get(x.portal + '|' + x.code); return { ...x, item: o?.code || '', sku: [x.code, o?.code, o?.upc].filter(Boolean).map(c => by.get(x.portal + '|' + c)).find(Boolean) || '' }; });
  return { campaigns, error: codes.error || '', days, at, rates, tax, payouts: paid.filter((x, i) => paid.slice(0, i).filter(y => y.portal === x.portal).length < 4), list: list.map(({ sales_run, stock_run, ...x }) => {
    const o = other.get(x.portal + '|' + x.code), sku = [x.code, x.upc, o?.code, o?.upc].filter(Boolean).map(c => by.get(x.portal + '|' + c)).find(Boolean) || '', sold = sales_run > 0 && sales_run === last[x.portal].sales, there = stock_run > 0 && stock_run === last[x.portal].stock;
    // Not in the newest sales: it sold nothing. Not in the newest stock: nothing is known.
    // The item ID as people know it. Zepto's sales go by a long id; its item code comes with its POs.
    return { ...x, upc: x.upc || o?.upc || '', item: x.portal === 'Zepto' ? o?.code || '' : x.code, sku, ...(sold ? {} : last[x.portal].sales ? { units7: 0, units30: 0, amount30: 0 } : { units7: null, units30: null, amount30: null }), ...(there ? {} : { stock: null, coming: null, price: null, fee: null, charge: null }) };
  }) };
}
async function board(cx, token) {
  await user(cx, token); const now = Date.now(), day = localTime(cx).date;
  const [prod, limits, platforms, prices, skus, campaigns, reports, decisions, expiring, portals] = await Promise.all([ask(cx, 'control').catch(e => ({ error: e.message, list: [] })), limitsOf(cx), rows(cx, 'SELECT * FROM platforms'), rows(cx, 'SELECT * FROM prices'), rows(cx, 'SELECT * FROM skus'), rows(cx, 'SELECT * FROM campaigns'),
    rows(cx, `SELECT ${META} FROM reports ORDER BY to_day DESC, id DESC LIMIT 400`), rows(cx, "SELECT * FROM decisions WHERE state IN ('approved', 'sending') OR at > ? ORDER BY id DESC LIMIT 400", now - 30 * 864e5),
    rows(cx, "SELECT portal, po, location, ordered, received, expires FROM pos WHERE open = 1 AND expires <> '' AND expires >= ? AND expires <= ? AND COALESCE(received, 0) = 0 ORDER BY expires LIMIT 40", day, localTime(cx, new Date(now + 3 * 864e5)).date), figures(cx, day)]);
  return { today: day, now, portals, prod, limits, platforms, prices, skus, campaigns, reports, decisions, expiring };
}
const PRICE = "INSERT INTO prices (platform, sku, price, fees, freight) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (platform, sku) DO UPDATE SET price = ?3, fees = ?4, freight = ?5", SKU = 'INSERT INTO skus (sku, cost, packing, launched, loss) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (sku) DO UPDATE SET cost = ?2, packing = ?3, launched = ?4, loss = ?5';
/** Yes to a suggestion. "Make" goes straight into Production's Jaipur plan; everything else waits on the to-do list until Pramil has done it. */
async function approve(cx, token, x) {
  await user(cx, token); x = x || {}; const key = need(x.key, 600, 'Nothing chosen.'), kind = text(x.kind, 20), now = Date.now(), make = kind === 'make', qty = x.qty === undefined || x.qty === null ? null : whole(Number(x.qty)); if (['make', 'buy'].includes(kind) && !(qty >= 1 && qty <= 100000)) throw new Error('Enter the quantity.');
  if ((await limitsOf(cx)).stop && key.startsWith('ad|')) throw new Error('Ads are stopped. Switch them on in Settings first.');
  // Decided in the statement itself: two taps, or two tabs, never approve the same thing twice.
  const r = await row(cx, `INSERT INTO decisions (key, kind, sku, platform, title, why, was, becomes, qty, place, state, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12 WHERE NOT EXISTS (SELECT 1 FROM decisions WHERE key = ?1 AND (state IN ('approved', 'sending') OR (state = 'done' AND at > ?13))) RETURNING id`,
    key, kind, text(x.sku, 120), text(x.platform, 20), text(x.title, 300), text(x.why, 500), text(x.was, 60), text(x.to, 60), qty, text(x.place, 400), make ? 'sending' : 'approved', now, now - (make ? 2 * MIN : WEEK));
  if (!r) throw new Error('This was already approved.'); if (!make) return { id: r.id };
  try { await ask(cx, 'controlPlan', { sku: text(x.sku, 120), qty, ref: 'd' + r.id }); } catch (e) {
    // "does not answer": it may still have been saved there. The line stays, and "Try again" cannot count twice.
    if (/^Production: /.test(e.message)) await cx.db.prepare("UPDATE decisions SET state = 'undone', done_at = ? WHERE id = ?").bind(Date.now(), r.id).run(); throw e;
  }
  await cx.db.prepare("UPDATE decisions SET state = 'done', done_at = ? WHERE id = ?").bind(Date.now(), r.id).run(); return { id: r.id };
}
/** The debit notes, from the Shipment Manager. Asked for by itself, so that a slow answer never holds up the rest of the page. */
async function notes(cx, token) { await user(cx, token); return ask(cx, 'debitNotes', {}, 'SHIPMENT', 'The Shipment Manager'); }
const api = {
  home, notes, poList, poCheck, poAdd, board, approve,
  async report(cx, token, id) { await user(cx, token); const r = await row(cx, `SELECT ${META}, body FROM reports WHERE id = ?`, Number(id)); if (!r) throw new Error('This report is no longer here.'); return r; },
  reject: (cx, token, x) => write(cx, async () => { await user(cx, token); x = x || {}; change(cx, "INSERT INTO decisions (key, kind, sku, platform, title, why, was, becomes, qty, place, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'no', ?)", need(x.key, 600, 'Nothing chosen.'), text(x.kind, 20), text(x.sku, 120), text(x.platform, 20), text(x.title, 300), text(x.why, 500), text(x.was, 60), text(x.to, 60), text(x.place, 400), Date.now()); return true; }),
  /** Pramil has made the change himself. */
  done: (cx, token, id) => write(cx, async () => { await user(cx, token); const d = await row(cx, 'SELECT state FROM decisions WHERE id = ?', Number(id)); if (!d || d.state !== 'approved') throw new Error('This is no longer on the to-do list.'); change(cx, "UPDATE decisions SET state = 'done', done_at = ? WHERE id = ?", Date.now(), Number(id)); return true; }),
  /** "Try again" for a plan of which Production's answer did not come. */
  async again(cx, token, id) { await user(cx, token); const d = await row(cx, "SELECT * FROM decisions WHERE id = ? AND state = 'sending'", Number(id)); if (!d) throw new Error('This is already done.'); if (Date.now() - d.at > 5 * 36e5) throw new Error('This is too old to try again. Look in Production whether the plan is there, then press Undo here.'); await ask(cx, 'controlPlan', { sku: d.sku, qty: d.qty, ref: 'd' + d.id }); await cx.db.prepare("UPDATE decisions SET state = 'done', done_at = ? WHERE id = ?").bind(Date.now(), d.id).run(); return true; },
  /** Takes an answer back. A plan is also taken out of Production; an ad change that was already made has to be changed back by hand. */
  async undo(cx, token, id) {
    await user(cx, token); const d = await row(cx, 'SELECT * FROM decisions WHERE id = ?', Number(id)); if (!d || d.state === 'undone') throw new Error('This was already undone.');
    if (d.kind === 'make' && d.state === 'done') await ask(cx, 'controlPlan', { sku: d.sku, qty: d.qty, ref: 'd' + d.id, undo: true });
    await cx.db.prepare("UPDATE decisions SET state = 'undone', done_at = ? WHERE id = ?").bind(Date.now(), d.id).run(); return true;
  },
  saveLimits: (cx, token, x) => write(cx, async () => { await user(cx, token); x = x || {}; const step = amount(x.step, 'Largest bid change', 15); setMeta(cx, 'limits', JSON.stringify({ net: amount(x.net, 'Profit to keep', 90), step: step || 15, capDay: amount(x.capDay, 'Ads per day'), capMonth: amount(x.capMonth, 'Ads per month', 1e9), packing: amount(x.packing, 'Packing'), stop: x.stop === true })); return true; }),
  setStop: (cx, token, stop) => write(cx, async () => { await user(cx, token); setMeta(cx, 'limits', JSON.stringify({ ...(await limitsOf(cx)), stop: stop === true })); return true; }),
  savePlatform: (cx, token, p, x) => write(cx, async () => { await user(cx, token); known(p); x = x || {}; change(cx, 'INSERT INTO platforms (platform, fees, freight, gst, acos) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (platform) DO UPDATE SET fees = ?2, freight = ?3, gst = ?4, acos = ?5', p, amount(x.fees, 'Platform fees', 100), amount(x.freight, 'Delivery cost'), amount(x.gst, 'GST', 40), amount(x.acos, 'Target ACOS', 100)); return true; }),
  saveSku: (cx, token, sku, x, p, y) => write(cx, async () => {
    await user(cx, token); sku = need(sku, 120, 'Choose a SKU.'); known(p); x = x || {}; y = y || {}; if (x.launched && !date(x.launched)) throw new Error('Choose the launch date.');
    change(cx, SKU, sku, amount(x.cost, 'Cost'), amount(x.packing, 'Packing'), date(x.launched), amount(x.loss, 'Loss allowed')); change(cx, PRICE, p, sku, amount(y.price, 'Selling price'), amount(y.fees, 'Platform fees', 100), amount(y.freight, 'Delivery cost')); return true;
  }),
  /** From a file: [{ sku, price?, cost?, packing? }]. An empty cell changes nothing. */
  saveMany: (cx, token, p, list) => write(cx, async () => {
    await user(cx, token); known(p); if (!Array.isArray(list) || !list.length || list.length > 2000) throw new Error('1 to 2000 SKUs at a time.');
    const l = list.map(r => ({ sku: need(r && r.sku, 120, 'A line has no SKU.'), price: amount(r.price, r.sku + ' price'), cost: amount(r.cost, r.sku + ' cost'), packing: amount(r.packing, r.sku + ' packing') })), j = JSON.stringify(l);
    change(cx, "INSERT INTO skus (sku, cost, packing) SELECT value->>'sku', value->>'cost', value->>'packing' FROM json_each(?) WHERE value->>'cost' IS NOT NULL OR value->>'packing' IS NOT NULL ON CONFLICT (sku) DO UPDATE SET cost = COALESCE(excluded.cost, cost), packing = COALESCE(excluded.packing, packing)", j);
    change(cx, "INSERT INTO prices (platform, sku, price) SELECT ?1, value->>'sku', value->>'price' FROM json_each(?2) WHERE value->>'price' IS NOT NULL ON CONFLICT (platform, sku) DO UPDATE SET price = excluded.price", p, j); return l.length;
  }),
  mapCampaign: (cx, token, p, campaign, sku) => write(cx, async () => { await user(cx, token); known(p); campaign = need(campaign, 120, 'Choose a campaign.'); sku = text(sku, 120); if (sku) change(cx, 'INSERT INTO campaigns (platform, campaign, sku) VALUES (?1, ?2, ?3) ON CONFLICT (platform, campaign) DO UPDATE SET sku = ?3', p, campaign, sku); else change(cx, 'DELETE FROM campaigns WHERE platform = ? AND campaign = ?', p, campaign); return true; }),
  /** x = { platform, name, from, to, level, clicks, spend, sales, orders, total, lines, body } — body: the lines as one text (public/reports.js). */
  saveReport: (cx, token, x) => write(cx, async () => {
    await user(cx, token); x = x || {}; known(x.platform); const from = date(x.from), to = date(x.to), body = String(x.body || ''); if (!from || !to || from > to) throw new Error('Choose the first and the last day of the report.'); if (to > localTime(cx).date) throw new Error('The last day of the report is in the future.');
    if (body.length > 1.8e6 || !body.startsWith('[[')) throw new Error(body.length > 1.8e6 ? 'This report is too big. Download it for fewer days.' : 'No lines were found in this report.'); if (!LEVELS.includes(x.level)) throw new Error('Unknown report.');
    change(cx, 'DELETE FROM reports WHERE platform = ? AND from_day = ? AND to_day = ? AND level = ?', x.platform, from, to, x.level); // the same report again takes the place of the old one
    change(cx, 'INSERT INTO reports (platform, name, from_day, to_day, level, clicks, spend, sales, orders, total, lines, body, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', x.platform, text(x.name, 120), from, to, x.level, amount(x.clicks, 'Clicks', 1e10) || 0, amount(x.spend, 'Spend', 1e10) || 0, amount(x.sales, 'Sales', 1e11) || 0, amount(x.orders, 'Orders', 1e9) || 0, amount(x.total, 'Total sales', 1e11), whole(x.lines) || 0, body, Date.now()); return true;
  }),
  removeReport: (cx, token, id) => write(cx, async () => { await user(cx, token); change(cx, 'DELETE FROM reports WHERE id = ?', Number(id)); return true; }),
  async poLines(cx, token, portal, po) { await user(cx, token); const [l, codes] = await Promise.all([rows(cx, 'SELECT code, upc, name, qty FROM po_lines WHERE portal = ? AND po = ? ORDER BY name, code', String(portal), String(po)), codesOf(cx)]), by = skuMap(codes); return l.map(i => ({ ...i, sku: skuIn(by, String(portal), i.code, i.upc) })); },
  /** The daily timer: from any phone or computer. The office computer picks it up within 15 minutes. */
  setDaily: (cx, token, on, time) => write(cx, async () => {
    await user(cx, token); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) throw new Error('Choose a time.');
    setMeta(cx, 'daily_on', on === true ? '1' : '0'); setMeta(cx, 'daily_time', time); return true;
  }),
  /** "Read now": the next time an office computer asks, it is told to read. pc: the computer where it was pressed, which goes first. */
  readNow: (cx, token, pc) => write(cx, async () => { await user(cx, token); const l = await rows(cx, 'SELECT id FROM computers'); if (!l.length) throw new Error('Add this computer first.'); setMeta(cx, 'asked_at', Date.now()); setMeta(cx, 'asked_pc', l.some(c => c.id === pc) ? pc : ''); return true; }),
  /** Gives the key once. The page hands it to the extension in the same browser. */
  addComputer: (cx, token, name) => write(cx, async () => {
    await user(cx, token); name = text(name, 40); if (!name) throw new Error('Enter a name for this computer.');
    if ((await row(cx, 'SELECT COUNT(*) AS n FROM computers')).n >= 10) throw new Error('10 computers at most. Remove an old one first.');
    const key = newCode(), id = newCode().slice(0, 12); change(cx, 'INSERT INTO computers (id, name, key_hash, created_at) VALUES (?, ?, ?, ?)', id, name, await sha256(key), Date.now()); return { id, key };
  }),
  removeComputer: (cx, token, id) => write(cx, async () => { await user(cx, token); change(cx, 'DELETE FROM computers WHERE id = ?', String(id)); return true; }),
};

/* ── The extension ── */
/** Should this computer read now? Asked for by hand, or the daily time has passed and today is not complete (3 tries, an hour apart). */
export function due({ on, time, askedAt, askedPc }, runs, now, clock, pc) {
  const last = runs[0]; if (last && !last.ended_at && now - last.started_at < STUCK) return false; // another one is reading
  if (askedAt && now - askedAt < 12 * 60 * MIN && !(last && last.started_at >= askedAt)) return !askedPc || askedPc === pc || now - askedAt > STUCK; // it did not start there: any other one may
  if (!on || clock < time) return false;
  return !runs.some(r => r.good) && runs.length < TRIES && !(last && now - last.started_at < 60 * MIN);
}
const clockNow = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(11, 16);
/** A reading is complete when nothing in it needs another try. */
const runsToday = (cx, day) => rows(cx, "SELECT r.id, r.started_at, r.ended_at, (r.ended_at IS NOT NULL AND EXISTS (SELECT 1 FROM parts p WHERE p.run = r.id AND p.state = 'ok') AND NOT EXISTS (SELECT 1 FROM parts p WHERE p.run = r.id AND p.state IN ('sign', 'bad', 'part'))) AS good FROM runs r WHERE r.day = ? ORDER BY r.id DESC", day);
/** One statement for a whole list, so a big list stays inside the free plan. */
const LINE = "INSERT OR REPLACE INTO po_lines (portal, po, code, upc, name, qty, price) SELECT ?1, value->>'po', value->>'code', value->>'upc', value->>'name', value->>'qty', value->>'price' FROM json_each(?2)";
const PO = `INSERT INTO pos (portal, po, status, open, location, ordered, received, released, expires, has_lines, first_seen, read_at)
  SELECT ?1, value->>'po', value->>'status', value->>'open', value->>'location', value->>'ordered', value->>'received', value->>'released', value->>'expires', value->>'has', ?3, ?3 FROM json_each(?2) WHERE true
  ON CONFLICT (portal, po) DO UPDATE SET status = excluded.status, open = excluded.open, location = CASE WHEN excluded.location = '' THEN location ELSE excluded.location END, ordered = COALESCE(excluded.ordered, ordered), received = COALESCE(excluded.received, received),
    released = CASE WHEN excluded.released = '' THEN released ELSE excluded.released END, expires = CASE WHEN excluded.expires = '' THEN expires ELSE excluded.expires END, has_lines = MAX(has_lines, excluded.has_lines), read_at = excluded.read_at`;
/** Up to version 0.8.2 the extension sent a hundredth of the whole line's amount as Swiggy's price. */
const lineTotals = v => { const [a, b, c] = String(v || '').split('.').map(Number); return a * 1e4 + b * 100 + c < 803; };
const perPiece = r => (r && Array.isArray(r.lines) ? { ...r, lines: r.lines.map(i => (i && i.price > 0 && i.qty > 0 ? { ...i, price: Math.round(i.price * 1e4 / i.qty) / 100 } : i)) } : r);
function cleanPos(list) {
  if (!Array.isArray(list) || list.length > 300) throw new Error('300 POs at a time at most.');
  const seen = new Set(), pos = [], lines = [];
  list.forEach(r => {
    const po = text(r && r.po, 40); if (!po || seen.has(po)) return; seen.add(po); const l = Array.isArray(r.lines) ? r.lines.slice(0, 500) : null, codes = new Map();
    (l || []).forEach(i => { const code = text(i.code || i.upc, 40), qty = whole(i.qty); if (!code || qty == null) return; const had = codes.get(code); if (had) had.qty += qty; else codes.set(code, { po, code, upc: text(i.upc, 40), name: text(i.name, 200), qty, price: typeof i.price === 'number' && Number.isFinite(i.price) ? i.price : null }); });
    lines.push(...codes.values()); pos.push({ po, status: text(r.status, 40), open: r.open ? 1 : 0, location: text(r.location, 120), ordered: whole(r.ordered), received: whole(r.received), released: date(r.released), expires: date(r.expires), has: codes.size ? 1 : 0 });
  });
  return { pos, lines };
}
const LEVELS = ['term', 'target', 'campaign'];
/** The extension's daily ad figures become a report, like an uploaded one. */
async function saveAds(cx, b, now) {
  const from = date(b.from), to = date(b.to); if (!from || !to || from > to || !LEVELS.includes(b.level) || !Array.isArray(b.rows) || !b.rows.length || b.rows.length > 4000) throw new Error('These ad figures are not complete.');
  const n = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0), l = b.rows.map(r => [...[0, 1, 2, 3, 4, 5].map(i => text(r[i], 120)), ...[6, 7, 8, 9, 10].map(i => n(r[i]))]).filter(r => r[0]), sum = i => Math.round(l.reduce((a, r) => a + r[i], 0) * 100) / 100, body = JSON.stringify(l); if (!l.length || body.length > 1.8e6) throw new Error('These ad figures cannot be saved.');
  const old = localTime(cx, new Date(now - 4 * 864e5)).date, gone = localTime(cx, new Date(now - 60 * 864e5)).date;
  const real = new Set(l.map(r => r[0])), its = (Array.isArray(b.products) ? b.products.slice(0, 8000) : []).filter(Array.isArray).map(r => ({ campaign: text(r[0], 120), code: text(r[1], 60), name: text(r[2], 200), sales: n(r[3]) })).filter(x => real.has(x.campaign) && x.code), its$ = JSON.stringify(its);
  // The products of a campaign are replaced as a whole, and only when they were read.
  if (its.length) await cx.db.batch([cx.db.prepare("DELETE FROM campaign_products WHERE portal = ?1 AND campaign IN (SELECT value->>'campaign' FROM json_each(?2))").bind(b.portal, its$),
    cx.db.prepare("INSERT INTO campaign_products (portal, campaign, code, name, sales) SELECT ?1, value->>'campaign', value->>'code', value->>'name', value->>'sales' FROM json_each(?2) WHERE true ON CONFLICT (portal, campaign, code) DO UPDATE SET sales = sales + excluded.sales").bind(b.portal, its$)]);
  await cx.db.batch([cx.db.prepare('DELETE FROM reports WHERE auto = 1 AND platform = ? AND level = ? AND to_day = ?').bind(b.portal, b.level, to),
    cx.db.prepare("INSERT INTO reports (platform, name, from_day, to_day, level, clicks, spend, sales, orders, total, lines, body, at, auto) VALUES (?, 'Read by the extension', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 1)").bind(b.portal, from, to, b.level, sum(7), sum(8), sum(9), sum(10), l.length, body, now),
    cx.db.prepare("UPDATE reports SET body = '[]' WHERE auto = 1 AND platform = ? AND to_day < ? AND body <> '[]'").bind(b.portal, old), cx.db.prepare('DELETE FROM reports WHERE auto = 1 AND to_day < ?').bind(gone)]); // only the totals of older days are needed
  return l.length;
}
const FIGURES = {
  sales: `INSERT INTO figures (portal, code, upc, name, units7, units30, amount30, sales_run) SELECT ?1, value->>'code', value->>'upc', value->>'name', value->>'units7', value->>'units30', value->>'amount30', ?3 FROM json_each(?2) WHERE true
    ON CONFLICT (portal, code) DO UPDATE SET upc = CASE WHEN excluded.upc = '' THEN upc ELSE excluded.upc END, name = excluded.name, units7 = excluded.units7, units30 = excluded.units30, amount30 = excluded.amount30, sales_run = excluded.sales_run`,
  stock: `INSERT INTO figures (portal, code, upc, name, stock, coming, price, fee, charge, stock_run) SELECT ?1, value->>'code', value->>'upc', value->>'name', value->>'stock', value->>'coming', value->>'price', value->>'fee', value->>'charge', ?3 FROM json_each(?2) WHERE true
    ON CONFLICT (portal, code) DO UPDATE SET upc = CASE WHEN excluded.upc = '' THEN upc ELSE excluded.upc END, name = excluded.name, stock = excluded.stock, coming = excluded.coming, price = excluded.price, fee = excluded.fee, charge = excluded.charge, stock_run = excluded.stock_run`,
};
/** What a portal sold and still has. A reading always holds all products of the portal. */
async function saveFigures(cx, b, run) {
  if (!Array.isArray(b.rows) || b.rows.length > 2000) throw new Error('2,000 products at a time at most.');
  const real = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null), by = new Map(), base = r => ({ code: text(r.code, 60), upc: text(r.upc, 40), name: text(r.name, 200) });
  b.rows.forEach(r => { const x = r && base(r); if (!x || !x.code) return; by.set(x.code, b.do === 'sales' ? { ...x, units7: whole(r.units7) || 0, units30: whole(r.units30) || 0, amount30: real(r.amount30) || 0 } : { ...x, stock: whole(r.stock), coming: whole(r.coming), price: real(r.price), fee: real(r.fee), charge: real(r.charge) }); });
  const days = b.do === 'sales' && Array.isArray(b.days) ? b.days.slice(0, 100).filter(d => Array.isArray(d) && date(d[0])).map(d => ({ day: d[0], units: whole(d[1]) || 0, amount: real(d[2]) || 0 })) : [];
  const sum = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : 0), payouts = b.do === 'stock' && Array.isArray(b.payouts) ? b.payouts.slice(0, 12).filter(x => x && date(x.from) && date(x.to) && x.sales > 0).map(x => ({ from: x.from, to: x.to, ...Object.fromEntries(['sales', 'orders', 'stock', 'other', 'added', 'paid'].map(k => [k, sum(x[k])])) })) : [];
  await cx.db.batch([cx.db.prepare(FIGURES[b.do]).bind(b.portal, JSON.stringify([...by.values()]), run),
    cx.db.prepare("INSERT OR REPLACE INTO sales_days (portal, day, units, amount) SELECT ?1, value->>'day', value->>'units', value->>'amount' FROM json_each(?2)").bind(b.portal, JSON.stringify(days)),
    cx.db.prepare("INSERT OR REPLACE INTO payouts (portal, from_day, to_day, sales, orders, stock, other, added, paid) SELECT ?1, value->>'from', value->>'to', value->>'sales', value->>'orders', value->>'stock', value->>'other', value->>'added', value->>'paid' FROM json_each(?2)").bind(b.portal, JSON.stringify(payouts))]);
  return by.size;
}
async function collect(cx, request) {
  const key = (request.headers.get('Authorization') || '').replace(/^Bearer /, ''), pc = /^[0-9a-f]{64}$/.test(key) ? await row(cx, 'SELECT id, name, version FROM computers WHERE key_hash = ?', await sha256(key)) : null;
  if (!pc) return { ok: false, gone: true, error: 'This computer is not known in the Control Room (any more).' };
  const b = parseJson(await request.text(), {}), now = Date.now(), day = localTime(cx).date, run = Number(b.run) || 0;
  const mine = async () => { if (!(await row(cx, 'SELECT 1 AS x FROM runs WHERE id = ? AND computer = ? AND ended_at IS NULL', run, pc.id))) throw new Error('This reading is no longer open.'); };
  if (b.do === 'hello') {
    await cx.db.prepare('UPDATE computers SET seen_at = ?, version = ? WHERE id = ?').bind(now, text(b.version, 20), pc.id).run();
    return { ok: true, name: pc.name, due: due(await settings(cx), await runsToday(cx, day), now, clockNow(), pc.id) };
  }
  if (b.do === 'start') {
    // Decided in the statement itself, so two computers never read at the same time.
    const r = await row(cx, 'INSERT INTO runs (day, computer, started_at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM runs WHERE ended_at IS NULL AND started_at > ?4) RETURNING id', day, pc.id, now, now - STUCK);
    if (!r) return { ok: true, run: 0 };
    const known = {}; (await rows(cx, 'SELECT portal, po FROM pos WHERE has_lines = 1 AND released >= ?', localTime(cx, new Date(now - 130 * 864e5)).date)).forEach(x => (known[x.portal] ||= []).push(x.po));
    return { ok: true, run: r.id, known };
  }
  if (b.do === 'pos') {
    await mine(); if (!PORTALS.includes(b.portal)) throw new Error('Unknown portal.'); const { pos, lines } = cleanPos(b.portal === 'Swiggy' && lineTotals(pc.version) ? b.rows.map(perPiece) : b.rows), full = JSON.stringify(pos.filter(p => p.has).map(p => p.po));
    // The items of a PO are replaced as a whole, and only when they were read.
    await cx.db.batch([cx.db.prepare('DELETE FROM po_lines WHERE portal = ? AND po IN (SELECT value FROM json_each(?))').bind(b.portal, full), cx.db.prepare(LINE).bind(b.portal, JSON.stringify(lines)), cx.db.prepare(PO).bind(b.portal, JSON.stringify(pos), now)]);
    return { ok: true, saved: pos.length };
  }
  if (b.do === 'sales' || b.do === 'stock') { await mine(); if (!PORTALS.includes(b.portal)) throw new Error('Unknown portal.'); return { ok: true, saved: await saveFigures(cx, b, run) }; }
  if (b.do === 'ids') {
    await mine(); if (!PORTALS.includes(b.portal) || !Array.isArray(b.rows) || b.rows.length > 2000) throw new Error('Unknown numbers.');
    await cx.db.prepare("INSERT OR REPLACE INTO ids (portal, id, code, upc) SELECT ?1, value->>0, value->>1, value->>2 FROM json_each(?2)").bind(b.portal, JSON.stringify(b.rows.filter(r => Array.isArray(r) && text(r[0], 60)).map(r => [text(r[0], 60), text(r[1], 40), text(r[2], 40)]))).run(); return { ok: true };
  }
  if (b.do === 'ads') { await mine(); if (!PORTALS.includes(b.portal)) throw new Error('Unknown portal.'); return { ok: true, saved: await saveAds(cx, b, now) }; }
  if (b.do === 'part') {
    await mine(); if (!PORTALS.includes(b.portal) || !KINDS.includes(b.kind) || !STATES.includes(b.state)) throw new Error('Unknown part.');
    await cx.db.prepare('INSERT OR REPLACE INTO parts (run, portal, kind, state, text, count, at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(run, b.portal, b.kind, b.state, text(b.text, 400), whole(b.count) || 0, now).run(); return { ok: true };
  }
  if (b.do === 'end') { await mine(); await cx.db.prepare('UPDATE runs SET ended_at = ? WHERE id = ?').bind(now, run).run(); return { ok: true }; }
  throw new Error('Unknown action.');
}

const app = {
  name: 'Control Room', api, reads: 'home notes poList poLines board report approve again undo', user, sheets: {},
  /** Set in Portals: People → Permissions. Everybody but Pramil has the login 'staff': their permissions go by the person's number, which is in their token. Nothing set = everything. */
  rights: { cat, id: "CASE WHEN s.person = 'staff' THEN substr(s.token, 8, 12) ELSE '' END", get: async () => ({ role: 'staff', perms: [] }), set: () => {} },
  /** One login. Portals opens it only for its owner, Pramil, and offers it to nobody else (owner: true in apps/portals/src/index.js). */
  portal: {
    list: async () => [{ id: 'owner', name: 'Pramil', role: 'Owner' }, { id: 'staff', name: 'Given by Pramil', role: 'Staff' }], // both see and do everything
    async login(cx, id, token) { await cx.db.batch([cx.db.prepare('DELETE FROM sessions WHERE until < ?').bind(Date.now()), cx.db.prepare('INSERT INTO sessions (token, person, until) VALUES (?, ?, ?)').bind(token, id, Date.now() + 30 * 864e5)]); return { local: { control_token: token } }; },
  },
};
const base = server(app);
export const PortalLink = portalLink(app);
export default {
  async fetch(request, env, exec) {
    if (new URL(request.url).pathname !== '/collect' || request.method !== 'POST') return base.fetch(request, env, exec);
    const cx = { env, db: env.DB, exec, memo: {}, stmts: null, push: [] }; let out;
    try { if (Number(request.headers.get('Content-Length')) > 4e6) throw new Error('Too much at once.'); out = await collect(cx, request); } catch (e) { const m = String((e && e.message) || e), broken = e instanceof TypeError || /D1_ERROR|SQLITE/.test(m); if (broken) console.error('collect ' + nowIso() + ': ' + m); out = { ok: false, error: broken ? 'The Control Room could not save this.' : m }; }
    return Response.json(out, { headers: { 'Cache-Control': 'no-store' } });
  },
};
