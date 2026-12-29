// Reads the portals for the Shipment Manager (background.js opens this in a tab). It asks only for lists and documents; see capture.js.
import { swiggy, blinkit, zepto, compare, payload, knownNotes } from './logic.js';
import { link, listen, SignIn, sleep } from './link.js';
import { readNote, pagesOf } from './dnpdf.js';

const PORTALS = [
  { name: 'Blinkit', run: blinkit },
  { name: 'Zepto', run: zepto },
  { name: 'Swiggy', run: swiggy },
];
const { job } = await chrome.storage.session.get('job'); await chrome.storage.session.remove('job');
const tracker = job?.tracker || null, S = {};
/** To the page that asked. If that page is gone, there is nobody to read for. */
const send = m => chrome.tabs.sendMessage(job.tab, { to: 'tsm', run: job.run, ...m }, { frameId: 0 }).catch(() => close_());
const tell = n => { const { state, text, res, tab } = S[n]; send({ what: 'state', portal: n, s: { state, text, tab, notes: res?.notes || [], grns: res?.grns.length || 0, dns: res?.dns.length || 0 } }); };
async function close_() { await chrome.scripting.unregisterContentScripts({ ids: ['tvl'] }).catch(() => {}); chrome.tabs.remove((await chrome.tabs.getCurrent()).id); }
let pdfjs = null;
/** A Blinkit debit note PDF as numbers. The link comes from Blinkit and works for a short time. */
async function note(url) {
  if (!/(^|\.)amazonaws\.com$/.test(new URL(url).hostname)) return null;
  if (!pdfjs) { pdfjs = await import('./pdf/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdf/pdf.worker.min.mjs'); }
  const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30000) }); if (!r.ok) return null;
  return readNote(await pagesOf(pdfjs, new Uint8Array(await r.arrayBuffer())));
}

async function one(p) {
  const s = S[p.name] = { state: 'run', text: 'Opening the portal', report: {} }; tell(p.name);
  const t0 = Date.now(), c = Object.assign(link(p.name, s, t => { s.text = t; tell(p.name); }, job.reuse[p.name]), { note, rest: sleep, known: knownNotes(tracker), poItems: tracker?.zeptoPo }), secs = () => Math.round((Date.now() - t0) / 1000);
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
    await listen('tvl');
    await Promise.all(list.map(one));
  } finally {
    clearInterval(beat); const at = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 16).replace('T', ' ');
    await send({ what: 'done', data: Object.fromEntries(list.filter(p => S[p.name]?.res).map(p => [p.name, payload([S[p.name].res], at)])), report: { version: chrome.runtime.getManifest().version, portals: list.map(p => S[p.name]?.report) } });
    close_();
  }
}
