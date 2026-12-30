// Everything that turns portal answers into rows. No browser parts in here, so it can be tested on its own.
export const LOOKBACK = 60;
const DAY = 864e5;
export const num = v => { if (typeof v === 'number') return v; const n = parseFloat(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
/** Any portal date as yyyy-mm-dd in Indian time. */
export function day(v) {
  if (v == null || v === '' || v === 0) return '';
  if (typeof v === 'object') return v.seconds ? day(v.seconds * 1000) : '';
  let t = typeof v === 'number' ? v : /^\d{10,13}$/.test(v) ? +v : NaN;
  if (Number.isNaN(t)) {
    const s = String(v).trim(); if (/^\d{4}-\d\d-\d\d$/.test(s)) return s;
    const m = /(\d{1,2})[ -/]([A-Za-z]{3})[a-z]*[ -/,]+(\d{2,4})/.exec(s);
    if (m) { const k = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) / 3; if (k >= 0) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    t = Date.parse(/^\d{4}-\d\d-\d\d[T ][\d:.]+$/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
  } else if (t < 1e11) t *= 1000;
  return Number.isFinite(t) ? new Date(t + 5.5 * 36e5).toISOString().slice(0, 10) : '';
}
export const start = n => Date.parse(day(Date.now() - n * DAY) + 'T00:00:00+05:30');
/** Runs f over the list, n at a time, and keeps the order. */
export async function pool(list, n, f) { const out = []; let k = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (k < list.length) { const i = k++; out[i] = await f(list[i], i); } })); return out; }
/** Every list of objects inside an answer, longest first: [{path, rows}] */
export function lists(o, path = '', out = [], d = 0) {
  if (d > 7 || !o || typeof o !== 'object') return out;
  if (Array.isArray(o)) { if (o.length && typeof o[0] === 'object' && o[0]) out.push({ path, rows: o }); o.slice(0, 1).forEach(x => lists(x, path + '[]', out, d + 1)); }
  else Object.entries(o).forEach(([k, v]) => lists(v, path ? path + '.' + k : k, out, d + 1));
  return d ? out : out.sort((a, b) => b.rows.length - a.rows.length);
}
export const at = (o, path) => path === '' ? o : path.split('.').reduce((x, k) => x?.[k], o);
/** One row with its inner objects opened up: {a:{b:1}} → {'a.b':1} */
export function flat(o, p = '', out = {}, d = 0) { if (o && typeof o === 'object' && !Array.isArray(o) && d < 4) Object.entries(o).forEach(([k, v]) => flat(v, p ? p + '.' + k : k, out, d + 1)); else out[p] = o; return out; }
/** First value whose name fits one of the patterns (tried in order) and passes the check. */
export function pick(row, names, ok = v => v != null && v !== '' && typeof v !== 'object') { const f = flat(row), ks = Object.keys(f); for (const re of names) { const k = ks.find(k => re.test(k.replace(/[_\s.]/g, '').toLowerCase()) && ok(f[k])); if (k) return f[k]; } return undefined; }

// ── Swiggy ──────────────────────────────────────────────
/** Asks Swiggy for every row of a list, 100 at a time. */
export const swiggyAll = (ctx, T) => async (url, body, key) => {
  const rows = [], seen = new Set();
  for (let p = 1; p <= 20; p++) {
    const r = await ctx.ask(T.i, url, JSON.stringify({ ...body, pagination: { page_number: p, size: 100 } }));
    const d = r.json?.data; if (r.error || r.status !== 200 || !d) throw new Error(`Swiggy did not answer (${r.error || r.status})`);
    const got = Object.values(d).find(Array.isArray) || []; let fresh = 0;
    got.forEach(x => { const k = key(x); const had = seen.has(k); seen.add(k); if (!had) { fresh++; rows.push(x); } });
    if (got.length < 100 || !fresh) return rows;
  }
  throw new Error('Swiggy has more than 2,000 rows. The list would be cut short.');
};
export async function swiggy(ctx) {
  const T = await ctx.wait('https://partner.instamart.in/im-vendor/po-dashboard', c => c.json?.data?.purchase_orders && c.body.includes('brand_company_id'));
  const base = T.url.slice(0, T.url.indexOf('/v1/') + 4), brand = JSON.parse(T.body).filters.brand_company_id;
  const now = Date.now(), since = start(LOOKBACK), old = start(2 * LOOKBACK);
  const all = swiggyAll(ctx, T);
  const f = { brand_company_id: brand };
  ctx.say('Reading POs, GRNs and debit notes');
  const [pos, gr, pr, rtv] = await Promise.all([
    all(T.url, { filters: { 'order_dates.release_date': old, ...f, 'selling_party.id': '' }, sort: [{ sort_by: 'pending_qty', sort_order: 'DESC' }], query: { id: '', 'ship_to_party.name': '' } }, x => x.purchase_order_id),
    all(base + 'searchGrns', { filters: { ...f, 'selling_party.id': '', created_time: since }, sort: [{ sort_order: 'DESC', sort_by: 'total_qc_amount_breakdown.rejected_amount' }], query: { 'selling_party.id': '' } }, x => x.id),
    all(base + 'searchPurchaseReturns', { filters: { 'confirmation_date.min': since, 'confirmation_date.max': now, ...f, 'return_to_party.id': '' }, sort: [{ sort_by: 'confirmation_date', sort_order: 'DESC' }], query: { id: '', 'ship_from_party.name': '' } }, x => x.id),
    all(base + 'search/rtv', { filters: { category_ids: '', 'confirmation_time.min': since, 'confirmation_time.max': now, ...f, supplier_id: '' }, sort: [{ sort_by: 'confirmation_time', sort_order: 'DESC' }], query: { id: '', 'ship_from_party.name': '', 'receiving_party.id': '' } }, x => x.id),
  ]);
  const po = new Map(pos.map(x => [x.purchase_order_id, x])), by = new Map();
  gr.forEach(x => {
    const ref = x.purchase_order_id, g = by.get(ref) || { platform: 'Swiggy', ref, grnNo: [], location: x['ship_to_party.name'] || '', invoice: '', ordered: po.has(ref) ? num(po.get(ref).total_quantity) : null, received: 0, date: '', status: /COMPLETED|FULFILLED|CLOSED/.test(po.get(ref)?.status) ? 'Fulfilled' : String(po.get(ref)?.status || '').replace('STATUS_', '') };
    g.grnNo.push(x.id); g.received += num(x['qc_qty_breakdown.accepted_qty']); const dt = day(x.created_time); if (dt > g.date) g.date = dt; by.set(ref, g);
  });
  const grns = [...by.values()], dns = [], lines = [], dnLines = [], full = [], notes = [], known = ctx.known || new Map();
  // Ordered quantity and price per item, from the PO itself. An item that was not received at all is only listed there.
  const items = new Map(), money = m => m ? num(m.units) + num(m.nanos) / 1e9 : 0;
  // Swiggy calls it "unit cost", but it is the amount of the whole line in rupees, so it is divided by the quantity.
  const each = (x, m) => num(x.qty) > 0 ? money(m) / num(x.qty) : 0;
  const poItems = async ref => { if (!items.has(ref)) items.set(ref, all(base + 'listPurchaseOrderLines', { filters: { purchase_order_id: ref } }, l => l.external_item_code).then(l => new Map(l.map(x => [String(x.external_item_code), { qty: num(x.qty), name: x.description || '', incl: each(x, x.unit_cost_price_including_tax), excl: each(x, x.unit_cost_price_excluding_tax) }])))); return items.get(ref); };
  const short = grns.filter(g => g.ordered != null && g.received < g.ordered);
  ctx.say(`Reading the items of ${short.length} short GRNs and ${pr.length} debit notes`);
  grns.filter(g => g.ordered != null && g.received === g.ordered).forEach(g => full.push(g.ref));
  await pool(short, 4, async g => {
    try {
      const got = new Map(), po1 = await poItems(g.ref);
      for (const id of g.grnNo) (await all(base + 'grn/searchGrnLines', { filters: { ...f, grn_line: { grn_id: id } }, sort: [{ sort_order: 'DESC', sort_by: 'total_qc_amount_breakdown.rejected_amount' }], query: { item_attributes: { name: '', category: '' } } }, l => l.external_item_code)).forEach(l => got.set(String(l.external_item_code), (got.get(String(l.external_item_code)) || 0) + num(l['qc_qty_breakdown.accepted_qty'])));
      const sum = [...got.values()].reduce((a, b) => a + b, 0); if (sum !== g.received || !po1.size) throw 0;
      po1.forEach((p, code) => { const rc = got.get(code) || 0; if (rc < p.qty) lines.push({ platform: 'Swiggy', ref: g.ref, itemCode: code, upc: code, name: p.name, ordered: p.qty, received: rc }); });
      full.push(g.ref);
    } catch { notes.push(`The items of ${g.ref} could not be read.`); }
  });
  await pool(pr, 4, async x => {
    const po1 = x.purchase_order_id ? await poItems(x.purchase_order_id).catch(() => new Map()) : new Map();
    const l = await all(base + 'searchPurchaseReturnLines', { filters: { ...f, purchase_return_id: x.id }, sort: [{ sort_order: 'DESC', sort_by: 'total_qc_amount_breakdown.total_rejected_amount.amount_including_tax' }], query: {} }, l => l.external_item_code).catch(() => []);
    // The portal calls every amount "including tax". The PO's price shows which one it really is.
    const rows = l.map(i => { const p = po1.get(String(i.external_item_code)), q = num(i.qc_quantity_breakdown?.rejected_quantity), a = num(i['total_qc_amount_breakdown.total_rejected_amount.amount_including_tax']); if (!q) return null; const u = a / q, near = v => v && Math.abs(u - v) < 0.03; return { code: String(i.external_item_code), name: (i.item_attributes?.name || '').trim(), q, excl: near(p?.incl) || near(p?.excl) ? p.excl * q : null, incl: near(p?.excl) ? p.incl * q : a }; }).filter(Boolean);
    const total = Math.round((rows.length ? rows.reduce((a, i) => a + i.incl, 0) : num(x['total_qc_amount_breakdown.total_rejected_amount.amount_including_tax'])) * 100) / 100, date = day(x.confirmation_date);
    dns.push({ platform: 'Swiggy', dnNo: x.id, kind: 'Discrepancy', po: x.purchase_order_id || '', invoice: x.invoice_number || '', date, qty: num(x.qc_quantity_breakdown?.rejected_quantity), amount: total, pdf: '' });
    const g = by.get(x.purchase_order_id); if (g && x.invoice_number) g.invoice = x.invoice_number;
    if (rows.length && rows.every(i => i.excl != null)) rows.forEach(i => dnLines.push({ platform: 'Swiggy', ref: x.purchase_order_id || x.id, dnNo: x.id, date, total, upc: i.code, qty: i.q, amount: Math.round(i.excl * 100) / 100, reason: 'Discrepancy', remark: i.name, pdf: '' }));
  });
  rtv.forEach(x => {
    // "Returned" comes without GST and "raised" with it. When nothing changed in between, "raised" is the full amount.
    const back = num(x['returned_amount_breakdown.amount_including_tax']), up = num(x['raised_amount_breakdown.amount_including_tax']); if (!back) return;
    dns.push({ platform: 'Swiggy', dnNo: x.id, kind: 'Purchase Return', po: '', invoice: '', date: day(x.confirmation_time), qty: num(x.returned_qty), amount: num(x.raised_qty) === num(x.returned_qty) && up > back ? up : back, alt: back, pdf: '' });
  });
  return { grns, dns, lines, dnLines, full, notes, partial: notes.length > 0 };
}

// ── Paging for lists whose exact request is learned from the page ──
const SIZE = /^(limit|size|page_?size|per_?page|page_?limit)$/i, PAGE = /^(page|page_?(no|num|number|index))$/i, OFF = /^(offset|skip|from_?index)$/i, FROM = /(start|from)_?(date|time|at|epoch)?$|^(min|since)|date_?(from|start)/i;
/** The same request for another page: changes only size, page/offset and (when asked) the start date. */
export function turn(url, body, k, size, sinceMs) {
  const u = new URL(url); let how = null, bigger = false;
  const first = {}; // the page's own first page number (0 or 1)
  const val = (key, v) => {
    const n = v !== '' && v !== null && !Number.isNaN(+v);
    if (SIZE.test(key) && n) { bigger = true; return size ?? v; }
    if (PAGE.test(key) && n) { how = how || 'page'; first[key] = +v; return +v + k; }
    if (OFF.test(key) && n) { how = 'offset'; return null; }
    if (sinceMs && FROM.test(key)) { const t = n ? (+v < 1e11 ? +v * 1000 : +v) : Date.parse(v); if (t > Date.UTC(2020, 0) && t > sinceMs) return n ? (+v < 1e11 ? Math.round(sinceMs / 1000) : sinceMs) : /T/.test(v) ? new Date(sinceMs).toISOString() : /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(sinceMs).toISOString().slice(0, 10) : v; }
    return v;
  };
  const offs = [];
  [...u.searchParams].forEach(([key, v]) => { const r = val(key, v); if (r === null) offs.push(s => u.searchParams.set(key, s)); else if (r !== v) u.searchParams.set(key, r); });
  let b = body;
  if (body) { try { const o = JSON.parse(body); (function walk(x) { Object.entries(x).forEach(([key, v]) => { if (v && typeof v === 'object') walk(v); else if (typeof v === 'number' || typeof v === 'string') { const r = val(key, v); if (r === null) offs.push(s => { x[key] = typeof v === 'number' ? s : String(s); }); else x[key] = typeof v === 'number' && r !== v ? +r : r; } }); })(o); b = () => JSON.stringify(o); } catch { b = body; } }
  return { how, bigger, make(offset) { offs.forEach(f => f(offset)); return { url: u.href, body: typeof b === 'function' ? b() : b }; } };
}
/** All rows of a list the page asked for. Tries 100 a time and a longer period; falls back to the page's own size. */
export async function whole(ctx, T, path, key, sinceMs, stop = () => false, offsetIsPage = false) {
  const own = at(T.json, path) || [], own1 = own.length;
  // How many rows the portal itself says there are (a "total" beside the list).
  const totalOf = j => { const k = path.split('.').slice(0, -1), o = (k.length ? at(j, k.join('.')) : j) || {}, n = Object.keys(o).find(x => /^total(_?(count|records?|elements|rows|items))?$/i.test(x) && typeof o[x] === 'number'); return n ? o[n] : null; };
  for (const [size, since] of [[100, sinceMs], [null, sinceMs], [null, 0]]) {
    const rows = [], seen = new Set(); let done = false, bad = false, ended = false, total = null, step = turn(T.url, T.body, 0, size, since);
    for (let p = 0; p < 60 && !done; p++) {
      const t = turn(T.url, T.body, p, size, since), q = t.make(offsetIsPage ? p : rows.length), r = await ctx.ask(T.i, q.url, q.body), got = r.json && at(r.json, path);
      if (r.error || r.status !== 200 || !Array.isArray(got)) { if (p === 0 || !r.json) bad = true; done = !bad; break; }
      let fresh = 0; got.forEach(x => { const id = key(x); if (id && !seen.has(id)) { seen.add(id); rows.push(x); fresh++; } });
      total = totalOf(r.json) ?? total; ended = stop(got);
      done = !fresh || !step.how || ended || (total != null && rows.length >= total);
    }
    if (!bad && rows.length >= own.filter(key).length && rows.length) return { rows, complete: ended || (total != null ? rows.length >= total : done && (!!step.how || own1 < 10)), total, longer: !!since };
  }
  return { rows: own, complete: false, longer: false };
}

// ── Blinkit ─────────────────────────────────────────────
const isRo = v => /^\d{10,18}$/.test(String(v ?? ''));
export async function blinkit(ctx) {
  const roOf = x => String(pick(x, [/^stonumber$/, /^ronumber$/, /^ponumber$/, /(sto|ro|po|order)(number|no|id)$/], isRo) ?? '');
  const find = c => lists(c.json).find(l => l.rows.some(roOf));
  const T = await ctx.wait('https://seller.blinkit.com/dashboard/inventory?inventory=scheduled_inventory', c => /\/inventories\/shipment-view(\?|$)/.test(c.url) && find(c));
  const L = find(T), since = start(LOOKBACK), sinceDay = day(since);
  const made = x => day(pick(x, [/^createdat$/, /creat/, /raised/]));
  ctx.say('Reading the RO list');
  // An RO can be received up to a month after it is made, so ROs up to 100 days old are read and the GRN date decides.
  const oldest = day(Date.now() - 100 * DAY);
  const W = await whole(ctx, T, L.path, roOf, 0, got => got.length > 0 && got.every(x => made(x) && made(x) < oldest), true);
  const state = x => String(pick(x, [/^stostate$/, /^(ro)?(state|status)$/, /state$|status$/]) ?? '').toUpperCase();
  // An RO can be received in part and then expire, so the received quantity decides and not the status.
  const recd = x => pick(x, [/^totalgrnquantity$/, /grn(qty|quantity)$/]);
  // ROs that were received well before the period need no closer look.
  const long = day(since - 7 * DAY);
  const want = W.rows.filter(x => !(made(x) && made(x) < oldest) && (recd(x) != null ? num(recd(x)) > 0 || state(x) === 'FULFILLED' : !/CANCEL|PENDING|UNSCHED/.test(state(x))) && !(day(x.delivery_date) && day(x.delivery_date) < long && !day(x.grn_date))
    // Blinkit receives nothing after an RO's expiry date (none of 137 GRNs), and no longer opens ROs that expired two months ago.
    && !(day(x.expiry_date) && day(x.expiry_date) < sinceDay));
  const grns = [], dns = [], lines = [], dnLines = [], full = [], failed = [], unread = [], known = ctx.known || new Map();
  // Blinkit sometimes refuses when it is asked too quickly: wait and ask again.
  const again = async href => { let r; for (const ms of [0, 1500, 4000, 8000]) { if (ms) await ctx.rest(ms); r = await ctx.ask(T.i, href); if (r.status === 200 && r.json?.data) return r; if (r.status === 401 || r.status === 404) return r; } return r; };
  const u = p => { const x = new URL(T.url); x.pathname = x.pathname.replace(/shipment-view$/, p); x.search = ''; return x; };
  let n = 0; const why = [];
  await pool(want, 6, async x => {
    const ro = roOf(x), items = []; let s = null, ok = false, bad = '';
    for (let off = 0; off < 2000;) {
      const q = u('shipment-items-details'); q.search = new URLSearchParams({ sto_number: ro, offset: off, limit: 100 });
      const r = await again(q.href), d = r.json?.data; if (r.status !== 200 || !d) { bad = r.status || r.error; break; }
      s = s || d.shipment_details || {}; const got = d.items_details?.data || []; items.push(...got.filter(Boolean)); off += got.length;
      if (!got.length || items.length >= (d.items_details?.total_count ?? 0)) { ok = true; break; }
    }
    ctx.say(`Reading ROs: ${++n} of ${want.length}`);
    if (!ok) { failed.push(ro); why.push([ro, bad, day(x.expiry_date)]); return; }
    const g = i => i.units_ordered != null && i.remaining_quantity != null ? num(i.units_ordered) - num(i.remaining_quantity) : num(i.grn_quantity);
    const ordered = items.reduce((a, i) => a + num(i.units_ordered), 0), received = items.reduce((a, i) => a + g(i), 0), date = day(s.grn_date) || day(x.grn_date) || day(s.delivery_date) || day(s.schedule_date || s.scheduled_date);
    if (!received && s.sto_state !== 'FULFILLED') return;
    if (date && date < sinceDay) return;
    grns.push({ platform: 'Blinkit', ref: ro, grnNo: [], location: String(s.facility_name || '').replace(/ - Feeder.*$/i, ''), invoice: s.invoice_number || '', ordered, received, date, status: s.sto_state || '' });
    full.push(ro);
    items.filter(i => g(i) < num(i.units_ordered)).forEach(i => lines.push({ platform: 'Blinkit', ref: ro, itemCode: String(i.item_id || ''), upc: String(i.upc || ''), name: i.name || '', ordered: num(i.units_ordered), received: g(i) }));
    if (s.discrepancy_note_available) {
      const q = u('shipment-document'); q.search = new URLSearchParams({ sto_number: ro, document_type: 'DN_PDF' });
      const r = await again(q.href), pdf = /^https:\/\//.test(r.json?.data?.url || '') ? r.json.data.url : '';
      const no = /(D\d+DN[A-Z0-9]+)\.pdf/i.exec(decodeURIComponent(pdf.split('?')[0]))?.[1] || '', old = known.get('Blinkit|' + no);
      const d = { platform: 'Blinkit', dnNo: no || `RO ${ro}`, kind: 'Discrepancy', po: ro, invoice: s.invoice_number || '', date, qty: null, amount: old ?? null, pdf };
      dns.push(d);
      if (old == null) {
        const note = pdf && await ctx.note(pdf).catch(() => null);
        if (note && note.no === no && (!note.ro || note.ro === ro)) { d.date = note.date || date; d.amount = note.total; d.qty = note.lines.reduce((a, l) => a + l.qty, 0); note.lines.forEach(l => dnLines.push({ platform: 'Blinkit', ref: ro, dnNo: no, date: d.date, total: note.total, upc: l.upc, qty: l.qty, amount: l.amount, reason: l.reason, remark: l.remark, pdf })); }
        else unread.push(d.dnNo);
      }
    }
  });
  const notes = [];
  if (!W.complete) notes.push(`Only ${W.rows.length}${W.total ? ' of ' + W.total : ''} ROs could be listed.`);
  if (failed.length) notes.push(`${failed.length} ROs did not open: ${failed.slice(0, 5).join(', ')}`);
  if (unread.length) notes.push(`${unread.length} debit note PDFs could not be read: ${unread.slice(0, 5).join(', ')}`);
  return { about: { listed: W.rows.length, opened: want.length, why: why.slice(0, 40) }, grns, dns, lines, dnLines, full, notes, partial: !W.complete || failed.length > 0 || unread.length > 0 };
}

// ── Zepto ───────────────────────────────────────────────
/** Which items of a PO are not in its GRN. list: [{ ref, items: Map(→ { ean, od }) }], known: { PO: { barcode: quantity } }.
 *  An item whose barcode is another one in the Shipment Manager is recognised by its quantity, when all POs together leave only one possibility.
 *  missing: PO → [[barcode, quantity]], only for POs where every item of the GRN was found; alias: portal's barcode → ours. */
export function fill(list, known) {
  const alias = new Map(), missing = new Map(), jobs = list.map(x => ({ ...x, po: Object.entries(known[x.ref] || {}).map(([e, q]) => [e, num(q)]) })).filter(x => x.po.length);
  const look = x => { const left = new Map(x.po), open = []; x.items.forEach(i => { const e = alias.get(i.ean) || i.ean; if (left.get(e) === i.od) left.delete(e); else open.push(i); }); return { left, open }; };
  for (let more = true; more;) {
    more = false; const can = new Map();
    jobs.forEach(x => { const { left, open } = look(x); open.forEach(i => { if (alias.has(i.ean) || !i.ean) return; const c = [...left].filter(([, q]) => q === i.od).map(([e]) => e), was = can.get(i.ean); can.set(i.ean, was ? was.filter(e => c.includes(e)) : c); }); });
    const one = [...can].filter(([, c]) => c.length === 1); one.forEach(([e, [k]]) => { if (one.filter(([, c]) => c[0] === k).length === 1 && ![...alias.values()].includes(k)) { alias.set(e, k); more = true; } });
  }
  jobs.forEach(x => { const { left, open } = look(x); if (!open.length) missing.set(x.ref, [...left]); });
  return { alias, missing };
}
const isPo = v => /^P\d{5,}$/.test(String(v ?? '')), isGrn = v => /^GrnCode\d+$/i.test(String(v ?? '')), isDn = v => /^\d{10}$/.test(String(v ?? ''));
const has = (x, ok) => Object.values(flat(x)).find(ok);
export async function zepto(ctx) {
  const since = start(LOOKBACK), notes = [], lines = [], dnLines = [], full = [], rate = new Map(), diff = new Map(); let partial = false;
  const listUrl = `https://brands.zepto.co.in/vendor/po/grn?grnStartDate=${encodeURIComponent(new Date(since).toISOString())}&grnEndDate=${encodeURIComponent(new Date().toISOString())}`;
  const findG = c => lists(c.json).find(l => l.rows.some(x => has(x, isGrn) && has(x, isPo)));
  ctx.say('Reading the GRN list');
  let G = [], T = await ctx.wait(listUrl, findG, true);
  if (T) {
    const W = await whole(ctx, T, findG(T).path, x => has(x, isGrn), since);
    if (!W.complete) { partial = true; notes.push(`The GRN list may be cut short (${W.rows.length} read).`); }
    G = W.rows.map(x => ({ raw: x, code: String(has(x, isGrn)), po: String(has(x, isPo) || ''), date: day(pick(x, [/createdon|createdat|createdtime|grndate/, /creat|date/])), status: String(pick(x, [/^status$/, /status/]) || ''), location: String(pick(x, [/(warehouse|facility|store|location|hub|mh)(name|code)?$/]) || '') }));
  } else {
    const t = await ctx.table(); t.forEach(r => { const code = r.find(isGrn), po = r.find(isPo); if (code && po) G.push({ raw: {}, code, po, date: day(r.find(v => day(v) && /[A-Za-z]{3}/.test(v)) || ''), status: r.find(v => /^(confirmed|pending|cancelled)$/i.test(v)) || '', location: '' }); });
    if (!G.length) throw new Error('The GRN list was not found on the Zepto page.');
    partial = true; notes.push(`Only the first page of GRNs was read (${G.length}).`);
  }
  // Items: open one GRN, learn its request, then ask the same for the others.
  const qtyOf = (x, w) => { const v = pick(x, w); return v == null ? null : num(v); };
  const PO = [/^po(qty|quantity|units)$/, /(ordered|poitem|po)(qty|quantity|units)$/, /^po.*(qty|quantity)$/, /order.*(qty|quantity)$/], RC = [/^grn(qty|quantity|units)$/, /(received|accepted|grn)(qty|quantity|units)$/, /grn.*(qty|quantity)$/, /receiv.*(qty|quantity)$/], SH = [/^asn(qty|quantity|units)$/, /asn.*(qty|quantity)$/];
  const items = c => lists(c.json).find(l => l.rows.some(x => qtyOf(x, PO) != null && qtyOf(x, RC) != null && !has(x, isGrn)));
  const grns = [], first = G[0]; let D = null, why = '', idOf = null;
  if (first) {
    D = await ctx.wait(`https://brands.zepto.co.in/vendor/po/grn/${first.code}`, c => items(c), true);
    if (D) {
      const src = D.url + '\n' + (D.body || ''), tok = src.includes(first.code) ? () => null : null;
      // The request names the GRN by its code, or by another id that also stands in the list row.
      const field = tok ? null : Object.entries(flat(first.raw)).find(([, v]) => (typeof v === 'string' || typeof v === 'number') && String(v).length > 4 && src.includes(String(v)))?.[0];
      if (!tok && !field) { why = 'the item request could not be repeated'; D = { ...D, only: true }; }
      const id = g => tok ? g.code : String(flat(g.raw)[field] ?? ''); if (!D.only) idOf = id;
      let n = 0;
      await pool(D.only ? [first] : G, 4, async g => {
        let rows = null;
        if (g === first && D.only) rows = items(D).rows;
        else { const big = turn(D.url, D.body, 0, 100, 0).make(0), a = id(first), b = id(g), r = b && await ctx.ask(D.i, big.url.split(a).join(b), (big.body || '').split(a).join(b)); if (r?.status === 200 && r.json) rows = items({ json: r.json })?.rows; if (!rows && g === first) rows = items(D).rows; }
        ctx.say(`Reading GRNs: ${++n} of ${G.length}`);
        if (rows) { g.items = rows; }
      });
    } else why = 'the item list was not found on the page';
  }
  const by = new Map(), off = [], its = new Map() /* PO → its items over all its GRNs */; let missing = 0;
  G.forEach(g => {
    const r = by.get(g.po) || { platform: 'Zepto', ref: g.po, grnNo: [], location: g.location, invoice: '', ordered: null, received: 0, date: '', status: g.status };
    r.grnNo.push(g.code); if (g.date > r.date) r.date = g.date;
    const lr = qtyOf(g.raw, RC), lo = qtyOf(g.raw, PO);
    if (g.items) {
      let o = 0; const before = r.received; g.items.forEach(i => { const od = qtyOf(i, PO) || 0, rc = qtyOf(i, RC) || 0; o += od; r.received += rc; const ean = String(pick(i, [/^(ean|upc|barcode)/, /ean|upc|barcode/]) || ''), sh = qtyOf(i, SH), val = num(pick(i, [/^totalvalue$/])); if (rc > 0 && val > 0 && ean) rate.set(ean, Math.round(val / rc * 100) / 100); if (sh != null && sh > rc && ean) (diff.get(g.po) || diff.set(g.po, []).get(g.po)).push({ ean, sh, rc }); const k = ean || String(pick(i, [/^skucode$/, /name/]) || ''), all = its.get(g.po) || its.set(g.po, new Map()).get(g.po), e = all.get(k) || all.set(k, { ean, name: String(pick(i, [/^(sku|product|item)?name$/, /name|description/]) || ''), od: 0, rc: 0, sh: null }).get(k); e.od = Math.max(e.od, od); e.rc += rc; if (sh != null) e.sh = (e.sh || 0) + sh; });
      if (lr != null && r.received - before !== lr) { off.push(g.code); r.received = before + lr; }
      r.ordered = Math.max(r.ordered || 0, o, lo || 0);
    } else if (lr != null) { r.received += lr; if (lo != null) r.ordered = Math.max(r.ordered || 0, lo); }
    else { missing++; r.unknown = true; }
    by.set(g.po, r);
  });
  if (missing) { partial = true; notes.push(`Quantities are missing for ${missing} GRNs${why ? ': ' + why : ''}.`); }
  if (off.length) { partial = true; notes.push(`The items of ${off.length} GRNs do not add up to the GRN total: ${off.slice(0, 5).join(', ')}`); }
  // Zepto's GRN leaves out items that never came. The Shipment Manager knows the PO's items; they are added when the others agree with it.
  const odd = [], sure = [...by.values()].filter(r => !r.unknown && !G.some(g => g.po === r.ref && (!g.items || off.includes(g.code)))), F = fill(sure.map(r => ({ ref: r.ref, items: its.get(r.ref) || new Map() })), ctx.poItems || {});
  sure.forEach(r => {
    const all = its.get(r.ref) || new Map(), more = F.missing.get(r.ref);
    if (more) { more.forEach(([ean, q]) => all.set('+' + ean, { ean, name: '', od: q, rc: 0, sh: 0 })); r.ordered = [...all.values()].reduce((a, e) => a + e.od, 0); }
    const sum = f => [...all.values()].reduce((a, e) => a + e[f], 0); if (sum('od') !== r.ordered || sum('rc') !== r.received) { odd.push(r.ref); return; }
    all.forEach(e => { if (e.rc < e.od) lines.push({ platform: 'Zepto', ref: r.ref, itemCode: '', upc: F.alias.get(e.ean) || e.ean, name: e.name, ordered: e.od, shipped: e.sh, received: e.rc }); }); full.push(r.ref);
  });
  const about = { posKnown: Object.keys(ctx.poItems || {}).length, otherBarcodes: Object.fromEntries(F.alias), odd: odd.slice(0, 6).map(ref => ({ ref, ordered: by.get(ref).ordered, received: by.get(ref).received, portal: [...(its.get(ref) || new Map()).values()].map(e => [e.ean, e.od, e.rc]), po: ctx.poItems?.[ref] })) };
  if (odd.length) notes.push(`The items of ${odd.length} ${odd.length === 1 ? 'PO does' : 'POs do'} not add up to the PO, so their short items are not saved: ${odd.slice(0, 5).join(', ')}`);
  by.forEach(r => { if (r.unknown) r.received = null; delete r.unknown; grns.push(r); });

  ctx.say('Reading debit notes');
  const amt = [/debitamount/, /^debit$/, /debit.*(amount|value)/, /^amount$/, /amount/];
  const findD = c => lists(c.json).find(l => l.rows.some(x => has(x, isDn) && has(x, v => /_QD$|debit/i.test(String(v)))));
  const dns = [], asnOf = new Map();
  const add = (no, ref, type, date, amount, qty = null, asns = []) => { if (!no || !/debit/i.test(type) && !/_QD$/i.test(ref)) return; dns.push({ platform: 'Zepto', dnNo: String(no), kind: /_QD$/i.test(ref) ? 'Quantity difference' : type, po: '', invoice: /\/\d{4}-\d\d\/\d+/.test(ref) ? 'S' + ref.replace(/^S?(?=I\/)/, '').replace(/_[A-Z]+$/, '') : '', date, qty, amount, pdf: '' }); asnOf.set(String(no), asns); };
  // The GRN names the same ASN as the debit note, and that gives the PO. Read before the page changes.
  const poOf = new Map();
  if (D && idOf && /\/items$/.test(new URL(D.url).pathname)) { ctx.say('Matching debit notes to POs'); await pool(G, 6, async g => { const u = new URL(D.url), a = idOf(first), b = idOf(g), had = u.pathname.replace(/\/items$/, ''); if (!b || !had.includes(a)) return; u.pathname = had.replace(a, b); u.search = ''; const r = await ctx.ask(D.i, u.href), d = r.json?.data; if (!d || (d.grnNo && d.grnNo !== g.code)) return; [d?.asnNo, d?.extAsnNo].filter(Boolean).forEach(a => poOf.set(String(a), g.po)); }); }
  const N = await ctx.wait('https://brands.zepto.co.in/vendor/payments/debit-credit-notes', findD, true);
  if (N) {
    const dnOf = x => pick(x, [/(note|dn|document|doc)(id|no|number)$/, /id$|number$|no$/], isDn) ?? has(x, isDn), W = await whole(ctx, N, findD(N).path, dnOf, since);
    if (!W.complete) { partial = true; notes.push(`The debit note list may be cut short (${W.rows.length} read).`); }
    if (!W.longer) notes.push('Debit notes cover only the period the Zepto page shows by itself (about 30 days).');
    W.rows.forEach(x => add(dnOf(x), String(has(x, v => /\/\d{4}-\d\d\/\d+/.test(String(v))) || ''), String(pick(x, [/^(note|document|doc)?type$/, /subtype$/, /type/]) || ''), day(pick(x, [/postedon|postingdate|posted/, /date|createdat/])), num(pick(x, amt)), pick(x, [/^qty$|^quantity$/]) ?? null, [pick(x, [/^asnno$/]), pick(x, [/^internalasnno$/])].filter(Boolean).map(String)));
    dns.forEach(d => { d.po = asnOf.get(d.dnNo).map(a => poOf.get(a)).find(Boolean) || ''; const g = by.get(d.po); if (g && d.invoice) g.invoice = d.invoice;
      // Item lines of the debit note: what was invoiced but not received. Kept only when they explain its quantity and amount.
      const m = (diff.get(d.po) || []).filter(i => rate.has(i.ean)), q = m.reduce((a, i) => a + i.sh - i.rc, 0), v = m.reduce((a, i) => a + (i.sh - i.rc) * rate.get(i.ean), 0);
      if (m.length && m.length === diff.get(d.po).length && (d.qty == null || Math.abs(d.qty) === q) && d.amount >= v * 1.045 && d.amount <= v * 1.184) m.forEach(i => dnLines.push({ platform: 'Zepto', ref: d.po, dnNo: d.dnNo, date: d.date, total: d.amount, upc: i.ean, qty: i.sh - i.rc, amount: Math.round((i.sh - i.rc) * rate.get(i.ean) * 100) / 100, reason: 'Quantity difference', remark: `Invoiced ${i.sh}, GRN ${i.rc}, rate ${rate.get(i.ean)}`, pdf: '' })); });
  } else {
    const t = await ctx.table(), h = (t.find(r => r.some(v => /debit amount/i.test(v))) || []).map(v => v.toLowerCase()), c = n => h.findIndex(v => v.includes(n));
    t.forEach(r => { if (r.some(isDn)) add(r.find(isDn), r.find(v => /\/\d{4}-\d\d\/\d+/.test(v)) || '', r[c('type')] || '', day(r[c('posted')] || ''), num(r[c('debit amount')])); });
    partial = true; notes.push(dns.length ? `Only the first page of debit notes was read (${dns.length}).` : 'The debit note list was not found on the Zepto page.');
  }
  return { about, grns, dns, lines, dnLines, full, notes, partial };
}

// ── Tracker sheet ───────────────────────────────────────
export function csv(t) { const rows = [[]]; let v = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; } else if (c === '"') q = true; else if (c === ',') { rows.at(-1).push(v); v = ''; } else if (c === '\n') { rows.at(-1).push(v.replace(/\r$/, '')); v = ''; rows.push([]); } else v += c; } rows.at(-1).push(v); return rows.filter(r => r.some(Boolean)); }
export const objs = t => { const [h = [], ...r] = csv(t); return r.map(x => Object.fromEntries(h.map((k, i) => [k.trim(), x[i] ?? '']))); };
/** Marks each row: new, changed (with what the tracker says) or same. */
export function compare(res, tr) {
  if (!tr) { res.grns.forEach(g => { g.mark = ''; }); res.dns.forEach(d => { d.mark = ''; }); return res; }
  const g0 = new Map(); tr.grn.forEach(r => { const k = r.Platform + '|' + r.RefNo, o = g0.get(k); if (o) { o.rec += num(r.ReceivedQty); o.ord = Math.max(o.ord, num(r.OrderedQty)); } else g0.set(k, { rec: num(r.ReceivedQty), ord: num(r.OrderedQty) }); });
  const d0 = new Map(); tr.dn.forEach(r => d0.set(r.Platform + '|' + r.DNNo, num(r.Amount))); tr.dnl.forEach(r => { const k = r.Platform + '|' + r.DNNo; if (!d0.has(k)) d0.set(k, num(r.DNTotal)); });
  res.grns.forEach(g => { const o = g0.get(g.platform + '|' + g.ref); g.mark = !o ? 'new' : g.received != null && o.rec !== g.received ? 'changed' : 'same'; if (g.mark === 'changed') g.was = `Tracker: ${o.rec} received`; });
  res.dns.forEach(d => { const o = d0.get(d.platform + '|' + d.dnNo); d.mark = o == null ? 'new' : d.amount != null && Math.abs(o - d.amount) > 0.5 && !(d.alt && Math.abs(o - d.alt) <= 0.5) ? 'changed' : 'same'; if (d.mark === 'changed') d.was = `Tracker: ₹${o.toLocaleString('en-IN')}`; });
  // The other way round: what the tracker has for the same period but the portal did not give.
  const p = res.portal, from = day(Date.now() - (LOOKBACK - 3) * DAY), g1 = new Set(res.grns.map(g => g.ref)), d1 = new Set(res.dns.map(d => d.dnNo));
  const lost = [...new Set(tr.grn.filter(r => r.Platform === p && day(r.GRNDate) >= from && !g1.has(r.RefNo)).map(r => r.RefNo))];
  const lostD = [...new Set([...tr.dn.filter(r => !/ledger/i.test(r.Classification)), ...tr.dnl].filter(r => r.Platform === p && day(r.DNDate) >= from && !d1.has(r.DNNo)).map(r => r.DNNo))];
  const say = (l, w) => `${l.length} ${w} in the tracker for this period ${l.length === 1 ? 'was' : 'were'} not found on the portal: ${l.slice(0, 6).join(', ')}${l.length > 6 ? ' and more' : ''}`;
  if (lost.length) { res.partial = true; res.notes.push(say(lost, lost.length === 1 ? 'PO' : 'POs')); }
  if (lostD.length) res.notes.push(say(lostD, lostD.length === 1 ? 'debit note' : 'debit notes'));
  const t0 = new Map(tr.grn.filter(r => r.Platform === p).map(r => [r.RefNo, day(r.GRNDate)])), gap = {};
  res.grns.forEach(g => { const d = t0.get(g.ref); if (d && d !== g.date) { const k = `${g.status}: ${g.date ? Math.round((Date.parse(g.date) - Date.parse(d)) / DAY) + ' days' : 'no date'}`; gap[k] = (gap[k] || 0) + 1; } });
  if (Object.keys(gap).length) res.notes.push(`${Object.values(gap).reduce((a, b) => a + b, 0)} GRN dates differ from the tracker.`);
  res.check = { datesDiffer: gap, trackerPOsMissingHere: lost.length, trackerDNsMissingHere: lostD.length };
  return res;
}
/** Debit notes that the tracker already has, with their amounts: "Blinkit|D49…" → 4500.05 */
export const knownNotes = tr => new Map(!tr ? [] : [...tr.dn.map(r => [r.Platform + '|' + r.DNNo, num(r.Amount)]), ...tr.dnl.map(r => [r.Platform + '|' + r.DNNo, num(r.DNTotal)])]);
/** What goes to the tracker, in the tracker's own columns. The script in the sheet decides what is new. */
export function payload(results, at) {
  const o = { grn: [], full: [], grnLines: [], dn: [], dnLines: [] };
  results.forEach(r => {
    r.grns.filter(g => g.received != null).forEach(g => o.grn.push({ Platform: g.platform, RefNo: g.ref, Invoice: g.invoice || '', Location: g.location || '', OrderedQty: g.ordered, ReceivedQty: g.received, GRNDate: g.date, PortalStatus: g.status, ScrapedAt: at }));
    const refs = new Set(r.full); r.full.forEach(x => o.full.push(r.portal + '|' + x));
    r.lines.filter(l => refs.has(l.ref)).forEach(l => o.grnLines.push({ Platform: l.platform, RefNo: l.ref, UPC: l.upc, ItemCode: l.itemCode, OrderedQty: l.ordered, GRNQty: l.received, ScrapedAt: at, ShippedQty: l.shipped ?? '' }));
    // Blinkit's debit notes live only in the item-line tab, as before.
    r.dns.filter(d => d.platform !== 'Blinkit' && d.amount).forEach(d => o.dn.push({ Platform: d.platform, DNNo: d.dnNo, Classification: d.kind, RefPO: d.po, Invoice: d.invoice, Amount: d.amount, DNDate: d.date, ScrapedAt: at }));
    r.dnLines.forEach(l => o.dnLines.push({ Platform: l.platform, RefNo: l.ref, DNNo: l.dnNo, DNDate: l.date, DNTotal: l.total, UPC: l.upc, Qty: l.qty, Amount: l.amount, Reason: l.reason, Remark: l.remark, ScrapedAt: at, PdfUrl: l.pdf ? encodeURIComponent(l.pdf) : '' }));
  });
  return o;
}
/** The shape of an answer, for the check report: field names and kinds of values, never the values. */
export function shape(o, d = 0) {
  if (Array.isArray(o)) return o.length ? [`${o.length} rows`, shape(o[0], d + 1)] : [];
  if (o && typeof o === 'object') return d > 5 ? '…' : Object.fromEntries(Object.entries(o).slice(0, 60).map(([k, v]) => [/^[\w. -]{1,50}$/.test(k) && !/\d{6}/.test(k) ? k : '(key)', shape(v, d + 1)]));
  return typeof o === 'string' ? 'text ' + o.slice(0, 24).replace(/\d/g, '9').replace(/[a-z]/g, 'a').replace(/[A-Z]/g, 'A') : typeof o;
}
export const address = c => { const u = new URL(c.url); return `${c.method} ${u.host}${u.pathname.replace(/\d{5,}/g, '#').replace(/[A-Za-z0-9_-]{25,}/g, '(id)')} [${[...u.searchParams.keys()].join(', ')}]`; };

// ── The daily reading (daily.js): every RO / PO with its items ──
// known: the POs whose items the Control Room already has. A PO that is still open is always read again.
const DONE = /^(?!.*(INCOMPLET|UNFULFIL|PARTIAL)).*(COMPLET|FULFIL|CLOSED|CANCEL|EXPIR|REJECT)/i;
/** Reads the items of the POs that need it, a few at a time. A PO whose items fail is still given, without them. */
async function withItems(ctx, list, known, read) {
  const want = list.filter(p => p.open || !known.has(p.po)), failed = []; let n = 0;
  await pool(want, 4, async p => { try { const l = await read(p); if (!l.length) throw 0; p.lines = l; if (p.ordered == null) p.ordered = l.reduce((a, i) => a + i.qty, 0); } catch { failed.push(p); } ctx.say(`Reading POs: ${++n} of ${want.length}`); });
  return failed;
}
/** Only an open PO without its items makes the reading incomplete: a portal may refuse an old one for ever. */
const outcome = (list, failed, notes) => { const partial = notes.length > 0 || failed.some(p => p.open); if (failed.length) notes.push(`The items of ${failed.length} ${failed.length === 1 ? 'PO' : 'POs'} could not be read: ${failed.slice(0, 5).map(p => p.po).join(', ')}`); return { rows: list, notes, partial }; };
const RELEASED = [/releasedate$/, /releasedat$/, /^podate$/ /* Swiggy */], EXPIRES = [/expir(y|ation)?(date|at|time)?$/, /expir/];

export async function swiggyPos(ctx, known = new Set()) {
  const T = await ctx.wait('https://partner.instamart.in/im-vendor/po-dashboard', c => c.json?.data?.purchase_orders && c.body.includes('brand_company_id'));
  const base = T.url.slice(0, T.url.indexOf('/v1/') + 4), all = swiggyAll(ctx, T), brand = JSON.parse(T.body).filters.brand_company_id;
  ctx.say('Reading the PO list');
  const pos = await all(T.url, { filters: { 'order_dates.release_date': start(LOOKBACK), brand_company_id: brand, 'selling_party.id': '' }, sort: [{ sort_by: 'pending_qty', sort_order: 'DESC' }], query: { id: '', 'ship_to_party.name': '' } }, x => x.purchase_order_id);
  const list = pos.filter(x => x.purchase_order_id).map(x => {
    const status = String(x.status || '').replace('STATUS_', ''), ordered = x.total_quantity == null ? null : num(x.total_quantity), left = pick(x, [/^pending(qty|quantity)$/]);
    return { po: String(x.purchase_order_id), status, open: !DONE.test(status), location: String(pick(x, [/^shiptopartyname$/, /^facilityname$/]) || ''), ordered, received: ordered != null && left != null ? ordered - num(left) : null, released: day(pick(x, RELEASED, v => day(v))), expires: day(pick(x, EXPIRES, v => day(v))), lines: null };
  });
  const money = m => m ? num(m.units) + num(m.nanos) / 1e9 : 0;
  // Swiggy calls it "unit cost", but it is the amount of the whole line in rupees: the lines add up to the value of the PO (seen on 30 Dec 2026).
  const failed = await withItems(ctx, list, known, async p => (await all(base + 'listPurchaseOrderLines', { filters: { purchase_order_id: p.po } }, l => l.external_item_code)).map(l => ({ code: String(l.external_item_code), upc: '', name: l.description || '', qty: num(l.qty), price: num(l.qty) > 0 && Math.round(money(l.unit_cost_price_excluding_tax) / num(l.qty) * 100) / 100 || null })));
  return outcome(list, failed, []);
}

export async function blinkitPos(ctx, known = new Set()) {
  const roOf = x => String(pick(x, [/^stonumber$/, /^ronumber$/, /^ponumber$/, /(sto|ro|po|order)(number|no|id)$/], isRo) ?? ''), find = c => lists(c.json).find(l => l.rows.some(roOf));
  const T = await ctx.wait('https://seller.blinkit.com/dashboard/inventory?inventory=scheduled_inventory', c => /\/inventories\/shipment-view(\?|$)/.test(c.url) && find(c));
  const made = x => day(pick(x, [/^createdat$/, /creat/, /raised/])), oldest = day(start(LOOKBACK)), notes = [];
  ctx.say('Reading the RO list');
  const W = await whole(ctx, T, find(T).path, roOf, 0, got => got.length > 0 && got.every(x => made(x) && made(x) < oldest), true);
  if (!W.complete) notes.push(`Only ${W.rows.length}${W.total ? ' of ' + W.total : ''} ROs could be listed.`);
  const list = W.rows.filter(x => !(made(x) && made(x) < oldest)).map(x => {
    const status = String(pick(x, [/^stostate$/, /^(ro)?(state|status)$/, /state$|status$/]) ?? '').toUpperCase(), got = pick(x, [/^totalgrnquantity$/, /grn(qty|quantity)$/]), expires = day(x.expiry_date);
    return { po: roOf(x), status, open: !DONE.test(status) && !(expires && expires < day(Date.now())), location: String(pick(x, [/^facilityname$/, /(facility|warehouse|outlet)name$/]) || '').replace(/ - Feeder.*$/i, ''), ordered: null, received: got == null ? null : num(got), released: made(x), expires, lines: null };
  });
  const again = async href => { let r; for (const ms of [0, 1500, 4000, 8000]) { if (ms) await ctx.rest(ms); r = await ctx.ask(T.i, href); if (r.status === 200 && r.json?.data || r.status === 401 || r.status === 404) return r; } return r; };
  const failed = await withItems(ctx, list, known, async p => {
    const items = []; for (let off = 0; off < 2000;) {
      const u = new URL(T.url); u.pathname = u.pathname.replace(/shipment-view$/, 'shipment-items-details'); u.search = new URLSearchParams({ sto_number: p.po, offset: off, limit: 100 });
      const r = await again(u.href), d = r.json?.data; if (r.status !== 200 || !d) throw 0;
      const s = d.shipment_details || {}; p.location ||= String(s.facility_name || '').replace(/ - Feeder.*$/i, ''); const got = (d.items_details?.data || []).filter(Boolean); items.push(...got); off += got.length;
      if (items.length >= (d.items_details?.total_count ?? 0)) return items.map(i => ({ code: String(i.item_id || ''), upc: String(i.upc || ''), name: i.name || '', qty: num(i.units_ordered), price: null }));
      if (!got.length) throw 0; // the list was cut short
    }
    throw 0;
  });
  return outcome(list, failed, notes);
}
