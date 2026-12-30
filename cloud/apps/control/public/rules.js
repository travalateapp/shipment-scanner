// The rules of the growth plan: what a SKU may spend on ads, what to change in the ads, and the morning list. Only suggestions come out of here:
// nothing is changed anywhere until Pramil approves it. Used by the page, and by the tests in Node.
export const PLATFORMS = ['Amazon', 'Flipkart', 'Myntra', 'Blinkit', 'Zepto', 'Swiggy', 'Meta', 'Google'];
export const LIMITS = { net: null, step: 15, capDay: null, capMonth: null, packing: null, stop: false };
const pct = x => Math.round(x * 1000) / 10, r2 = x => Math.round(x * 100) / 100, inr = n => '₹' + Math.round(n).toLocaleString('en-IN'), DAY = 864e5, some = (n, one) => n + ' ' + one + (n === 1 ? '' : 's'), dm = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** These buy from us with POs: the price is the PO rate, and what they keep for themselves is already out of it. */
export const BUYERS = ['Zepto', 'Swiggy'];
/** What a portal itself says about one SKU: price with GST, commission and charge (Blinkit), the newest PO rate without GST (Zepto, Swiggy), and for how much a piece was sold there, with GST. */
export function shopOf(portals, portal, sku) {
  const l = ((portals && portals.list) || []).filter(x => x.portal === portal && x.sku === sku), own = l.find(x => x.price > 0), rate = ((portals && portals.rates) || []).filter(x => x.portal === portal && x.sku === sku).sort((a, b) => ((a.last || a.day) < (b.last || b.day) ? 1 : -1))[0], units = l.reduce((n, x) => n + (x.units30 || 0), 0), amount = l.reduce((n, x) => n + (x.amount30 || 0), 0), tax = (portals && portals.tax && portals.tax[sku]) ?? null;
  return own || rate || units ? { price: own?.price ?? null, fee: own?.fee ?? null, charge: own?.charge ?? null, other: payoutOf(portals, portal)?.other ?? null, rate: rate?.price ?? null, po: rate?.po || '', day: rate?.day || '', sold: units > 0 && amount > 0 ? r2(amount / units) : null, tax } : null;
}
/** Blinkit's Final Payout: everything it kept in the last periods. The charges in it are with 18% GST, which comes back as input tax credit, so they are taken without it.
 *  other = ₹ a piece that the commission and fulfilment of the products do not explain (storage and the like). So all fees together are what Blinkit really kept. */
export function payoutOf(portals, portal) {
  const l = ((portals && portals.payouts) || []).filter(x => x.portal === portal), sum = k => l.reduce((n, x) => n + x[k], 0), sales = sum('sales'); if (!(sales > 0)) return null;
  const kept = (sum('orders') + sum('stock') + sum('other')) / 1.18 / sales; let units = 0, worth = 0, known = 0;
  (portals.list || []).filter(x => x.portal === portal && x.units30 > 0 && x.price > 0 && typeof x.fee === 'number' && typeof x.charge === 'number').forEach(x => { units += x.units30; worth += x.units30 * x.price; known += x.units30 * (x.price * x.fee / 100 + x.charge); });
  return { kept, from: l.map(x => x.from_day).sort()[0], to: l.map(x => x.to_day).sort().pop(), other: units ? r2(Math.max(0, kept - known / worth) * worth / units) : null };
}
/** Everything about one SKU on one platform. All prices and costs are without GST; percentages are of the price. */
export function profit({ platform, sku, prod = {}, price = {}, own = {}, plat = {}, shop = null, limits = {} }) {
  const has = v => typeof v === 'number' && Number.isFinite(v), first = (...a) => a.find(has) ?? null, buyer = BUYERS.includes(platform);
  // Anything entered by hand comes first, then what the portal says, then Production.
  // Blinkit takes its commission from the price with GST; here everything is in % of the price without GST.
  const tax = first(shop?.tax, plat.gst), there = buyer ? first(shop?.rate) : shop && has(tax) && shop.price > 0 ? r2(shop.price / (1 + tax / 100)) : null, p = first(price.price, there, prod.selling), cost = first(own.cost, prod.cost), packing = first(own.packing, limits.packing), freight = first(price.freight, shop?.charge, plat.freight), fees = first(price.fees, shop && has(shop.fee) && p > 0 ? r2(shop.fee * (1 + (tax || 0) / 100) + (shop.other || 0) / p * 100) : null, plat.fees, buyer ? 0 : null), net = first(limits.net);
  // A buyer's ad report counts what the customer paid, not our PO rate. So its percentages are of that, just as the portal shows the ACOS.
  const sold = buyer ? first(shop?.sold) : null, gst = buyer ? 0 : first(plat.gst, shop?.tax);
  const missing = [[p, buyer ? 'PO rate' : 'selling price'], [cost, 'cost'], [packing, 'packing'], [freight, 'delivery cost'], [fees, 'platform fees'], buyer ? [sold, 'sales on ' + platform] : [gst, 'GST in the report'], [net, 'profit to keep']].filter((x, i) => x[0] === null || (i === 0 && !(x[0] > 0))).map(x => x[1]);
  const keeps = buyer && has(p) && has(sold) && has(shop?.tax) ? 1 - p / (sold / (1 + shop.tax / 100)) : null;
  const out = { platform, sku, price: p, cost, packing, freight, fees, gst, net, missing, shop, buyer, sold, keeps, there, fromPortal: !has(price.price) && has(there), fromProduction: !has(price.price) && !has(there) && has(prod.selling), costFromProduction: !has(own.cost) && has(prod.cost) };
  if (missing.length) return out;
  const before = p - cost - packing - freight - p * fees / 100, base = buyer ? sold : p; // profit before ads
  return { ...out, before: r2(before), be: before / base, limit: (before - p * net / 100) / base }; // break-even ACOS, TACOS limit
}

/** Days that the stock at Travalate lasts, and what is still coming. */
export const cover = s => (s && s.stock !== null && s.stock !== undefined && s.daily > 0 ? Math.floor(s.stock / s.daily) : null);
/** Days that the stock lasts for the ads of a portal: what lies there and is on its way there, and then ours. An ad may run as long as the portal itself still has pieces. */
export function lasts(s, there) {
  const ours = cover(s), sells = there && there.stock !== null && there.stock !== undefined && there.units7 !== null, on = !sells ? null : there.units7 > 0 ? (there.stock + Math.max(0, there.coming || 0)) / (there.units7 / 7) : there.stock > 0 ? 999 : null;
  return on === null ? ours : Math.floor(on + (ours || 0));
}
export const coming = s => (s ? (s.inProd || 0) + (s.next || 0) + (s.onOrder || 0) : 0);

/** All sales of a platform in these days, with and without ads: only when every day was read. */
export function totalSales(days, platform, from, to) { const l = (days || []).filter(d => d.portal === platform && d.day >= from && d.day <= to); return l.length && l.length === daysBetween(from, to) + 1 ? Math.round(l.reduce((n, d) => n + d.amount, 0)) : null; }
/** The products of a portal: how long their stock lasts there at the pace of the last 7 days. Two numbers of one SKU are added up. */
export function onPortal(list, portal) {
  const by = new Map(), add = (a, b) => (a === null && b === null ? null : (a || 0) + (b || 0));
  (list || []).filter(x => x.portal === portal && (x.units30 || x.units7 || x.stock || x.coming)).forEach(x => { const k = x.sku || '?' + x.code, h = by.get(k), id = x.item || (x.sku ? '' : x.code); by.set(k, h ? { ...h, items: id && !h.items.includes(id) ? [...h.items, id] : h.items, ...Object.fromEntries(['units7', 'units30', 'amount30', 'stock', 'coming'].map(f => [f, add(h[f], x[f])])) } : { ...x, items: id ? [id] : [] }); });
  return [...by.values()].map(x => { const left = x.stock !== null && x.units7 > 0 ? Math.floor(x.stock / (x.units7 / 7)) : null; return { ...x, left, low: left !== null && left < 7 }; }).sort((a, b) => (b.amount30 || 0) - (a.amount30 || 0) || (b.stock || 0) - (a.stock || 0));
}

/** What each campaign of a platform advertises, as the portal says it: Map campaign → [{ sku, name, w }], w = its share of the sales.
 *  Zepto says what each product sold through the campaign. The others do not, so there it goes by what each product sells on the portal in 30 days. */
export function productsOf(portals, platform) {
  const by = new Map(), out = new Map(), sold = new Map(((portals && portals.list) || []).filter(x => x.portal === platform).map(x => [x.code, x.amount30 || 0])); ((portals && portals.campaigns) || []).filter(x => x.portal === platform).forEach(x => { if (!by.has(x.campaign)) by.set(x.campaign, []); by.get(x.campaign).push(x); });
  for (const [campaign, l] of by) {
    const says = l.some(x => x.sales > 0), raw = l.map(x => (says ? x.sales : sold.get(x.item) ?? sold.get(x.code) ?? 0)), sum = raw.reduce((a, b) => a + b, 0), one = new Map();
    l.forEach((x, i) => { const k = x.sku || '?' + x.code, w = sum ? raw[i] / sum : 1 / l.length, h = one.get(k); if (h) h.w += w; else one.set(k, { sku: x.sku, name: x.name || x.item || x.code, w }); }); out.set(campaign, [...one.values()].sort((a, b) => b.w - a.w));
  }
  return out;
}
/** Several SKUs in one campaign: what they earn together, each by its share of the sales. SKUs without costs may have a fifth of the sales at most; more is not enough to judge a bid. */
export function together(list, econ) {
  const l = list.map(x => ({ ...x, e: econ(x.sku) })), ok = l.filter(x => !x.e.missing.length), w = ok.reduce((n, x) => n + x.w, 0); if (!ok.length || w < 0.8) return { missing: ['costs'], who: l.filter(x => x.e.missing.length).map(x => [x.sku, x.e.missing]) };
  const net = x => x.w / (1 + x.e.gst / 100), sum = ok.reduce((n, x) => n + net(x), 0), of = k => ok.reduce((n, x) => n + net(x) * x.e[k], 0) / sum; return { missing: [], who: [], be: of('be'), limit: of('limit'), net: ok[0].e.net, gst: (w / sum - 1) * 100 };
}
/** Which SKU a campaign belongs to, when its name says so. The longest SKU wins (TR-100-BLACK before TR-100). */
const plain = s => ' ' + String(s).toUpperCase().replace(/([A-Z])(?=\d)|(\d)(?=[A-Z])/g, '$1$2 ').replace(/[^A-Z0-9]+/g, ' ').trim() + ' ';
export function guess(campaign, skus) {
  const c = plain(campaign), whole = skus.filter(s => plain(s).length > 4 && c.includes(plain(s))).sort((a, b) => b.length - a.length)[0]; if (whole) return whole;
  const l = near(campaign, skus); return l.length === 1 ? l[0] : '';
}
/** The SKUs with the same model number: "TR1415 - Kit" is TR-1323-Grey-(TR-1415); "TR2040 - Duffle" may be any colour of TR-2040. */
export function near(campaign, skus) { const n = [...plain(campaign).matchAll(/ TR (\d{3,})(?= )/g)].map(m => ' ' + m[1] + ' '); return n.length ? skus.filter(s => n.some(x => plain(s).includes(x))) : []; }

/** The report to work with: the newest one, with keywords or search terms where there is one; and the one before it for comparing. */
export function choose(reports) {
  const l = [...reports].sort((a, b) => b.to.localeCompare(a.to) || b.id - a.id), rank = { term: 2, target: 1, campaign: 0 }; if (!l.length) return {};
  const main = l.filter(r => daysBetween(r.to, l[0].to) <= 3).sort((a, b) => rank[b.level] - rank[a.level] || b.id - a.id)[0]; return { main, prev: l.find(r => r.to < main.from) };
}

/**
 * Suggestions for one platform. report = { from, to, total, rows }, econ(sku) → profit(), stock(sku) → line of Production, skuOf(campaign, sku) → our SKU, or a list of productsOf() for a campaign with several,
 * there(sku) → its line of onPortal(), goal = the ACOS wanted on this platform (%), own(sku) → { launched, loss }, waiting(key) → was this decided in the last 7 days?
 * Costs incomplete: goal takes the place of the target that the costs would give, as the ad report shows the ACOS. No goal either: the average of the platform's own ads, FLOOR at least.
 */
export const MOST = 20, FLOOR = 0.1; // below this an ACOS is not cut without knowing the costs
export function ads({ platform, report, prev, today, limits: L, econ, stock, skuOf, there = () => null, goal = null, own = () => null, waiting = () => false, over = false }) {
  const out = [], gaps = { noSku: new Map(), noCost: new Map() }, step = Math.min(15, Math.max(1, Number(L.step) || 15)) / 100; let note = '';
  if (!report) return { list: out, gaps, note: 'No ad report yet.' };
  const days = daysBetween(report.from, report.to) + 1, sum = (l, i) => l.reduce((n, r) => n + r[i], 0), cpm = sum(report ? report.rows : [], 7) === 0, per = cpm ? 1000 : 1, few = cpm ? 1000 : 10, many = cpm ? 5000 : 30, C = cpm ? 6 : 7, // no clicks in the report (Blinkit): paid per 1,000 views, so views take the place of clicks
    figs = l => ({ clicks: sum(l, C), spend: sum(l, 8), sales: sum(l, 9), orders: sum(l, 10) });
  if (L.stop) return { list: out, gaps, note: 'Ad suggestions are stopped.' }; if (daysBetween(report.to, today) > 7) return { list: out, gaps, note: 'The last report ends on ' + dm(report.to) + '. Upload a newer one.' }; if (days < 7) return { list: out, gaps, note: 'The report covers only ' + days + (days === 1 ? ' day' : ' days') + '. Upload at least 7 days.' };
  const all = figs(report.rows), usualAll = all.orders >= 3 ? all.clicks / all.orders : null, average = all.sales > 0 ? Math.max(FLOOR, all.spend / all.sales) : FLOOR, rough = goal > 0 ? { target: goal / 100, slack: 1, by: 'the target you set' } : { target: average, slack: 1.25, by: average > FLOOR ? `the average of your ${platform} ads` : 'used until the costs are complete' }, groups = new Map();
  const add = x => { if (!waiting(x.key)) out.push({ platform, ...x, ...(report.level === 'campaign' && x.kind === 'lower' ? { was: 'as they are', to: x.pct + '%' } : {}) }); }; // a campaign has many bids: only by how much
  report.rows.forEach(r => { const s = skuOf(r[0], r[5]) || '', set = typeof s === 'string' ? null : s, sku = set ? '*' : s, k = r[0] + '\u0000' + sku, g = groups.get(k); if (g) g.rows.push(r); else groups.set(k, { campaign: r[0], sku, set, rows: [r] }); });
  for (const { campaign, sku: id, set, rows } of groups.values()) {
    // "*" keeps the key the same when the shares of the SKUs change.
    const known = set && set.filter(x => x.sku), sku = !set ? id : known.length < 2 ? known[0]?.sku || '' : `${known[0].sku} and ${known.length - 1} more`, group = known && known.length > 1, lost = set ? set.filter(x => !x.sku).reduce((n, x) => n + x.w, 0) : 0;
    const f = figs(rows); if (!(f.spend > 0)) continue; const blind = !sku || lost > 0.2; if (blind) gaps.noSku.set(campaign, (gaps.noSku.get(campaign) || 0) + f.spend);
    // Several SKUs: paused only when all of them run out; raised only when each important one (a fifth of the sales or more) has enough stock.
    const each = (group ? known : [{ sku, w: 1 }]).map(x => ({ w: x.w, left: lasts(stock(x.sku), there(x.sku)), more: coming(stock(x.sku)) })), main = each.filter(x => x.w >= 0.2 || !group), lefts = (main.length ? main : each).map(x => x.left), left = lefts.includes(null) ? null : Math.min(...lefts), least = Math.min(...lefts.filter(x => x !== null)), key = ['ad', platform, campaign, id].join('|');
    if (!blind && each.every(x => x.left !== null && x.left < 7 && !x.more)) { add({ key, kind: 'pause', campaign, sku, title: 'Pause ' + campaign, why: `The stock of ${sku} lasts ${some(Math.max(...each.map(x => x.left)), 'day')}${(group ? known : [{ sku }]).every(x => there(x.sku) && there(x.sku).stock !== null) ? `, at ${platform} and at yours together,` : ''} and nothing is coming.`, was: 'running', to: 'paused', money: f.spend }); continue; }
    let e = blind ? { missing: ['SKU'], who: [] } : group ? together(known, econ) : econ(sku); const guessed = e.missing.length > 0; if (guessed) { (e.who || [[sku, e.missing]]).forEach(([s, m]) => gaps.noCost.set(s, m)); e = { limit: rough.target, be: rough.target, gst: 0 }; }
    const target = e.limit, slack = guessed ? rough.slack : 1, aim = `target ${pct(target)}%` + (guessed ? ` (${rough.by})` : ''), hold = over || blind || least <= 15 || (guessed && left === null), // without a SKU or a stock figure nothing is raised by guess
      o = (group ? null : own(sku)) || {}, inSales = v => v / (1 + e.gst / 100), acos = x => (x.sales > 0 ? x.spend / inSales(x.sales) : null);
    if (target <= 0) { add({ key, kind: 'check', campaign, sku, title: 'No room for ads: ' + (group ? campaign : sku), why: `${sku} ${group ? 'together earn' : 'earns'} ${pct(e.be)}% before ads on ${platform}, and you want to keep ${e.net}%. Pause ${campaign}, or check the price and the costs.`, was: 'running', to: 'paused', money: f.spend }); continue; }
    const fresh = o.launched && daysBetween(o.launched, today) >= 0 && daysBetween(o.launched, today) < 30 && o.loss > 0, loss = f.spend - inSales(f.sales) * e.be, learning = fresh && loss < o.loss; // a new SKU may cost money for 30 days, up to a fixed amount
    const usual = f.orders >= 3 ? f.clicks / f.orders : usualAll, a = acos(f);
    if (!hold && left !== null && left > 45 && f.orders >= 3 && a !== null && a <= target * (guessed ? 0.8 : 1)) add({ key, kind: 'budget', campaign, sku, title: 'Raise the daily budget of ' + campaign, why: `ACOS ${pct(a)}%, ${aim}. Stock lasts ${left} days.`, was: 'as it is', to: '+15%', pct: 15, money: inSales(f.sales) });
    for (const r of report.level === 'campaign' ? [[campaign, '', '', '', '', '', f.clicks, f.clicks, f.spend, f.sales, f.orders]] : rows) {
      const [, grp, tgt, match, term, , , , spend, sales, orders] = r, clicks = r[C], name = term || tgt || (report.level === 'campaign' ? campaign : ''), bidOf = term || tgt ? 'bid of' : 'bids of campaign'; if (!name || !(clicks > 0) || !(spend > 0)) continue;
      const k = ['ad', platform, campaign, id, grp, tgt, term || (tgt ? '' : 'bids'), ...(cpm && match ? [match] : [])].join('|'), cpc = spend / clicks * per, exact = /exact/i.test(match) && (!term || term.toLowerCase() === tgt.toLowerCase()), base = { key: k, campaign, sku, group: grp, target: tgt, term, match };
      if (!(orders > 0)) {
        if (learning || clicks < Math.max(few, usual ? 2 * usual : many)) continue; const waste = clicks >= 3 * (usual || many) && tgt && !/recommend/i.test(tgt), why = `${Math.round(clicks)} ${cpm ? 'views' : 'clicks'}, ${inr(spend)} spent, no order.` + (usual ? ` Usually one order takes ${Math.round(usual)} ${cpm ? 'views' : 'clicks'}.` : '');
        if (term && !exact) add({ ...base, kind: 'block', title: `Block the search "${term}"`, why, was: 'shown', to: 'negative exact', money: spend }); else if (waste) add({ ...base, kind: 'block', title: `Stop the keyword "${name}"`, why, was: 'running', to: 'stopped', money: spend }); else add({ ...base, kind: 'lower', title: `Lower the ${bidOf} "${name}"`, why, was: r2(cpc), to: r2(cpc * (1 - step)), pct: -pct(step), money: spend }); continue;
      }
      const x = spend / inSales(sales), top = inSales(sales) / clicks * per * target; // the highest bid that still keeps the wanted profit = price × conversion × target ACOS
      if (x > target) {
        if (x <= target * slack) continue;
        if (learning || clicks < Math.max(few, usual || 0)) continue; const cut = Math.min(step, 1 - top / cpc); if (cut < 0.03) continue;
        add({ ...base, kind: 'lower', title: `Lower the ${bidOf} "${name}"`, why: `ACOS ${pct(x)}%, ${aim}.`, was: r2(cpc), to: r2(cpc * (1 - cut)), pct: -pct(cut), money: spend - inSales(sales) * target });
      } else if (orders >= 3 && !hold) {
        const to = Math.min(cpc * (1 + Math.min(0.1, step)), top); if (to < cpc * 1.02) continue; const why = `${Math.round(orders)} orders at ACOS ${pct(x)}%, ${aim}.`;
        if (term && !exact) add({ ...base, kind: 'exact', title: `Make "${term}" its own exact keyword`, why, was: 'no own keyword', to: r2(to), money: inSales(sales) }); else if (x <= target * 0.8 && report.level !== 'campaign') add({ ...base, kind: 'raise', title: `Raise the ${bidOf} "${name}"`, why, was: r2(cpc), to: r2(to), pct: pct(to / cpc - 1), money: inSales(sales) });
      }
    }
  }
  // TACOS up while all sales together stand still: the ads only take the place of sales that came anyway.
  if (prev && prev.total > 0 && report.total > 0 && days + daysBetween(prev.from, prev.to) + 1 >= 14) {
    const d0 = daysBetween(prev.from, prev.to) + 1, was = prev.spend / prev.total, now = all.spend / report.total, grow = report.total / days / (prev.total / d0) - 1;
    if (now > was * 1.1 && grow <= 0.02) add({ key: ['ad', platform, 'tacos'].join('|'), kind: 'budget', campaign: 'All campaigns', sku: '', title: `Cut the ad budget on ${platform} by 10%`, why: `TACOS went from ${pct(was)}% to ${pct(now)}%, but total sales did not grow (${pct(grow)}% a day).`, was: 'as it is', to: '-10%', pct: -10, money: all.spend * 0.1 });
  }
  const order = { pause: 0, check: 1, block: 2, lower: 3, budget: 4, exact: 5, raise: 6 }; out.sort((a, b) => order[a.kind] - order[b.kind] || b.money - a.money);
  // Every change is made by hand: of each kind the MOST with the most money in them. The next ones follow when these are decided.
  const seen = {}, list = out.filter(x => (seen[x.kind] = (seen[x.kind] || 0) + 1) <= MOST);
  return { list, rest: out.length - list.length, gaps, note, rough, days, ...all, total: report.total || null };
}

/** The morning list from Production (which has the Planner's figures) and from the POs that the extension read. */
export function morning({ prod, waiting = () => false }) {
  const list = (prod && prod.list) || [], out = [];
  for (const s of list) {
    const make = s.source === 'JAIPUR', key = (make ? 'make|' : 'buy|') + s.sku, days = cover(s);
    if (s.suggest > 0 && !waiting(key)) {
      const have = [['in stock', s.stock], ['being made', (s.inProd || 0) + (s.next || 0)], ['planned', s.planLeft], ['ordered', s.onOrder]].filter(x => x[1] > 0).map(x => x[1] + ' ' + x[0]).join(', ');
      out.push({ key, kind: make ? 'make' : 'buy', sku: s.sku, qty: s.suggest, days, title: (make ? 'Make ' : 'Order ') + s.sku, why: `${s.need} needed in the next 30 days. ${have || 'Nothing in stock or coming'}.` + (days !== null ? ` Stock lasts ${days} days.` : '') });
    }
    (s.late || []).forEach(o => { const key = 'late|' + o.id; if (o.left > 0 && !waiting(key)) out.push({ key, kind: 'late', sku: s.sku, qty: o.left, days: -o.late, title: `Ask ${o.vendor} for ${o.left} × ${s.sku}`, why: `${o.id} was expected on ${dm(o.expected)}, ${o.late} ${o.late === 1 ? 'day' : 'days'} ago.` }); });
  }
  const rank = { late: 0, make: 1, buy: 1 }, d = x => (x.days === null ? 9999 : x.days); return out.sort((a, b) => rank[a.kind] - rank[b.kind] || d(a) - d(b) || b.qty - a.qty);
}
/** What to send in the next 30 days, per platform (from the Planner), and whether our stock is enough. */
export function shipping(prod) {
  const by = {}; ((prod && prod.list) || []).forEach(s => Object.entries(s.ship || {}).forEach(([p, q]) => { if (q > 0) (by[p] ||= []).push({ sku: s.sku, qty: q, stock: s.stock }); }));
  return Object.entries(by).map(([platform, l]) => ({ platform, total: l.reduce((n, x) => n + x.qty, 0), list: l.sort((a, b) => b.qty - a.qty) })).sort((a, b) => b.total - a.total);
}

/* ── Debit notes (from the Shipment Manager: controlNotes_ in shipment-app/Code.gs) ── */
const CHASE = 7, NAME = { blinkit: 'Blinkit', zepto: 'Zepto', swiggy: 'Swiggy' }, up = v => String(v || '').trim().toUpperCase(), rs = n => '₹' + Math.round(n).toLocaleString('en-IN'), pc = n => Math.round(n).toLocaleString('en-IN') + (n === 1 ? ' piece' : ' pieces');
const TICKET = /\bTK[0-9A-Z]{8,}\b|tick\w*(?:\s*(?:raise\w*|id|no|number|is))*[\s:.#=-]*(\d{6,12})\b/gi, BACK = /return|receiv/i;
const daysOf = (now, at) => { const t = Date.parse(String(at).slice(0, 10) + 'T12:00:00+05:30'); return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 864e5)) : null; };
/** What is still open of one debit note. The same sums as on the Debit notes screen (dnDeduction_ in shipment-app/Index.html): first what came back, then what an admin accepted. */
export function openOf(d) {
  const m = new Map(), said = d.notes.filter(n => n.type === 'ACCEPT' || n.type === 'UNACCEPT').pop(), yes = said && said.type === 'ACCEPT' ? said : null;
  for (const l of d.lines) {
    const k = up(l.upc || l.sku); if (!k) continue; const i = m.get(k) || { key: k, sku: l.sku, qty: 0, amount: 0, gross: 0, shipped: l.shipped, grn: l.grn };
    i.qty += l.qty; i.amount += l.amount; i.gross = i.gross === null || l.gross === null ? null : i.gross + l.gross; m.set(k, i);
  }
  const items = [...m.values()].filter(i => i.qty > 0), gst = items.length && items.every(i => i.gross > 0), val = i => (gst ? i.gross : i.amount), sum = items.reduce((n, i) => n + val(i), 0), back = {};
  let ok = null; try { ok = yes && yes.text ? JSON.parse(yes.text) : null; } catch { /* the whole note */ }
  const plain = {}; d.returns.forEach(r => r.lines.forEach(l => { plain[up(l.sku)] = l.sku; back[up(l.sku)] = (back[up(l.sku)] || 0) + l.qty; }));
  const whole = !!yes && (!ok || !items.length); let returned = 0, accepted = 0;
  for (const i of items) {
    const k = up(i.sku); i.back = Math.min(i.qty, back[k] || 0); if (k in back) back[k] -= i.back; i.ok = whole ? i.qty - i.back : Math.min(i.qty - i.back, Math.max(0, Math.floor(Number(ok && ok[i.key]) || 0)));
    i.left = i.qty - i.back - i.ok; i.unit = val(i) / i.qty * (sum > 0 && d.total > 0 ? d.total / sum : 1); returned += i.back * i.unit; accepted += i.ok * i.unit;
  }
  return { items, whole, accepted: whole ? d.total : accepted, open: whole ? 0 : Math.max(0, Math.round((d.total - returned - accepted) * 100) / 100), extra: Object.entries(back).filter(([, q]) => q > 0).map(([sku, qty]) => ({ sku: plain[sku], qty })) };
}
/** All debit notes → what is open, what to do about it (biggest first), what waits, and returns that may be missing in the stock. */
export function debitNotes(data, now = Date.now()) {
  const all = (data && data.list) || [], names = new Set(all.map(d => up(d.dnNo))), ledger = all.filter(d => /ledger/i.test(d.kind)), act = [], wait = [], stock = [], by = {}; let open = 0, n = 0, accepted = [];
  for (const d of all) {
    if (/ledger/i.test(d.kind) || names.has(up(d.dnNo) + '_NEW')) continue; // Swiggy sends a corrected note as "…_NEW": the older one no longer counts
    const o = openOf(d), platform = NAME[d.platform] || d.platform, days = daysOf(now, d.date), own = d.notes.filter(x => x.type === 'NOTE'), words = [...own.map(x => x.text), d.poNote ? d.poNote.text : ''].join(' | '), x = { dn: d.dnNo, po: d.po, platform, days, open: o.open };
    o.extra.forEach(e => stock.push({ ...x, kind: 'wrong', sku: e.sku, qty: e.qty }));
    if (o.accepted > 0 && !d.returns.length && own.some(t => BACK.test(t.text)) && !/inventory/i.test(words)) { accepted.push({ ...x, amount: o.accepted, items: o.items }); }
    if (o.open < 1) continue; open += o.open; n++; by[platform] = (by[platform] || 0) + o.open;
    const over = o.items.filter(i => i.left > 0 && i.unit > 0 && i.shipped !== null && i.grn !== null && i.qty > Math.max(0, i.shipped - i.grn)).map(i => ({ ...i, short: Math.max(0, i.shipped - i.grn) })).map(i => ({ ...i, more: Math.min(i.left, i.qty - i.short) }));
    const tickets = [...new Set([...words.matchAll(TICKET)].map(m => m[1] || m[0]))], last = [...d.notes.map(t => t.at), d.poNote ? d.poNote.at : ''].sort().pop(), quiet = last ? daysOf(now, last) : null, left = o.items.filter(i => i.left > 0).map(i => `${i.left} × ${i.sku}`).join(', ');
    if (over.length) act.push({ ...x, kind: 'dispute', tickets, worth: over.reduce((a, i) => a + i.more * i.unit, 0), why: over.map(i => `${platform} claims ${pc(i.qty)} of ${i.sku}, but its own GRN shows ${i.short ? 'only ' + i.short : 'none'} short`).join('. ') + '.',
      text: `Debit note ${d.dnNo}, PO ${d.po}: ` + over.map(i => `you have debited ${i.qty} units of ${i.sku}. We shipped ${i.shipped} and your GRN shows ${i.grn} received, so ${i.short ? 'only ' + i.short + (i.short === 1 ? ' is' : ' are') : 'none are'} short. Please reverse the debit for ${i.more} units.`).join(' ') + (tickets.length ? ` Ref: ticket ${tickets.join(', ')}.` : '') });
    else if (/return/i.test(d.kind) && !d.po) act.push({ ...x, kind: 'back', why: `${platform} sent these back to us: ${left || 'items not listed'}. Check that they arrived and were counted.` });
    else if (!tickets.length && own.length && /\bnot\s+rec/i.test(own[own.length - 1].text)) act.push({ ...x, kind: 'ticket', why: `${left ? left + '. ' : ''}Last note: “${own[own.length - 1].text}”. No ticket noted.` });
    else if (tickets.length || /return/i.test(words)) { const t = tickets.length ? 'Ticket ' + tickets.join(', ') : 'A return was promised, no ticket noted'; (quiet > CHASE ? act : wait).push({ ...x, kind: quiet > CHASE ? 'chase' : 'wait', tickets, why: `${left ? left + '. ' : ''}${t}. ${quiet > CHASE ? `No news for ${quiet} days: ask again.` : 'Last note ' + (quiet ? quiet + (quiet === 1 ? ' day' : ' days') + ' ago.' : 'today.')}` }); }
    else act.push({ ...x, kind: own.length || d.poNote ? 'ticket' : 'look', why: `${left ? left + '. ' : ''}${own.length ? 'Last note: “' + own[own.length - 1].text + '”. No ticket noted.' : d.poNote ? 'Note: “' + d.poNote.text + '”. No ticket noted.' : 'Nobody has written anything about it yet.'}` });
  }
  // Returned pieces under the wrong note: another note has that SKU, nearly as many, and nothing came back for it.
  stock.forEach(s => { const hit = all.filter(d => d.dnNo !== s.dn && !d.returns.length).flatMap(d => d.lines.filter(l => up(l.sku) === up(s.sku) && Math.abs(l.qty - s.qty) <= Math.max(2, l.qty * 0.05)).map(l => ({ dn: d.dnNo, qty: l.qty })))[0]; s.why = `${pc(s.qty)} of ${s.sku} are recorded as returned here, but this note does not have that SKU.` + (hit ? ` They may belong to ${hit.dn} (${hit.qty} short, nothing returned).` : ''); if (hit) accepted = accepted.filter(a => a.dn !== hit.dn); });
  accepted.sort((a, b) => b.amount - a.amount).forEach(a => stock.push({ ...a, kind: 'missing', why: `Accepted for ${rs(a.amount)}, and a note says it came or comes back, but no return is recorded. Check that the stock was added to Inventory.` }));
  const big = (a, b) => (b.worth || b.open) - (a.worth || a.open), read = Object.values((data && data.readAt) || {}).sort().pop() || '', age = read ? (now - Date.parse(read.replace(' ', 'T') + ':00+05:30')) / 36e5 : null;
  return { open, n, by, act: act.sort(big), wait: wait.sort(big), stock, read, old: age === null || age > 30, ledger: { n: ledger.length, sum: ledger.reduce((a, d) => a + d.total, 0), twice: ledger.filter((d, i) => ledger.findIndex(e => e.total === d.total) !== i).map(d => d.total) } };
}
