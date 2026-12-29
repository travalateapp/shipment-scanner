// The daily reading for the Control Room. background.js opens this in a background tab when the Control Room says that it is time.
// It only reads (see capture.js), and sends what it read with this browser's own key.
import { blinkitPos, swiggyPos } from './logic.js';
import { deaf, link, listen, SignIn } from './link.js';
import { control } from './home.js';

/** What is read on each portal. A thing without a reader is not taught yet: its page still has to be looked at once. */
const PLAN = [
  { name: 'Blinkit', read: { pos: blinkitPos } },
  { name: 'Zepto', read: {} },
  { name: 'Swiggy', read: { pos: swiggyPos } },
], KINDS = ['pos', 'sales', 'stock', 'ads'];

async function portal(p, run, known) {
  const c = link(p.name, {}, () => {}), part = (kind, state, text, count = 0) => control({ do: 'part', run, portal: p.name, kind, state, text, count });
  let out = null; // signed out: the rest of this portal needs no try
  for (const kind of KINDS) {
    if (!p.read[kind]) { await part(kind, 'todo', ''); continue; }
    if (out) { await part(kind, 'sign', out); continue; }
    try {
      const r = await p.read[kind](c, new Set(known[p.name] || []));
      for (let i = 0; i < r.rows.length; i += 200) await control({ do: kind, run, portal: p.name, rows: r.rows.slice(i, i + 200) });
      await part(kind, r.partial ? 'part' : 'ok', r.notes.join(' '), r.rows.length);
    } catch (e) {
      if (e instanceof SignIn) await part(kind, 'sign', out = 'Sign in to ' + p.name + ' on this computer.');
      else await part(kind, 'bad', (e && e.message) || 'Could not be read.');
    }
  }
  c.close();
}

try {
  const { run, known } = await control({ do: 'start', version: chrome.runtime.getManifest().version });
  if (run) { try { await listen('tvld'); await Promise.allSettled(PLAN.map(p => portal(p, run, known))); } finally { await control({ do: 'end', run }).catch(() => {}); } }
} catch (e) { console.error(e); } finally { await deaf('tvld'); chrome.tabs.remove((await chrome.tabs.getCurrent()).id); }
