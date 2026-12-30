// Runs inside the portal's own page, and only while an update is running.
// It notes the data requests the page makes, so that the same request can be asked again for more rows.
// Sign-in headers stay in this page's memory. They are never returned to the extension, shown or saved.
(() => {
  if (window.__tvl) return;
  const calls = []; let count = 0; // every request has its own number: old ones are dropped
  const noise = /sentry|clarity|google|analytics|newrelic|datadog|faro|jumbo|facebook|hotjar|\.(js|css|svg|png|woff2?|ttf|json)(\?|$)/i;
  // Sign-in, account and settings answers are not needed, so they are not even noted.
  const priv = /token|auth|login|session|\/user|account|permission|subscription|config|waf|survey|\/faq|otp|password/i;
  // The ads pages: "account" or "analytics" in such an address is no reason to skip it. Sign-in addresses are always skipped.
  const secret = /token|auth|login|session|otp|password/i, ads = /campaign|advert|keyword|(^|[-_/.])ads?([-_/.]|$)/i, mine = /(^|\.)(blinkit\.com|grofers\.com|zepto\.co\.in|zeptonow\.com|zeptonow\.net|zepto\.com|instamart\.in|swiggy\.com)$/;
  const skip = url => { if (secret.test(url)) return true; if (!noise.test(url) && !priv.test(url)) return false; try { const u = new URL(url); return !(mine.test(u.hostname) && (ads.test(u.pathname) || /\/sales-analytics\/[a-z-]+$/.test(u.pathname)) && !/\.(js|css|svg|png|woff2?|ttf|json)$/i.test(u.pathname)); } catch { return true; } };
  const abs = u => { try { return new URL(u, location.href).href; } catch { return String(u); } };
  const keep = c => {
    if (skip(c.url)) return;
    try { c.json = typeof c.text === 'string' ? JSON.parse(c.text) : c.text; } catch { return; }
    delete c.text;
    if (!c.json || typeof c.json !== 'object') return;
    c.n = ++count; calls.push(c); if (calls.length > 60) calls.shift();
  };
  // The sales pages of Swiggy and Zepto ask for a table only once it is on the screen. This tab is in the background, where nothing ever is, so "is it on the screen?" is answered with yes on these two pages.
  if (/^(partner\.instamart\.in\/instamart\/sales-insights|brands\.zepto\.co\.in\/vendor\/dashboard\/sales-analytics)/.test(location.hostname + location.pathname) && document.hidden) window.IntersectionObserver = class {
    constructor(f) { this.f = f; this.on = new Set(); } unobserve(e) { this.on.delete(e); } disconnect() { this.on.clear(); } takeRecords() { return []; }
    observe(e) { this.on.add(e); setTimeout(() => { if (!this.on.has(e)) return; const b = e.getBoundingClientRect(); this.f([{ target: e, isIntersecting: true, intersectionRatio: 1, boundingClientRect: b, intersectionRect: b, rootBounds: null, time: performance.now() }], this); }, 50); }
  };
  const F = window.fetch, X = XMLHttpRequest.prototype, open = X.open, send = X.send, setH = X.setRequestHeader;

  window.fetch = async function (input, init) {
    const c = { via: 'fetch', headers: {} };
    try {
      const rq = input instanceof Request ? input : null;
      c.url = abs(rq ? rq.url : input); c.method = String(init?.method || rq?.method || 'GET').toUpperCase();
      c.cred = init?.credentials || rq?.credentials || 'same-origin';
      new Headers(init?.headers || rq?.headers || {}).forEach((v, k) => { c.headers[k] = v; });
      c.body = typeof init?.body === 'string' ? init.body : rq && !init?.body && c.method !== 'GET' ? await rq.clone().text() : '';
    } catch { /* only a note */ }
    const r = await F.apply(this, arguments);
    try { if (!skip(c.url)) { c.status = r.status; r.clone().text().then(t => { c.text = t; keep(c); }, () => {}); } } catch { /* only a note */ }
    return r;
  };
  X.open = function (m, u) { this.__t = { via: 'xhr', method: String(m).toUpperCase(), url: abs(u), headers: {} }; return open.apply(this, arguments); };
  X.setRequestHeader = function (k, v) { if (this.__t) this.__t.headers[k] = v; return setH.apply(this, arguments); };
  X.send = function (b) {
    const c = this.__t;
    if (c) {
      c.body = typeof b === 'string' ? b : ''; c.cred = this.withCredentials ? 'include' : 'same-origin';
      this.addEventListener('load', () => { try { c.status = this.status; c.text = this.responseType === '' || this.responseType === 'text' ? this.responseText : this.responseType === 'json' ? this.response : ''; keep(c); } catch { /* only a note */ } });
    }
    return send.apply(this, arguments);
  };

  // Only these requests can ever be sent from here. All of them only read.
  const RULES = {
    'partner.instamart.in': (m, u) => u.hostname === 'picker.swiggy.com' && m === 'POST' && /\/(search[A-Za-z]*|search\/(rtv|itemInventories)|listPurchaseOrderLines)$/.test(u.pathname),
    'seller.blinkit.com': (m, u) => u.hostname === 'seller.blinkit.com' && (m === 'GET' ? /\/inventories\/(shipment-view|shipment-items-details|shipment-document|v1\/view)$/.test(u.pathname) : m === 'POST' && /\/api\/sales\/(performance\/metrics|products\/performance)$/.test(u.pathname)),
    'brands.blinkit.com': (m, u) => u.hostname === 'brands.blinkit.com' && (m === 'POST' ? /^\/adservice\/v1\/(advertisers\/campaigns|campaigns\/reports\/\d+)$/ : m === 'GET' ? /^\/adservice\/v1\/campaigns\/\d+$/ : /$^/).test(u.pathname),
    'brands.zepto.co.in': (m, u, seen) => (m === 'GET' || (m === 'POST' && (seen || /\/ads-bff\/api\/v1\/brands\/campaigns\/analytics\/metrics\/tabular$/.test(u.pathname)))) && /(^|\.)(zepto\.co\.in|zeptonow\.com|zepto\.com|zeptonow\.net)$/.test(u.hostname) &&
      !/(create|update|delete|remove|save|submit|cancel|raise|accept|reject|approve|upload|request-|login|logout|otp|password|invite|register)/i.test(u.pathname),
  };
  window.__tvl = {
    list: () => calls.map(c => ({ i: c.n, method: c.method, url: c.url, body: c.body || '', status: c.status, json: c.json })),
    async ask(i, url, body) {
      const c = calls.find(x => x.n === i); if (!c) return { error: 'request not found' };
      const u = new URL(url || c.url), seen = u.origin + u.pathname === new URL(c.url).origin + new URL(c.url).pathname, method = seen || (body ?? null) !== null ? c.method : 'GET'; // another address without a question of its own is only looked up
      if (!RULES[location.hostname]?.(method, u, seen)) return { error: 'blocked: not on the read-only list' };
      if (u.origin !== new URL(c.url).origin) return { error: 'blocked: other server' };
      const o = { method, headers: c.headers, credentials: c.cred };
      if (method !== 'GET') o.body = body ?? c.body;
      try {
        const r = await F(u.href, { ...o, signal: AbortSignal.timeout(30000) }), t = await r.text();
        let json = null; try { json = JSON.parse(t); } catch { /* not JSON */ }
        return { status: r.status, json };
      } catch (e) { return { error: String(e?.message || e) }; }
    },
    // Fallback when a page brings its rows in another way: read the table as it is shown.
    table() {
      let best = [];
      document.querySelectorAll('table, [role=table], [role=grid]').forEach(t => {
        const rows = [...t.querySelectorAll('tr, [role=row]')].map(r => [...r.querySelectorAll('th,td,[role=columnheader],[role=cell],[role=gridcell]')].map(c => c.innerText.trim().replace(/\s+/g, ' '))).filter(r => r.length);
        if (rows.length > best.length) best = rows;
      });
      return best;
    },
  };
})();
