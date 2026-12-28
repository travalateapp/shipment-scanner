// Reads the portals for the Shipment Manager (background.js opens this in a tab). It asks only for lists and documents; see capture.js.
import { swiggy, blinkit, zepto, compare, shape, address, payload, knownNotes } from './logic.js';
import { readNote, pagesOf } from './dnpdf.js';

const PORTALS = [
  { name: 'Blinkit', run: blinkit, match: 'https://seller.blinkit.com/*' },
  { name: 'Zepto', run: zepto, match: 'https://brands.zepto.co.in/*' },
  { name: 'Swiggy', run: swiggy, match: 'https://partner.instamart.in/*' },
];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const { job } = await chrome.storage.session.get('job'); await chrome.storage.session.remove('job');
const tracker = job?.tracker || null, S = {};
/** To the page that asked. If that page is gone, there is nobody to read for. */
const send = m => chrome.tabs.sendMessage(job.tab, { to: 'tsm', run: job.run, ...m }, { frameId: 0 }).catch(() => close_());
const tell = n => { const { state, text, res, tab } = S[n]; send({ what: 'state', portal: n, s: { state, text, tab, notes: res?.notes || [], grns: res?.grns.length || 0, dns: res?.dns.length || 0 } }); };
async function close_() { await chrome.scripting.unregisterContentScripts({ ids: ['tvl'] }).catch(() => {}); chrome.tabs.remove((await chrome.tabs.getCurrent()).id); }
class SignIn extends Error {}
let pdfjs = null;
/** A Blinkit debit note PDF as numbers. The link comes from Blinkit and works for a short time. */
async function note(url) {
  if (!/(^|\.)amazonaws\.com$/.test(new URL(url).hostname)) return null;
  if (!pdfjs) { pdfjs = await import('./pdf/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdf/pdf.worker.min.mjs'); }
  const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30000) }); if (!r.ok) return null;
  return readNote(await pagesOf(pdfjs, new Uint8Array(await r.arrayBuffer())));
}

/** The connection to one portal: its own background tab (the one where somebody just signed in, if there is one), and the note-taker inside that page. */
function link(p, s) {
  let id = job.reuse[p.name] || null; const rep = s.report = { portal: p.name, seen: {}, shapes: {} };
  const inPage = async (func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: id }, world: 'MAIN', func, args }))[0]?.result;
  return {
    note, rest: sleep, known: knownNotes(tracker), poItems: tracker?.zeptoPo,
    say: t => { s.text = t; tell(p.name); }, close: () => id && chrome.tabs.remove(id).catch(() => {}),
    tab: () => id,
    async wait(url, ok, optional) {
      const path = new URL(url).pathname;
      if (id && await chrome.tabs.update(id, { url }).catch(() => null)) { /* the same tab */ } else id = (await chrome.tabs.create({ url, active: false })).id;
      let away = 0; const until = Date.now() + 40000;
      await sleep(800);
      while (Date.now() < until) {
        const t = await chrome.tabs.get(id).catch(() => null); if (!t) throw new Error('The portal tab was closed.');
        if (t.status === 'complete' && t.url) {
          const same = new URL(t.url).pathname.startsWith(path);
          away = same ? 0 : away + 1; if (away > 6) throw new SignIn();
          if (same) {
            const calls = await inPage(() => window.__tvl ? window.__tvl.list() : []).catch(() => []) || [];
            calls.forEach(c => { try { rep.seen[address(c)] = c.status; } catch { /* report only */ } });
            const hit = calls.find(c => { try { return c.status === 200 && ok(c); } catch { return false; } });
            if (hit) { rep.shapes[address(hit)] ||= shape(hit.json); return hit; }
            if (calls.length && calls.every(c => c.status === 401)) throw new SignIn();
          }
        }
        await sleep(700);
      }
      if (optional) return null;
      throw new Error('The page opened, but its list was not found.');
    },
    ask: (i, url, body) => inPage((i, u, b) => window.__tvl.ask(i, u, b), [i, url, body ?? null]).then(r => r || { error: 'no answer' }, e => ({ error: String(e?.message || e) })),
    table: () => inPage(() => window.__tvl.table()).then(r => r || [], () => []),
  };
}

async function one(p) {
  const s = S[p.name] = { state: 'run', text: 'Opening the portal', report: {} }; tell(p.name);
  const t0 = Date.now(), c = link(p, s), secs = () => Math.round((Date.now() - t0) / 1000);
  try {
    const r = compare(Object.assign(await p.run(c), { portal: p.name }), tracker); s.res = r; s.state = r.partial ? 'part' : 'ok';
    s.text = `Done in ${secs()} s`; c.close();
  } catch (e) {
    if (e instanceof SignIn) { s.state = 'sign'; s.text = 'Sign in needed'; s.tab = c.tab(); }
    else { s.state = 'bad'; s.text = e.message || 'Could not be read'; c.close(); }
  }
  Object.assign(s.report, { state: s.state, text: s.text, seconds: secs(), grns: s.res?.grns.length, debitNotes: s.res?.dns.length, lines: s.res?.lines.length, dnLines: s.res?.dnLines.length, itemsReadFor: s.res?.full.length, notes: s.res?.notes, check: s.res?.check, about: s.res?.about });
  tell(p.name);
}

if (!job) close_();
else {
  const beat = setInterval(() => send({ what: 'alive' }), 10000), list = PORTALS.filter(p => job.only.includes(p.name));
  try {
    await chrome.scripting.unregisterContentScripts({ ids: ['tvl'] }).catch(() => {});
    await chrome.scripting.registerContentScripts([{ id: 'tvl', matches: PORTALS.map(p => p.match), js: ['capture.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false }]);
    await Promise.all(list.map(one));
  } finally {
    clearInterval(beat); const at = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 16).replace('T', ' ');
    await send({ what: 'done', data: Object.fromEntries(list.filter(p => S[p.name]?.res).map(p => [p.name, payload([S[p.name].res], at)])), report: { version: chrome.runtime.getManifest().version, portals: list.map(p => S[p.name]?.report) } });
    close_();
  }
}
