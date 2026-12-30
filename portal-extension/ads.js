// Ads pages of Blinkit, Zepto and Swiggy. Nobody has written down how their lists look, so the extension is shown each page once ("Show it the ads page" in the
// Control Room): it recognises the list of campaigns or keywords by the names of its fields, Pramil checks the totals, and what was learned (a "lesson") is kept
// in the Control Room. After that daily.js reads the same list every day. No browser parts in here, so it can be tested on its own.
import { at, day, flat, lists, pool, whole } from './logic.js';

/** Where the ads pages may be. The address of the page itself is part of the lesson. */
export const HOSTS = { Blinkit: ['*.blinkit.com'], Zepto: ['*.zepto.co.in', '*.zeptonow.com'], Swiggy: ['*.instamart.in', '*.swiggy.com'] };
export const START = { Blinkit: 'https://brands.blinkit.com/', Zepto: 'https://brands.zepto.co.in/', Swiggy: 'https://partner.instamart.in/' };
export const patterns = p => (p ? HOSTS[p] : Object.values(HOSTS).flat()).map(h => 'https://' + h + '/*');
export const SPAN = 14, DAY = 864e5; // the last 14 full days are read
const today = () => day(Date.now()), before = (d, n) => new Date(Date.parse(d) - n * DAY).toISOString().slice(0, 10);
/** The days that a page shows when its request does not say so: 7 = the last 7 days up to yesterday. */
export const period = n => ({ from: before(today(), n), to: before(today(), 1) });

/** 1234.5, "₹1,234.50", "1.2 K", "3.4 L", "₹2Cr", { units, nanos }, { value } → a number, or null when it is none. */
export function amount(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null; if (v && typeof v === 'object') return v.units !== undefined ? Number(v.units) + (Number(v.nanos) || 0) / 1e9 : null;
  const m = /^(?:₹|rs\.?|inr)?\s*(-?[\d,]*\.?\d+)\s*(k|l|lakhs?|lacs?|m|cr|crores?)?$/i.exec(String(v ?? '').trim()); if (!m) return null;
  return Number(m[1].replace(/,/g, '')) * (!m[2] ? 1 : /^k/i.test(m[2]) ? 1e3 : /^l/i.test(m[2]) ? 1e5 : /^m/i.test(m[2]) ? 1e6 : 1e7);
}
const BOX = /^(metrics?|stats?|statistics|performance|data|insights?|summary|value|amount|details?|info|attributes)$/i, plain = s => String(s).replace(/\([^)]*\)|₹/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
/** "metrics.ad_spend.value" → adspend */
const nameOf = k => plain(k.split('.').filter(x => !BOX.test(x)).join('') || k.split('.').pop());
const FIELD = {
  campaign: [/^campaign(name|title)$/, /^campaign$/, /^(ad)?name$/, /^title$/], group: [/^ad(group|set)(name)?$/], target: [/^(keyword|target)(name|text|value|ing)?$/, /^targetingvalue$/], match: [/^(keyword)?matchtype$/, /^keywordtype$/, /^targetingtype$/], term: [/^(customer|user)?search(term|query|keyword)$/, /^query$/], sku: [/^(seller|merchant)?sku(code|id)?$/],
  views: [/^(total|ad)?(impressions?|views?)(count)?$/], clicks: [/^(total|ad)?clicks?(count)?$/], spend: [/^(total|ad)*spends?$/, /^(estimated|total)?budget(consumed|burnt|burned|spent|used|utili[sz]ed)$/, /^(amount|money)spent$/, /^(consumed|spent|utili[sz]ed)(budget|amount)?$/, /^(total|ad)?cost$/],
  sales: [/^(total|ad|attributed)*(sales?|revenue|gmv|salesvalue)$/, /^direct(sales?|revenue|gmv)$/], sales2: [/^indirect(sales?|revenue|gmv)$/], orders: [/^(total|ad|attributed)*(orders?|conversions?|purchases?)(count)?$/, /^(total)?(units|quantit(y|ies)|qty|items?)sold$/, /^direct(orders?|unitssold|quantit(y|ies)sold)$/], orders2: [/^indirect(orders?|unitssold|quantit(y|ies)sold)$/], roas: [/^(total|ad)*(roas|roi)$/, /^returnonadspends?$/],
};
const TEXT = ['campaign', 'group', 'target', 'match', 'term', 'sku'], NUM = ['views', 'clicks', 'spend', 'sales', 'sales2', 'orders', 'orders2', 'roas'];
/** One row opened up; [{ name: 'spend', value: 3 }, …] counts as fields too. */
function open(row) { const f = {}; Object.entries(flat(row)).forEach(([k, v]) => { if (Array.isArray(v) && v.length < 60 && v.every(x => x && typeof x === 'object' && (x.name || x.key || x.metric) && 'value' in x)) v.forEach(x => { f[k + '.' + (x.name || x.key || x.metric)] = x.value; }); else f[k] = v; }); return f; }
/** Which field is what, or null when this is no list of ads. */
export function fields(rows) {
  const some = rows.slice(0, 30).map(open), keys = [...new Set(some.flatMap(r => Object.keys(r)))], map = {};
  for (const [f, res] of Object.entries(FIELD)) for (const re of res) { const k = keys.find(k => !Object.values(map).includes(k) && re.test(nameOf(k)) && some.some(r => (NUM.includes(f) ? amount(r[k]) !== null : typeof r[k] === 'string' && r[k].trim()))); if (k) { map[f] = k; break; } }
  if (map.sales2 && !/direct/.test(nameOf(map.sales))) delete map.sales2; if (map.orders2 && !/direct/.test(nameOf(map.orders || ''))) delete map.orders2; // the total already holds them
  if (map.sales) delete map.roas; else if (map.roas) map.sales = map.roas; // sales = spend × ROAS
  if (!map.campaign && (map.target || map.term)) map.campaign = keys.find(k => /campaign/i.test(k)) || ''; if (!map.campaign || !(map.clicks || (map.views && (map.sales || map.orders))) || !map.spend) return null; return map;
}
/** Rows → the lines the Control Room keeps: [campaign, group, target, match, term, sku, views, clicks, spend, sales, orders]. div: 100 when the page counts in paise. */
export function lines(rows, map, div = 1) {
  const by = new Map(), n2 = v => Math.round(v * 100) / 100;
  rows.forEach(r => {
    const f = open(r), t = k => (map[k] ? String(f[map[k]] ?? '').trim().slice(0, 120) : ''), n = k => (map[k] ? amount(f[map[k]]) || 0 : 0), c = t('campaign'); if (!c || /^(grand |sub ?)?total/i.test(c)) return;
    const id = TEXT.map(t), v = [n('views'), n('clicks'), n('spend') / div, (map.roas ? n('roas') * n('spend') : n('sales') + n('sales2')) / div, n('orders') + n('orders2')], key = JSON.stringify(id), had = by.get(key); if (had) v.forEach((x, i) => { had[6 + i] += x; }); else by.set(key, [...id, ...v]);
  });
  return [...by.values()].map(r => { r[8] = n2(r[8]); r[9] = n2(r[9]); return r; }).sort((a, b) => b[8] - a[8]);
}
export const level = map => (map.term ? 'term' : map.target ? 'target' : 'campaign');

/* ── The days in a request ── */
const FROM = /(start|from|since|begin)|^(gte|min)$/i, TO = /(end|to|until|till)(_?(date|time|day|at|ts|timestamp|ms))?$|^(lte|max)$/i, isDate = v => { const d = day(v); return d > '2020' && d < '2100' ? d : ''; };
const like = (old, d, end) => { const ms = Date.parse(d + 'T00:00:00+05:30') + (end ? DAY - 1000 : 0); if (typeof old === 'number' || /^\d{10,13}$/.test(old)) { const v = Number(old) < 1e11 ? Math.floor(ms / 1000) : ms; return typeof old === 'number' ? v : String(v); } if (/^\d{4}-\d\d-\d\d$/.test(old)) return d; if (/^\d{4}-\d\d-\d\dT/.test(old)) return /T(00:00:00|23:59:59)(\.\d+)?Z$/.test(old) ? d + old.slice(10) : /Z$/.test(old) ? new Date(ms).toISOString() : d + (end ? 'T23:59:59' : 'T00:00:00') + (/[+-]\d\d:\d\d$/.exec(old) || [''])[0]; if (/^\d{4}-\d\d-\d\d /.test(old)) return d + (end ? ' 23:59:59' : ' 00:00:00'); if (/^\d{8}$/.test(old)) return d.replace(/-/g, ''); if (/^\d\d-\d\d-\d{4}$/.test(old)) return d.split('-').reverse().join('-'); if (/^\d\d\/\d\d\/\d{4}$/.test(old)) return d.split('-').reverse().join('/'); return null; };
/** 12/28/2026 or 28/12/2026? Undecided (05/06/2026): the way in which the last day is closest to today. */
const usDates = l => { const p = l.filter(v => /^\d\d[-/]\d\d[-/]\d{4}$/.test(v)).map(v => v.split(/[-/]/)); if (p.some(x => +x[0] > 12)) return false; if (p.some(x => +x[1] > 12)) return true; if (!p.length) return false; const off = us => Math.max(...p.map(([a, b, y]) => Math.abs(Date.now() - Date.parse(us ? `${y}-${a}-${b}` : `${y}-${b}-${a}`)))); return off(true) < off(false); };
const swap = v => String(v).replace(/^(\d\d)([-/])(\d\d)/, '$3$2$1');
const read = v => (/^\d{8}$/.test(v) ? isDate(String(v).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')) : /^\d\d[-/]\d\d[-/]\d{4}$/.test(v) ? isDate(String(v).split(/[-/]/).reverse().join('-')) : typeof v === 'number' && v < 1e9 ? '' : isDate(v));
/** The first and last day in a request, and the same request for other days. null: the request does not say. */
export function days(url, body) {
  const u = new URL(url), found = {}, sets = [], json = (() => { try { return body ? JSON.parse(body) : null; } catch { return null; } })();
  const all = [...u.searchParams.values()]; (function walk(o) { if (o && typeof o === 'object') Object.values(o).forEach(v => (v && typeof v === 'object' ? walk(v) : all.push(String(v)))); })(json); const us = usDates(all), inUs = v => us && /^\d\d[-/]\d\d[-/]\d{4}$/.test(v);
  const see = (k, v, set) => { if (typeof v !== 'string' && typeof v !== 'number') return; const f = FROM.test(k) ? 'from' : TO.test(k) ? 'to' : ''; if (!f) return; const d = read(inUs(v) ? swap(v) : v); if (!d || like(v, d, f === 'to') === null) return; found[f] ||= d; sets.push(p => { const x = like(v, p[f], f === 'to'); set(inUs(v) ? swap(x) : x); }); };
  [...u.searchParams].forEach(([k, v]) => see(k, v, x => u.searchParams.set(k, x))); (function walk(o) { if (o && typeof o === 'object') Object.entries(o).forEach(([k, v]) => (v && typeof v === 'object' ? walk(v) : see(k, v, x => { o[k] = x; }))); })(json);
  if (!found.from || !found.to || found.from > found.to) return null; return { from: found.from, to: found.to, make(p) { sets.forEach(s => s(p)); return { url: u.href, body: json ? JSON.stringify(json) : body }; } };
}

/* ── Learning ── */
const where = c => { const u = new URL(c.url); return c.method + ' ' + u.origin + u.pathname; };
const tableRows = t => { const h = (t[0] || []).map((x, i) => x || 'c' + i); return t.slice(1).filter(r => r.length === h.length).map(r => Object.fromEntries(h.map((k, i) => [k.replace(/\./g, ' '), r[i]]))); };
/** Everything on an open page that looks like a list of ads, the best first. calls: capture.js list(), table: capture.js table(). */
export function look(page, calls, table) {
  const out = []; calls.slice().reverse().forEach(c => { if (c.status !== 200) return; lists(c.json).filter(l => !l.path.includes('[]')).forEach(l => { const map = fields(l.rows); if (!map || out.some(x => x.lesson.addr === where(c) && x.lesson.path === l.path)) return; const d = days(c.url, c.body), rows = lines(l.rows, map); if (rows.length) out.push({ lesson: { page, kind: 'json', addr: where(c), path: l.path, map }, rows, from: d ? d.from : '', to: d ? d.to : '', level: level(map) }); }); });
  if (table && table.length > 1) { const r = tableRows(table), map = fields(r), rows = map ? lines(r, map) : []; if (rows.length && !out.some(x => x.level === level(map))) out.push({ lesson: { page, kind: 'table', map }, rows, from: '', to: '', level: level(map) }); }
  return out.sort((a, b) => (b.lesson.map.orders ? 1 : 0) + (b.lesson.map.sales ? 1 : 0) - (a.lesson.map.orders ? 1 : 0) - (a.lesson.map.sales ? 1 : 0) || b.rows.length - a.rows.length).slice(0, 6);
}

/** Reads one learned list again. Gives { rows, from, to, level, note }. */
export async function readAds(ctx, L) {
  const want = period(SPAN), div = L.div || 1, page = (() => { const d = days(L.page); return d ? d.make(want).url : L.page; })();
  if (L.kind === 'table') {
    const t = await ctx.watch(page, x => { const r = tableRows(x); return r.length && lines(r, L.map, div).length ? r : null; }); return { rows: lines(t, L.map, div), ...period(L.span), level: level(L.map), note: 'Read from the table on the page: only the lines it shows.' };
  }
  const T = await ctx.wait(page, c => where(c) === L.addr && Array.isArray(at(c.json, L.path)) && lines(at(c.json, L.path), L.map).length), own = at(T.json, L.path), d = days(T.url, T.body), key = x => JSON.stringify(x), first = d ? { from: d.from, to: d.to } : period(L.span);
  const all = async (q, json) => whole(ctx, { ...T, ...q, json }, L.path, key, 0); let W = null, got = first;
  if (d) { const q = d.make(want), r = await ctx.ask(T.i, q.url, q.body), rows = r.status === 200 && r.json ? at(r.json, L.path) : null; if (Array.isArray(rows)) { W = await all(q, r.json); got = want; } }
  if (!W) W = await all({}, T.json); const rows = lines(W.rows, L.map, div); if (!rows.length && own.length && got !== want) throw new Error('The ads list was empty.');
  return { rows, ...got, level: level(L.map), note: W.complete ? '' : 'Only the first lines could be read.' };
}

/* ── Blinkit: seen on 30 Dec 2026, so it needs no lesson ── */
/** Blinkit counts no clicks: a keyword is paid per 1,000 views (CPM). The list has all campaigns; the keywords of each campaign are asked one by one. */
export async function blinkitAds(ctx) {
  const T = await ctx.wait('https://brands.blinkit.com/dashboard/all-campaigns', c => c.method === 'POST' && /\/v1\/advertisers\/campaigns$/.test(new URL(c.url).pathname) && Array.isArray(c.json.data?.campaigns)), want = period(SPAN), us = d => d.slice(5, 7) + '/' + d.slice(8) + '/' + d.slice(0, 4);
  const u = new URL(T.url), days = { from_date: us(want.from), to_date: us(want.to) }, ask = async (path, body) => { for (const ms of [0, 1500, 5000]) { if (ms) await ctx.rest(ms); const r = await ctx.ask(T.i, u.origin + path, JSON.stringify(body)); if (r.status === 200 && r.json?.data) return r.json.data; } return null; };
  const all = (await ask(u.pathname, { ...days, campaign_types: [] }))?.campaigns; if (!Array.isArray(all)) throw new Error('Blinkit did not give its campaigns.'); const run = all.filter(c => c.budget_consumed > 0), rows = [], failed = [];
  await pool(run, 3, async c => {
    const r = await ask(u.pathname.replace(/advertisers\/campaigns$/, 'campaigns/reports/' + Number(c.id)), days), got = r && Object.values(r.reporting || {}).filter(Array.isArray).flat().filter(x => x && x.budget_consumed > 0); if (!got || !got.length) { failed.push(c); return; }
    if (got.every(x => x.direct_sales === undefined)) return; // banners: Blinkit gives views and clicks but no sales, so nothing can be said about them
    const n = v => Number(v) || 0, name = String(c.campaign_name).trim().slice(0, 120); got.forEach(x => rows.push([name, '', String(x.keyword || x.category || x.category_name || x.asset_type || '').trim().slice(0, 120), String(x.match_type || '').replace(/_MATCH$/, ''), '', '', n(x.impressions), 0, n(x.budget_consumed), n(x.direct_sales) + n(x.indirect_sales), n(x.direct_quantities_sold) + n(x.indirect_quantities_sold)]));
  });
  return { rows: rows.sort((a, b) => b[8] - a[8]), ...want, level: 'target', note: failed.length ? `Only ${run.length - failed.length} of ${run.length} campaigns could be read.` : '' };
}
