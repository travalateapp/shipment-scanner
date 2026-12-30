// Sales and stock of Blinkit, Zepto and Swiggy, and Zepto's POs, for the daily reading (daily.js). All pages were looked at on 30 Dec 2026. They only read.
//   sales → { rows, days, notes, ids }: rows { code, upc, name, units7, units30, amount30 } for the last 7 and 30 full days; days [[day, pieces, rupees]] of the whole portal
//   stock → { rows, notes, payouts }: payouts = what Blinkit really paid out; rows { code, upc, name, stock, coming, price, fee, charge }; coming = on its way or ordered, price with GST, fee in %, charge = ₹ a piece (only Blinkit says these)
// code is the number that our SKU Master has for the portal. ids: [the portal's other number, code, upc], kept by the Control Room for the next days.
import { day, pool, swiggyAll } from './logic.js';
import { period } from './ads.js';
import { SignIn } from './link.js';
const num = v => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0, MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "30th Nov" → 2026-11-30: the last such day that is not in the future. */
export function dated(label, today = day(Date.now())) {
  const m = /(\d{1,2})\D*?\s([A-Za-z]{3})/.exec(String(label)), k = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1; if (k < 0) return '';
  const y = Number(today.slice(0, 4)), s = n => `${n}-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`; return s(y) <= today ? s(y) : s(y - 1);
}
/** Asks again when the portal is busy. good(json) → what is wanted, or nothing. */
async function again(ctx, i, url, body, good) { for (const ms of [0, 1500, 5000, 9000]) { if (ms) await ctx.rest(ms); const r = await ctx.ask(i, url, body && JSON.stringify(body)), d = r.status === 200 && r.json ? good(r.json) : null; if (d) return d; } return null; }
/** The 7 and the 30 days of the same things, put together. */
function both(week, month) {
  const by = new Map(), row = x => { const k = x.code; if (!by.has(k)) by.set(k, { code: k, upc: x.upc || '', name: x.name || '', units7: 0, units30: 0, amount30: 0 }); return by.get(k); };
  month.forEach(x => { const r = row(x); r.units30 += x.units; r.amount30 += x.amount; }); week.forEach(x => { row(x).units7 += x.units; }); return [...by.values()].filter(r => r.code);
}

/* ── Blinkit ── */
export async function blinkitSales(ctx) {
  const T = await ctx.wait('https://seller.blinkit.com/dashboard/performance?performance=sales_performance', c => c.method === 'POST' && /\/sales\/products\/performance$/.test(new URL(c.url).pathname)), base = T.url.replace(/products\/performance$/, ''), body = JSON.parse(T.body);
  const span = days => ({ ...body, filters: { ...body.filters, time_range_filter: `Last ${days} days` } });
  const list = async days => {
    const out = []; for (let page = 0; page < 60; page++) {
      if (page) await ctx.rest(400); const d = await again(ctx, T.i, T.url, { ...span(days), page }, j => Array.isArray(j.data?.product_sales_performance) && j.data); if (!d) throw new Error('Blinkit did not give its product sales.');
      out.push(...d.product_sales_performance); if (!d.product_sales_performance.length || out.length >= num(d.total_count)) return out;
    } throw new Error('Blinkit has more than 60 pages of products.');
  };
  const f = x => ({ code: String(x.item_id || ''), upc: String(x.upc || ''), name: x.product_name, units: num(x.units_sales), amount: num(x.sales_amount) }), month = await list(30), week = await list(7);
  const H = (await again(ctx, T.i, base + 'performance/metrics', { filters: span(30).filters }, j => j.data?.sales_performance_histogram_metrics)) || [], of = re => new Map((H.find(x => re.test(x.title))?.bucket_data || []).map(b => [dated(b.bucket_title), num(b.bucket_value)])), rs = of(/INR/i), pcs = of(/unit/i);
  return { rows: both(week.map(f), month.map(f)), days: [...rs].filter(([d]) => d).map(([d, v]) => [d, pcs.get(d) || 0, v]), notes: rs.size ? [] : ['The sales of each day were not found.'], ids: [] };
}
export async function blinkitStock(ctx) {
  const T = await ctx.wait('https://seller.blinkit.com/dashboard/inventory?inventory=stock_in_hand', c => /\/inventories\/v1\/view$/.test(new URL(c.url).pathname) && Array.isArray(c.json.data?.data)), rows = [], ids = [], seen = new Set(); let total = 0;
  for (let page = 0; page < 60; page++) {
    const u = new URL(T.url); u.searchParams.set('page', page); u.searchParams.set('page_size', 100); if (page) await ctx.rest(500);
    const d = await again(ctx, T.i, u.href, null, j => Array.isArray(j.data?.data) && j.data); if (!d) throw new Error('Blinkit did not give its stock.'); total = num(d.total_count);
    d.data.forEach(x => { const i = x.item_details || {}, s = x.stock_on_hand || {}, c = x.platform_charges?.charge_per_unit_sold || {}, code = String(i.item_id || ''); if (!code || seen.has(code)) return; seen.add(code); if (i.product_id) ids.push([String(i.product_id), code, String(i.upc || '')]); rows.push({ code, upc: String(i.upc || ''), name: i.product_name || '', stock: num(s.sellable?.total), coming: num(s.incoming?.total), price: num(x.pricing?.selling_price) || null, fee: c.commission_percentage ? num(c.commission_percentage) : null, charge: c.fulfilment ? num(c.fulfilment) : null }); });
    if (!d.data.length || seen.size >= total) break;
  }
  const notes = rows.length < total ? [`Only ${rows.length} of ${total} products could be read.`] : [], p = await blinkitPayouts(ctx); if (p.note) notes.push(p.note);
  return { rows, notes, ids, payouts: p.rows };
}
/** What Blinkit really paid out (Billing → Payout Details): the newest four closed periods. All charges are with 18% GST. The money for ads is not in there: it is paid beforehand. */
export async function blinkitPayouts(ctx) {
  let T; try { T = await ctx.wait('https://seller.blinkit.com/dashboard/billing?billing=payout_details', c => /\/billing\/payouts\/v2\/past-cycles$/.test(new URL(c.url).pathname) && Array.isArray(c.json.data)); } catch (e) { if (e instanceof SignIn) throw e; return { rows: [], note: 'The payouts could not be read.' }; }
  const day0 = s => new Date(num(s) * 1000).toISOString().slice(0, 10), rows = [];
  for (const x of T.json.data) {
    const l = x.charges_breakup || [], of = re => { const y = l.find(z => re.test(z.key)); return y ? num(y.value) : null; }, sales = of(/^A\. *sales/i), orders = of(/order level charges/i), stock = of(/inventory charges/i), added = of(/other additions/i) || 0, other = of(/other deductions/i) || 0, before = of(/unsettled/i) || 0, paid = num(x.payout_amount_float ?? x.payout_amount);
    // Only when it adds up as it did when this was written. Otherwise Blinkit has a new kind of line, and the fees would be wrong.
    if (!(sales > 0) || orders === null || stock === null || !x.cycle_start_timestamp || Math.abs(sales + orders + stock + added + other + before - paid) > Math.max(5, sales / 1000)) continue;
    rows.push({ from: day0(x.cycle_start_timestamp), to: day0(x.cycle_end_timestamp), sales, orders: 0 - orders, stock: 0 - stock, other: 0 - other, added, paid });
  }
  return { rows: rows.sort((a, b) => (a.to < b.to ? 1 : -1)).slice(0, 4), note: rows.length || !T.json.data.length ? '' : 'The payouts look different than before, so they were not used.' };
}

/* ── Zepto ── */
/** Sales and stock are in the same table, so it is read once for both. */
async function zeptoTable(ctx) {
  if (ctx.zepto) return ctx.zepto;
  const T = await ctx.wait('https://brands.zepto.co.in/vendor/dashboard/sales-analytics', c => c.method === 'GET' && /\/sales-analytics\/product-performance$/.test(new URL(c.url).pathname)), month = period(30), week = period(7);
  const url = (path, w, more = {}) => { const u = new URL(T.url); u.pathname = u.pathname.replace(/product-performance$/, path); ['viewType', 'limit', 'offset'].forEach(k => u.searchParams.delete(k)); /* Zepto refuses the days when a page is asked for */ Object.entries({ startDate: w.from, endDate: w.to, ...more }).forEach(([k, v]) => u.searchParams.set(k, v)); return u.href; };
  const list = async w => { const out = []; for (let p = 0; p < 40; p++) { const d = await again(ctx, T.i, url('product-performance', w, { limit: 50, offset: p * 50 }), null, j => Array.isArray(j.data?.data) && j.data); if (!d) throw new Error('Zepto did not give its product sales.'); out.push(...d.data); if (!d.hasNext || !d.data.length) return out; } throw new Error('Zepto has more than 2,000 products.'); };
  const m = await list(month), w = await list(week), D = await again(ctx, T.i, url('sales-overview', month, { viewType: 'BRAND', aggregationLevel: 'DAY' }), null, j => j.data?.metrics);
  ctx.zepto = { month: m, week: w, days: D }; return ctx.zepto;
}
export async function zeptoSales(ctx) {
  const { month, week, days: D } = await zeptoTable(ctx), f = x => ({ code: String(x.productVariantId || ''), name: x.productName || x.skuName, units: num(x.qtySold), amount: num(x.gmv) });
  const of = k => new Map((D?.[k]?.data || []).map(x => [dated(x.key), Object.entries(x).reduce((n, [a, v]) => n + (a !== 'key' && typeof v === 'number' ? v : 0), 0)])), rs = of('gmv'), pcs = of('units');
  return { rows: both(week.map(f), month.map(f)), days: [...rs].filter(([d]) => d).map(([d, v]) => [d, pcs.get(d) || 0, v]), notes: rs.size ? [] : ['The sales of each day were not found.'], ids: [] };
}
export async function zeptoStock(ctx) {
  const { month } = await zeptoTable(ctx); return { rows: month.filter(x => x.stockOnHand !== null && x.stockOnHand !== undefined).map(x => ({ code: String(x.productVariantId || ''), upc: '', name: x.productName || x.skuName || '', stock: num(x.stockOnHand), coming: null, price: null, fee: null, charge: null })), notes: [], ids: [] };
}
const CLOSED = /COMPLET|CLOSED|CANCEL|EXPIR|REJECT|GRN_DONE/i;
/** Zepto's PO list, with the items of every PO that is open or not known yet. */
export async function zeptoPos(ctx, known = new Set()) {
  const T = await ctx.wait('https://brands.zepto.co.in/vendor/po/lifecycle', c => c.method === 'POST' && /\/api\/v1\/po\/filter$/.test(new URL(c.url).pathname) && Array.isArray(c.json.data?.poList)), body = JSON.parse(T.body), all = [], ids = new Map(), failed = [], start = new Date(Date.now() - 100 * 864e5).toISOString(), utc = v => (v ? day(/Z|[+-]\d\d:?\d\d$/.test(v) ? v : v + 'Z') : '');
  for (let p = 0; p < 30; p++) { const d = await again(ctx, T.i, T.url, { ...body, statusList: [], poStartDate: start, offset: p * 100, limit: 100 }, j => Array.isArray(j.data?.poList) && j.data); if (!d) throw new Error('Zepto did not give its POs.'); all.push(...d.poList); if (!d.hasNext || !d.poList.length) break; }
  const rows = all.filter(x => x.id).map(x => { const expires = utc(x.expiryDate); return { po: String(x.id), status: String(x.status || ''), open: !CLOSED.test(x.status || '') && !(expires && expires < day(Date.now())), location: x.location || '', ordered: x.totalQty == null ? null : num(x.totalQty), received: x.totalGrnQty == null ? null : num(x.totalGrnQty), released: utc(x.poDate), expires, lines: null }; });
  await pool(rows.filter(p => p.open || !known.has(p.po)), 3, async p => {
    const l = []; for (let k = 0; k < 20; k++) { const u = new URL(T.url); u.pathname = u.pathname.replace(/filter$/, p.po + '/items'); u.search = ''; u.searchParams.set('offset', k * 100); u.searchParams.set('limit', 100); const d = await again(ctx, T.i, u.href, null, j => Array.isArray(j.data?.poItems) && j.data); if (!d) { failed.push(p); return; } l.push(...d.poItems); if (!d.hasNext || !d.poItems.length) break; }
    if (!l.length) { failed.push(p); return; } l.forEach(i => { if (i.pvId) ids.set(String(i.pvId), [String(i.pvId), String(i.skuCode || ''), String(i.eanNo || '')]); });
    p.lines = l.map(i => ({ code: String(i.skuCode || i.eanNo || ''), upc: String(i.eanNo || ''), name: i.skuName || '', qty: num(i.poQty), price: num(i.unitPrice) || null }));
  });
  return { rows, ids: [...ids.values()], partial: failed.some(p => p.open), notes: failed.length ? [`The items of ${failed.length} ${failed.length === 1 ? 'PO' : 'POs'} could not be read: ${failed.slice(0, 5).map(p => p.po).join(', ')}`] : [] };
}

/* ── Swiggy ── */
/** Runs inside the page. Swiggy refuses a sales question that is asked again, so the page has to ask it itself: its own buttons are pressed. */
const press = async what => {
  const z = ms => new Promise(r => setTimeout(r, ms)), q = s => document.querySelector(`[data-testid="${s}"]`), until = async f => { for (let i = 0; i < 60; i++) { const x = f(); if (x) return x; await z(250); } return null; };
  if (what === 'items') { const b = await until(() => q('toggle-option-items')); if (b) b.click(); return !!b; }
  if (what === 'month') { const p = await until(() => q('sales-insight-date-picker')); if (!p) return false; const o = () => q('date-range-option-Last 30 days'); if (!o()) { [...p.querySelectorAll('*')].filter(e => !e.children.length && /^Last \d+ days$/.test(e.textContent.trim()))[0]?.click(); if (!(await until(o))) { p.click(); if (!(await until(o))) return false; } } o().click(); await z(400); const s = q('date-picker-show-result'); if (!s) return false; s.click(); return true; }
  // The next page of the products, or the one before: other tables on this page have the same button.
  const id = what === 'back' ? 'previous-button' : 'next-button'; let box = q('toggle-option-items'), b = null; while (box && !b) { box = box.parentElement; b = box?.querySelector(`[data-testid="${id}"]`); } if (!b || b.disabled) return false; b.click(); return true;
};
/** Swiggy's sales page only asks for a table once it is seen on the screen. In a background tab nothing is seen, so capture.js says yes for it (see there). */
export async function swiggySales(ctx) {
  const ids = new Map(), notes = [], cat = await ctx.wait('https://partner.instamart.in/im-catalog', c => /\/list_spins$/.test(new URL(c.url).pathname) && Array.isArray(c.json.spins)), take = c => c.json.spins.forEach(s => { if (s.id && s.itemCode) ids.set(String(s.id), String(s.itemCode)); }); take(cat);
  for (let p = 0, last = cat; p < 20 && ids.size < num(cat.json.totalSpinsCount); p++) { const n = last.i; if (!(await ctx.view(() => { const b = document.querySelector('[data-testid="next-button"]'); if (!b || b.disabled) return false; b.click(); return true; }))) break; last = await ctx.next(c => c.i > n && /\/list_spins$/.test(new URL(c.url).pathname) && Array.isArray(c.json.spins)); take(last); }
  const sales = c => c.method === 'POST' && /\/sales\/metric$/.test(new URL(c.url).pathname) && Array.isArray(c.json.rows), Q = c => { try { return JSON.parse(c.body).salesMetricsQuery; } catch { return null; } };
  const span = c => { const r = Q(c)?.filter?.filters?.find(x => /_DATE$/.test(x.field))?.dateRange, d = x => Date.UTC(x.year, x.month - 1, x.day); return r ? Math.round((d(r.endDate) - d(r.startDate)) / 864e5) + 1 : 0; }, by = (c, dim) => { const d = Q(c)?.dimensions || []; return d.length === 1 && d[0].endsWith(dim); };
  const val = (x, k) => num(x.metricValues?.find(m => String(m.name).endsWith('_' + k))?.currentValue), off = c => num(Q(c)?.paginationContext?.offset);
  await ctx.wait('https://partner.instamart.in/instamart/sales-insights', c => sales(c) && by(c, '_DAY'));
  const products = async (days, first) => { const out = [...first.json.rows], total = num(first.json.totalRecords); while (out.length < total) { const o = out.length; if (!(await ctx.view(press, ['next']))) break; const c = await ctx.next(c => sales(c) && by(c, '_PRODUCT_ID') && span(c) === days && off(c) === o); if (!c.json.rows.length) break; out.push(...c.json.rows); } if (out.length < total) notes.push(`Only ${out.length} of ${total} products of the last ${days} days could be read.`); return out; };
  if (!(await ctx.view(press, ['items']))) throw new Error('The product list was not found on the sales page.');
  const week = await products(7, await ctx.next(c => sales(c) && by(c, '_PRODUCT_ID') && span(c) === 7 && off(c) === 0));
  // The table stays on its page when the days change, so first back to page 1.
  for (let p = Math.ceil(week.length / 10); p > 0 && await ctx.view(press, ['back']); p--) await ctx.rest(1200);
  if (!(await ctx.view(press, ['month']))) throw new Error('The date filter was not found on the sales page.');
  const D = await ctx.next(c => sales(c) && by(c, '_DAY') && span(c) === 30), month = await products(30, await ctx.next(c => sales(c) && by(c, '_PRODUCT_ID') && span(c) === 30 && off(c) === 0));
  const f = x => { const v = x.dimensions?.[0] || {}; return { code: ids.get(String(v.value)) || String(v.value || ''), name: v.metadata?.product_name, units: val(x, 'UNITS_SOLD'), amount: val(x, 'SALES') }; };
  return { rows: both(week.map(f), month.map(f)), days: D.json.rows.map(x => [String(x.dimensions?.[0]?.value || ''), val(x, 'UNITS_SOLD'), val(x, 'SALES')]).filter(x => /^\d{4}-\d\d-\d\d$/.test(x[0])), notes, ids: [...ids].map(([id, code]) => [id, code, '']) }; // the ads name the first number
}
export async function swiggyStock(ctx) {
  const T = await ctx.wait('https://partner.instamart.in/im-vendor/stock-on-hand', c => c.method === 'POST' && /\/search\/itemInventories$/.test(new URL(c.url).pathname) && Array.isArray(c.json.data?.inventories)), by = new Map(), { pagination, ...body } = JSON.parse(T.body);
  (await swiggyAll(ctx, T)(T.url, body, x => x.warehouse_id + '|' + x.item?.external_item_code)).forEach(x => { const code = String(x.item?.external_item_code || ''); if (!code) return; const r = by.get(code) || { code, upc: '', name: x.item.item_name || '', stock: 0, coming: 0, price: null, fee: null, charge: null }; r.stock += num(x.available_quantity); r.coming += num(x.open_po_item_quantity); by.set(code, r); });
  return { rows: [...by.values()], notes: [], ids: [] };
}
