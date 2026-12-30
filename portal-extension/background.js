// The Shipment Manager's button starts a reader (reader.html) in a tab beside it; the reader reports back to that page and closes itself.
// The Control Room (control.travalate.workers.dev) says when the daily reading is due; daily.html does it in a background tab.
import { control, CONTROL } from './home.js';
import { HOSTS, START, look as listsIn, patterns } from './ads.js';
import { deaf, listen } from './link.js';
import { address, lists, shape } from './logic.js';
const HOME = 'https://shipment.travalate.workers.dev/', PORTALS = /^https:\/\/(partner\.instamart\.in|seller\.blinkit\.com|brands\.zepto\.co\.in)\//;
const page = async name => { const url = chrome.runtime.getURL(name); return { url, open: await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] }) }; };
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: HOME }));
chrome.runtime.onMessage.addListener((m, from, answer) => {
  if (!m || m.to !== 'bg' || !from.tab || from.frameId !== 0) return;
  const job = from.origin === new URL(HOME).origin ? act(m.msg || {}, from.tab).then(() => true) : from.origin === CONTROL && m.msg?.do === 'control' ? forControl(m.msg) : null; if (!job) return;
  job.then(answer, e => { console.error(e); answer(false); }); return true;
});
async function act(m, tab) {
  if (m.do === 'show') { const t = await chrome.tabs.get(Number(m.tab)); if (!PORTALS.test(t.url || '')) return; await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); }
  if (m.do === 'start') {
    const { url, open } = await page('reader.html');
    if (open.length) await chrome.tabs.remove(open.map(c => c.tabId)).catch(() => {});
    await chrome.storage.session.set({ job: { tab: tab.id, run: m.run, only: m.only, reuse: m.reuse || {}, tracker: m.tracker } });
    await chrome.tabs.create({ url, active: false, index: tab.index + 1, windowId: tab.windowId });
  }
}

/* ── The daily reading ── */
/** From the Control Room's page: which computer this is, the key for it, "forget it", "look now". */
async function forControl({ what, id, key, portal }) {
  if (what === 'teach' && HOSTS[portal]) { await listen('teach', patterns()); await chrome.tabs.create({ url: START[portal], active: true }); return {}; }
  if (what === 'found' && HOSTS[portal]) return found(portal);
  if (what === 'taught') { await deaf('teach'); return {}; }
  if (what === 'connect' && /^[0-9a-f]{64}$/.test(key) && /^[0-9a-f]{12}$/.test(id)) { await chrome.storage.local.set({ control: { id, key } }); await timer(); ask(); }
  if (what === 'forget' && (await chrome.storage.local.get('control')).control?.id === id) await chrome.storage.local.remove('control');
  if (what === 'look') await ask();
  return { id: (await chrome.storage.local.get('control')).control?.id || '' };
}
/** What the open pages of this portal show: every list of campaigns or keywords, with its figures. Only looking, nothing is asked. */
async function found(portal) {
  const tabs = await chrome.tabs.query({ url: patterns(portal) }), out = [], saw = [];
  for (const t of tabs) try {
    const r = (await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: () => ({ frames: [...document.querySelectorAll('iframe')].map(f => { try { return new URL(f.src).host; } catch { return ''; } }).filter(Boolean), ...(window.__tvl ? { calls: window.__tvl.list(), table: window.__tvl.table() } : {}) }) }))[0]?.result; if (r?.calls) out.push(...listsIn(t.url, r.calls, r.table));
    // For Claude, when nothing was found: addresses and names of fields, never the figures or the names of campaigns.
    const u = new URL(t.url); saw.push({ page: u.host + u.pathname.replace(/\d{5,}/g, '#'), ready: !!r?.calls, frames: r?.frames || [], headings: (r?.table?.[0] || []).slice(0, 40).map(x => x.slice(0, 40).replace(/\d/g, '9')), tableRows: Math.max(0, (r?.table || []).length - 1), requests: r?.calls ? r.calls.slice(-40).map(c => ({ to: address(c), status: c.status, lists: lists(c.json).slice(0, 4).map(l => ({ path: l.path, rows: l.rows.length, first: shape(l.rows[0]) })) })) : [] });
  } catch (e) { console.warn('teach: ' + e.message); }
  return { found: out.slice(0, 6), open: tabs.length, saw: out.length ? '' : JSON.stringify({ portal, version: chrome.runtime.getManifest().version, saw }).slice(0, 60000) };
}
/** Every 15 minutes: is it time? The Control Room decides, so the timer is switched on and off there, from any phone. */
let asking = null;
const ask = () => asking ||= look().catch(e => console.warn('Control Room: ' + e.message)).finally(() => { asking = null; });
async function look() {
  if (!(await chrome.storage.local.get('control')).control) return;
  const r = await control({ do: 'hello', version: chrome.runtime.getManifest().version }); if (!r.due) return;
  const d = await page('daily.html'); if (d.open.length || (await page('reader.html')).open.length) return; // somebody is reading by hand: next time
  const win = (await chrome.windows.getAll({ windowTypes: ['normal'] })).filter(w => !w.incognito);
  if (win.length) await chrome.tabs.create({ url: d.url, active: false, windowId: win[0].id }); else await chrome.windows.create({ url: d.url, focused: false });
}
const timer = async () => { if (!(await chrome.alarms.get('daily'))) await chrome.alarms.create('daily', { delayInMinutes: 1, periodInMinutes: 15 }); };
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'daily') return ask(); });
chrome.runtime.onInstalled.addListener(timer); chrome.runtime.onStartup.addListener(timer);
