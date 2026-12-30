// The ads of Blinkit, Zepto and Swiggy, for the daily reading (daily.js). Each reader opens the portal's own ads page and gives
// { rows, products, from, to, level, note } with rows [campaign, group, target, match, term, sku, views, clicks, spend, sales, orders]
// and products [campaign, the portal's product number, name, sales]: what each campaign advertises (sales only on Zepto, else 0). They only read.
import { day, pool } from './logic.js';

const SPAN = 14, DAY = 864e5; // the last 14 full days, up to yesterday
export const period = n => { const b = k => new Date(Date.parse(day(Date.now())) - k * DAY).toISOString().slice(0, 10); return { from: b(n), to: b(1) }; };

/* ── Blinkit: seen on 30 Dec 2026 ── */
/** Blinkit counts no clicks: a keyword is paid per 1,000 views (CPM). The list has all campaigns; the keywords of each campaign are asked one by one. */
export async function blinkitAds(ctx) {
  const T = await ctx.wait('https://brands.blinkit.com/dashboard/all-campaigns', c => c.method === 'POST' && /\/v1\/advertisers\/campaigns$/.test(new URL(c.url).pathname) && Array.isArray(c.json.data?.campaigns)), want = period(SPAN), us = d => d.slice(5, 7) + '/' + d.slice(8) + '/' + d.slice(0, 4);
  const u = new URL(T.url), days = { from_date: us(want.from), to_date: us(want.to) }, ask = async (path, body) => {
    // Blinkit answers about 10 questions in 10 seconds, then says 429 for a few seconds. So: one after the other, and wait when it says so.
    for (let bad = 0, busy = 0; bad < 3 && busy < 8;) { const r = await ctx.ask(T.i, u.origin + path, body && JSON.stringify(body)); if (r.status === 200 && r.json?.data) return r.json.data; if (r.status === 429) { busy++; await ctx.rest(8000); } else if (++bad < 3) await ctx.rest(2000 * bad); }
    return null;
  };
  const all = (await ask(u.pathname, { ...days, campaign_types: [] }))?.campaigns; if (!Array.isArray(all)) throw new Error('Blinkit did not give its campaigns.'); const run = all.filter(c => c.budget_consumed > 0), rows = [], failed = [], products = []; let blind = 0;
  await pool(run, 1, async c => {
    await ctx.rest(1000); const r = await ask(u.pathname.replace(/advertisers\/campaigns$/, 'campaigns/reports/' + Number(c.id)), days), got = r && Object.values(r.reporting || {}).filter(Array.isArray).flat().filter(x => x && x.budget_consumed > 0); if (!got || !got.length) { failed.push(c); return; }
    if (got.every(x => x.direct_sales === undefined)) return; // banners: Blinkit gives views and clicks but no sales, so nothing can be said about them
    const n = v => Number(v) || 0, name = String(c.campaign_name).trim().slice(0, 120); got.forEach(x => rows.push([name, '', String(x.keyword || x.category || x.category_name || x.asset_type || '').trim().slice(0, 120), String(x.match_type || '').replace(/_MATCH$/, ''), '', '', n(x.impressions), 0, n(x.budget_consumed), n(x.direct_sales) + n(x.indirect_sales), n(x.direct_quantities_sold) + n(x.indirect_quantities_sold)]));
    await ctx.rest(1000); const d = (await ask(u.pathname.replace(/advertisers\/campaigns$/, 'campaigns/' + Number(c.id))))?.campaign, ids = d && (d.pids?.length ? d.pids : (d.products || []).map(x => x.id)); if (!d) blind++; else ids.forEach(id => products.push([name, String(id), '', 0]));
  });
  return { rows: rows.sort((a, b) => b[8] - a[8]), products, ...want, level: 'target', note: [failed.length ? `Only ${run.length - failed.length} of ${run.length} campaigns could be read.` : '', blind ? `The products of ${blind} campaigns could not be read.` : ''].filter(Boolean).join(' ') };
}

/* ── Zepto: seen on 30 Dec 2026 ── */
/** All campaigns of the three kinds, then the keywords of each one that spent (its categories, or its pages, when it has no keywords). */
export async function zeptoAds(ctx) {
  const want = period(SPAN), home = 'https://brands.zepto.co.in/ads/campaign-management', num = v => Number(v) || 0, run = [];
  const ask = async (T, url, body) => { for (const ms of [0, 1500, 5000]) { if (ms) await ctx.rest(ms); const r = await ctx.ask(T.i, url, body && JSON.stringify(body)); if (r.status === 200 && r.json?.data) return r.json.data; } return null; };
  const L = await ctx.wait(home + '?categoryType=sponsored_products', c => c.method === 'GET' && /\/ads-bff\/api\/v1\/campaigns$/.test(new URL(c.url).pathname) && Array.isArray(c.json.data?.campaigns)), brand = new URL(L.url).searchParams.get('brand_id');
  for (const cat of ['sponsored_products', 'sponsored_display', 'sponsored_brands']) for (let p = 1; p <= 20; p++) {
    const u = new URL(L.url); Object.entries({ from_date: want.from, to_date: want.to, limit: 50, page: p, categoryType: cat, campaign_category: cat }).forEach(([k, v]) => u.searchParams.set(k, v));
    const d = await ask(L, u.href); if (!d) throw new Error('Zepto did not give its campaigns.'); (d.campaigns || []).filter(c => num(c.spend) > 0).forEach(c => run.push({ id: c.campaign_id, name: String(c.campaign_name).trim().slice(0, 120), brand: c.brand_id || brand, cat, type: c.campaign_type, sub: c.campaign_sub_type })); if (!d.has_next || !(d.campaigns || []).length) break;
  }
  if (!run.length) return { rows: [], ...want, level: 'target', note: '' };
  const one = run[0], page = new URL(`${home}/analytics/${Number(one.id)}`); Object.entries({ campaignSubType: one.sub, selectedBrand: one.brand, categoryType: one.cat, campaignType: one.type, selectedTab: 'Analytics' }).forEach(([k, v]) => page.searchParams.set(k, v));
  const T = await ctx.wait(page.href, c => c.method === 'POST' && /\/campaigns\/analytics\/metrics$/.test(new URL(c.url).pathname)), rows = [], failed = [], products = []; let blind = 0;
  await pool(run, 3, async c => {
    const table = async kind => { const got = []; for (let p = 1; p <= 20; p++) { const d = await ask(T, T.url + '/tabular', { from: want.from + ' 00:00:00', to: want.to + ' 23:59:59', view: kind + '_table', size: 100, page: p, campaign_category: c.cat, brand_id: c.brand, campaign_id: c.id }); if (!d) return null; got.push(...(d.rows || [])); if (!d.has_next || !(d.rows || []).length) break; } return got; };
    for (const kind of ['keyword', 'category', 'page']) {
      const got = await table(kind); if (!got) { failed.push(c); return; }
      const f = k => x => x[kind + '_' + k], l = got.filter(x => num(f('spend')(x)) > 0); if (!l.length) continue;
      l.forEach(x => rows.push([c.name, '', String(f('name')(x) || '').trim().slice(0, 120), String(f('match_type')(x) || ''), '', '', ...['impressions', 'clicks', 'spend', 'revenue', 'orders'].map(k => num(f(k)(x)))]));
      const its = await table('product'); if (!its) blind++; else its.forEach(x => { const d = x.product_details || {}; if (d.id) products.push([c.name, String(d.id), String(d.name || '').slice(0, 200), num(x.product_revenue)]); }); return;
    }
    failed.push(c);
  });
  return { rows: rows.sort((a, b) => b[8] - a[8]), products, ...want, level: 'target', note: [failed.length ? `Only ${run.length - failed.length} of ${run.length} campaigns could be read.` : '', blind ? `The products of ${blind} campaigns could not be read.` : ''].filter(Boolean).join(' ') };
}

/* ── Swiggy Instamart: seen on 30 Dec 2026 ── */
/** Runs inside the page: chooses the days in the dashboard's own date filter. Swiggy does not let a request be asked again, so the page has to ask it itself. */
async function chooseDays(from, to) {
  const z = ms => new Promise(r => setTimeout(r, ms)), q = s => document.querySelector(`[data-testid="${s}"]`), box = () => q('date-picker-container');
  if (!box()) { let e = q('ads-date-range-filter'); if (!e) return 'no filter'; while (e.firstElementChild) e = e.firstElementChild; e.click(); await z(700); } if (!box()) return 'not open';
  q('date-picker-clear-all')?.click(); await z(500);
  for (const d of [from, to]) {
    const m = new Date(d + 'T00:00:00').toLocaleString('en-US', { month: 'long', year: 'numeric' }); let hit = null;
    for (let k = 0; k < 4 && !hit; k++) { const t = [...box().querySelectorAll('table')].map(t => t.parentElement).find(x => x.innerText.includes(m)); if (t) hit = [...t.querySelectorAll('button[role=gridcell]')].find(b => b.textContent.trim() === String(+d.slice(8)) && !b.disabled); if (!hit) { const p = box().querySelector('button[name=previous-month]'); if (!p) break; p.click(); await z(500); } }
    if (!hit) return 'no day'; hit.click(); await z(500);
  }
  const s = q('date-picker-show-result'); if (!s) return 'no button'; s.click(); return 'ok';
}
const nextPage = () => { const b = document.querySelector('[data-testid="next-button"]'); if (!b || b.disabled) return false; b.click(); return true; };
/** Campaigns only: Swiggy shows its keywords for a fixed period of about 90 days, too long to judge a bid by. */
export async function swiggyAds(ctx) {
  const want = period(SPAN), s = Date.parse(want.from + 'T00:00:00+05:30') / 1000, e = Date.parse(want.to + 'T23:59:59+05:30') / 1000, list = c => c.method === 'POST' && /\/api\/v1\/campaigns$/.test(new URL(c.url).pathname) && Array.isArray(c.json.campaignDetails), mine = c => list(c) && c.body.includes(String(s)) && c.body.includes(String(e));
  await ctx.wait('https://partner.instamart.in/instamart/advertisement', list); await ctx.rest(1500); const r = await ctx.view(chooseDays, [want.from, want.to]); if (r !== 'ok') throw new Error('The days could not be chosen on Swiggy (' + (r || 'no answer') + ').');
  const all = new Map(); let c = await ctx.next(mine), total = 0;
  for (let p = 0; p < 20; p++) { total = Number(c.json.totalCampaigns) || 0; c.json.campaignDetails.forEach(x => all.set(x.campaign.id, x)); if (all.size >= total || !(await ctx.view(nextPage))) break; const last = c.i; c = await ctx.next(x => x.i > last && mine(x)); }
  const rows = [...all.values()].map(x => { const m = x.advertiserMetrics?.metricsOnDimensionsList?.[0]?.metrics || [], v = n => Number(m.find(y => y.name === 'METRIC_TYPE_' + n)?.value) || 0; return [String(x.campaign.name).trim().slice(0, 120), '', '', '', '', '', v('IMPRESSIONS'), v('CLICKS'), Math.round(v('BUDGET_BURNT') * 100) / 100, v('GMV'), v('CONVERSIONS')]; }).filter(x => x[8] > 0).sort((a, b) => b[8] - a[8]);
  // Ads for items name a product number of the ads only. The page of a campaign says which items ("spins") of the catalogue that is, so as few of these pages as possible are opened. Ads for the whole brand name nothing.
  const spent = new Set(rows.map(r => r[0])), named = [...all.values()].map(x => { const name = String(x.campaign.name).trim().slice(0, 120); return { id: x.campaign.id, name, its: !spent.has(name) ? [] : [...new Set((x.campaign.adGroups || []).flatMap(g => g.ads || []).filter(a => a.sponsoredProduct && a.candidateId).map(a => String(a.candidateId)))] }; }).filter(x => x.its.length).sort((a, b) => b.its.length - a.its.length), spins = new Map(), lost = new Set();
  for (const x of named) {
    if (x.its.every(i => spins.has(i) || lost.has(i))) continue; await ctx.rest(1000);
    const c = await ctx.wait('https://partner.instamart.in/instamart/campaign/' + encodeURIComponent(x.id), c => c.method === 'POST' && /\/api\/v1\/products\/batch$/.test(new URL(c.url).pathname) && Array.isArray(c.json.products) && c.json.products.some(p => x.its.includes(p.id)), true).catch(() => null);
    (c?.json.products || []).forEach(p => { const l = (p.variations || []).map(v => v.spinId).filter(Boolean); if (l.length) spins.set(String(p.id), l.map(s => [String(s), String(p.parentProductName || '').slice(0, 200)])); }); x.its.forEach(i => { if (!spins.has(i)) lost.add(i); });
  }
  const products = named.flatMap(x => x.its.flatMap(i => (spins.get(i) || []).map(([s, n]) => [x.name, s, n, 0])));
  return { rows, products, ...want, level: 'campaign', note: [all.size < total ? `Only ${all.size} of ${total} campaigns could be read.` : '', lost.size ? `${lost.size} of the advertised products could not be read.` : ''].filter(Boolean).join(' ') };
}
