// Reads an ad report of any platform: CSV or Excel → rows → figures. Used by the page, and by the tests in Node.
// The columns are recognised by their headings. The page shows what was recognised, and everything can be changed there before it is saved.
export const FIELDS = { campaign: 'Campaign', group: 'Ad group', target: 'Keyword or target', match: 'Match type', term: 'Search term', sku: 'SKU', impressions: 'Views', clicks: 'Clicks', spend: 'Spend', sales: 'Sales from ads', sales2: 'More sales (added)', orders: 'Orders from ads', date: 'Date', start: 'Start date', end: 'End date' };
export const NEEDED = ['campaign', 'clicks', 'spend', 'sales', 'orders'];
const NAMES = {
  campaign: ['campaign name', 'campaign', 'campaigns'], group: ['ad group name', 'adgroup name', 'ad group', 'ad set name', 'ad set'], target: ['targeting', 'keyword', 'keyword text', 'keywords', 'target', 'keyword or product targeting', 'targeting value', 'search keyword'],
  match: ['match type', 'keyword match type', 'targeting type', 'keyword type'], term: ['customer search term', 'search term', 'search query', 'query', 'user search term'], sku: ['advertised sku', 'sku', 'seller sku', 'merchant sku', 'sku id', 'sku code'],
  impressions: ['impressions', 'views', 'ad views'], clicks: ['clicks', 'click', 'link clicks', 'total clicks'], spend: ['spend', 'ad spend', 'total spend', 'spends', 'total cost', 'cost', 'amount spent', 'budget consumed', 'estimated budget consumed', 'total budget burnt', 'budget spent', 'total ad spend'],
  sales: ['7 day total sales', '14 day total sales', '30 day total sales', 'total sales', 'sales', 'total revenue', 'revenue', 'ad revenue', 'ad sales', 'gmv', 'total gmv', 'attributed sales', 'purchases conversion value', 'conversion value', 'direct sales', 'direct revenue', 'direct gmv'], sales2: ['indirect sales', 'indirect revenue', 'indirect gmv'],
  orders: ['7 day total orders', '14 day total orders', '30 day total orders', 'total orders', 'orders', 'conversions', 'purchases', 'total conversions', 'total converted units', 'total units sold', 'units sold', 'quantities sold', 'total quantities sold', 'direct orders', 'direct units sold', 'direct quantities sold'],
  date: ['date', 'day', 'reporting date'], start: ['start date', 'reporting starts', 'from date', 'date from'], end: ['end date', 'reporting ends', 'to date', 'date to'],
};
const plain = h => String(h ?? '').toLowerCase().replace(/[_\-–/]+/g, ' ').replace(/\([^)]*\)|₹|\brs\.?|\binr\b|#|\*/g, ' ').replace(/\s+/g, ' ').trim();

/** The line with the headings, and which column is what. */
export function columns(rows) {
  let best = { at: -1, cols: {}, n: 0 };
  rows.slice(0, 25).forEach((r, at) => {
    const heads = r.map(plain), cols = {}; let n = 0;
    for (const [f, names] of Object.entries(NAMES)) for (const name of names) { const i = heads.indexOf(name); if (i >= 0 && !Object.values(cols).includes(i)) { cols[f] = i; n++; break; } }
    if (n > best.n) best = { at, cols, n };
  });
  if (best.at >= 0 && best.cols.sales2 !== undefined && !/^direct/.test(plain(rows[best.at][best.cols.sales]))) delete best.cols.sales2; // the total already holds them
  return { at: best.at, cols: best.cols, heads: best.at < 0 ? [] : rows[best.at].map(x => String(x ?? '').trim()) };
}
export const number = v => { if (typeof v === 'number') return Number.isFinite(v) ? v : 0; const s = String(v ?? '').replace(/[₹$,\s%]|rs\.?|inr/gi, ''), n = Number(/^\(.*\)$/.test(s) ? '-' + s.slice(1, -1) : s); return Number.isFinite(n) ? n : 0; };
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), iso = (y, m, d) => { y = Number(y); if (y < 100) y += 2000; m = Number(m); d = Number(d); const t = new Date(Date.UTC(y, m - 1, d)); return y > 2000 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''; };
/** A date in any of the usual ways; 05/12/2026 is the 5th of December, as in India. */
export function day(v) {
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v).trim())) { const n = Number(v); return n > 40000 && n < 70000 ? new Date(Math.floor(n - 25569) * 864e5).toISOString().slice(0, 10) : ''; }
  const s = String(v ?? '').trim(); let m;
  if ((m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s))) return iso(m[1], m[2], m[3]);
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) return iso(m[3], m[2], m[1]) || iso(m[3], m[1], m[2]);
  if ((m = /^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s,-]+(\d{2,4})/i.exec(s))) return iso(m[3], MON.indexOf(m[2].toLowerCase()) + 1, m[1]);
  if ((m = /^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/i.exec(s))) return iso(m[3], MON.indexOf(m[1].toLowerCase()) + 1, m[2]);
  return '';
}

export const MOST = 4000;
/** Lines of the same campaign, group, target and search term are added up. Row: [campaign, group, target, match, term, sku, views, clicks, spend, sales, orders] */
export function figures(rows, at, cols) {
  const by = new Map(), t = (r, f, n = 120) => (cols[f] === undefined ? '' : String(r[cols[f]] ?? '').trim().slice(0, n)), num = (r, f) => (cols[f] === undefined ? 0 : number(r[cols[f]])); let from = '', to = '', lines = 0;
  for (const r of rows.slice(at + 1)) {
    const c = t(r, 'campaign'); if (!c || /^(grand |sub ?)?total/i.test(c)) continue; lines++;
    for (const f of ['date', 'start', 'end']) { const d = cols[f] === undefined ? '' : day(r[cols[f]]); if (d) { if (!from || d < from) from = d; if (!to || d > to) to = d; } }
    const k = [c, t(r, 'group'), t(r, 'target'), t(r, 'match', 30), t(r, 'term'), t(r, 'sku', 60)], v = [num(r, 'impressions'), num(r, 'clicks'), num(r, 'spend'), num(r, 'sales') + num(r, 'sales2'), num(r, 'orders')], key = JSON.stringify(k), had = by.get(key);
    if (had) v.forEach((x, i) => { had[6 + i] += x; }); else by.set(key, [...k, ...v]);
  }
  const all = [...by.values()].sort((a, b) => b[8] - a[8] || b[7] - a[7]); all.forEach(r => { r[8] = Math.round(r[8] * 100) / 100; r[9] = Math.round(r[9] * 100) / 100; });
  // The smallest lines become one line per campaign, so that the totals stay right.
  const keep = all.slice(0, MOST), rest = new Map(); all.slice(MOST).forEach(r => { const h = rest.get(r[0]); if (h) for (let i = 6; i < 11; i++) h[i] += r[i]; else rest.set(r[0], [r[0], '', '', '', '', '', ...r.slice(6)]); });
  const out = [...keep, ...rest.values()], sum = i => Math.round(out.reduce((n, r) => n + r[i], 0) * 100) / 100;
  return { rows: out, from, to, lines, clicks: sum(7), spend: sum(8), sales: sum(9), orders: sum(10), level: cols.term !== undefined ? 'term' : cols.target !== undefined ? 'target' : 'campaign' };
}

/* ── Files ── */
export function csv(text) {
  text = text.replace(/^\uFEFF/, ''); const line = text.slice(0, 5000).split(/\r?\n/).sort((a, b) => b.length - a.length)[0] || '', sep = ['\t', ';', ','].sort((a, b) => line.split(b).length - line.split(a).length)[0], out = []; let r = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"' && !f) q = true; else if (c === sep) { r.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; r.push(f); out.push(r); r = []; f = ''; } else f += c;
  }
  if (f || r.length) { r.push(f); out.push(r); } return out.filter(x => x.some(y => y.trim()));
}
async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), out = {}; let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('This Excel file cannot be read. Save it as CSV and try again.');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true), dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = dec.decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!/^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/i.test(name)) continue; const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), body = u.subarray(s, s + size);
    out[name] = how === 0 ? dec.decode(body) : await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  } return out;
}
const xml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, x) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[x.toLowerCase()] || String.fromCodePoint(/^#x/i.test(x) ? parseInt(x.slice(2), 16) : Number(x.slice(1)))));
const texts = s => xml([...s.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => m[1]).join(''));
/** All sheets of an .xlsx, each as rows. */
export async function xlsx(buf) {
  const z = await unzip(buf), sh = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1]));
  return Object.keys(z).filter(n => /worksheets/i.test(n)).sort().map(n => [...z[n].matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)].map(m => {
    const r = []; for (const c of (m[1] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1]), i = ref ? [...ref[1]].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1 : r.length, type = (/\bt="(\w+)"/.exec(c[1]) || [])[1], val = (/<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(c[2] || '') || [])[1]; while (r.length < i) r.push('');
      r[i] = type === 's' ? sh[Number(val)] ?? '' : type === 'inlineStr' ? texts(c[2] || '') : val === undefined ? '' : type === 'str' || type === 'e' ? xml(val) : type === 'b' ? val === '1' : Number(val);
    } return r; }).filter(r => r.some(x => String(x ?? '').trim())));
}
/** A file from the browser → the rows of the sheet that looks most like a report. */
export async function readFile(name, buf) {
  const u = new Uint8Array(buf); if (/\.xls$/i.test(name) && u[0] === 0xd0) throw new Error('This is an old Excel file (.xls). Open it, save it as .xlsx or CSV, and try again.');
  if (u[0] === 0x50 && u[1] === 0x4b) { const all = await xlsx(buf); return all.map(r => ({ r, n: Object.keys(columns(r).cols).length })).sort((a, b) => b.n - a.n || b.r.length - a.r.length)[0]?.r || []; }
  return csv(new TextDecoder(u[0] === 0xff && u[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(buf));
}
