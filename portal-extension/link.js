// The way into a portal: a background tab, and capture.js inside its page.
import { address, shape } from './logic.js';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export class SignIn extends Error {}
const PAGES = ['https://seller.blinkit.com/*', 'https://brands.zepto.co.in/*', 'https://partner.instamart.in/*'];
/** Puts capture.js into the portals' pages. id: one name for each reader, so one that ends does not stop the other. */
export async function listen(id, more = []) {
  await deaf(id); await chrome.scripting.registerContentScripts([{ id, matches: [...PAGES, ...more], js: ['capture.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false }]);
}
export const deaf = id => chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});

/** The connection to one portal, for reader.js and daily.js. s: where its report goes; say: shows how far it is; id: a tab to use again.
 *  Its own background tab (the one where somebody just signed in, if there is one), and the note-taker inside that page. */
export function link(name, s, say, id = null) {
  const rep = s.report = { portal: name, seen: {}, shapes: {} };
  const inPage = async (func, args = []) => (await chrome.scripting.executeScript({ target: { tabId: id }, world: 'MAIN', func, args }))[0]?.result;
  return {
    say, rest: sleep, close: () => id && chrome.tabs.remove(id).catch(() => {}),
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
    /** Opens a page and waits until f finds what it needs in the table that is shown. */
    async watch(url, f) {
      const path = new URL(url).pathname; if (id && await chrome.tabs.update(id, { url }).catch(() => null)) { /* the same tab */ } else id = (await chrome.tabs.create({ url, active: false })).id;
      let away = 0, last = '', until = Date.now() + 40000;
      while (Date.now() < until) {
        await sleep(1000); const t = await chrome.tabs.get(id).catch(() => null); if (!t) throw new Error('The portal tab was closed.'); if (t.status !== 'complete' || !t.url) continue;
        away = new URL(t.url).pathname.startsWith(path) ? 0 : away + 1; if (away > 6) throw new SignIn(); if (away) continue;
        const x = await inPage(() => window.__tvl.table()).catch(() => null) || [], hit = f(x), now = JSON.stringify(x); if (hit && now === last) return hit; last = now; // the same twice: the page is ready
      }
      throw new Error('The page opened, but its table was not found.');
    },
    ask: (i, url, body) => inPage((i, u, b) => window.__tvl.ask(i, u, b), [i, url, body ?? null]).then(r => r || { error: 'no answer' }, e => ({ error: String(e?.message || e) })),
    table: () => inPage(() => window.__tvl.table()).then(r => r || [], () => []),
  };
}
