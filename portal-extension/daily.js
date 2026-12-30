// The daily reading for the Control Room. background.js opens this in a background tab when the Control Room says that it is time.
// It only reads (see capture.js), and sends what it read with this browser's own key.
import { blinkitPos, swiggyPos } from './logic.js';
import { deaf, link, listen, SignIn } from './link.js';
import { control } from './home.js';
import { blinkitAds, patterns, readAds } from './ads.js';

/** What is read on each portal. A thing without a reader is not taught yet: its page still has to be looked at once. */
const PLAN = [
  { name: 'Blinkit', read: { pos: blinkitPos }, ads: blinkitAds, adsAt: 'brands.blinkit.com' },
  { name: 'Zepto', read: {} },
  { name: 'Swiggy', read: { pos: swiggyPos } },
], KINDS = ['pos', 'sales', 'stock', 'ads'];

async function portal(p, run, known, lessons) {
  const c = link(p.name, {}, () => {}), part = (kind, state, text, count = 0) => control({ do: 'part', run, portal: p.name, kind, state, text, count });
  let out = null; // signed out: the rest of this portal needs no try
  for (const kind of KINDS) {
    if (kind === 'ads' && (p.ads || lessons.length)) { await ads(p, run, p.ads ? [null] : lessons, part); continue; }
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

/** The ads lists that Pramil showed (ads.js). They have their own tab: Blinkit's ads have their own sign-in. */
async function ads(p, run, lessons, part) {
  const c = link(p.name, {}, () => {}), notes = []; let n = 0, state = 'ok';
  for (const l of lessons) try {
    const r = l ? await readAds(c, l) : await p.ads(c); if (!r.rows.length) throw new Error('No campaigns were found.'); if (r.rows.length > 4000) { r.rows = r.rows.slice(0, 4000); notes.push('Only the 4,000 lines with the highest spend were kept.'); }
    await control({ do: 'ads', run, portal: p.name, ...r }); n += r.rows.length; if (r.note) { notes.push(r.note); if (state === 'ok') state = 'part'; }
  } catch (e) { if (e instanceof SignIn) { state = 'sign'; notes.push('Sign in to ' + (l ? new URL(l.page).hostname : p.adsAt) + ' on this computer.'); } else { if (state === 'ok') state = 'bad'; notes.push((e && e.message) || 'The ads could not be read.'); } }
  c.close(); await part('ads', state, [...new Set(notes)].join(' '), n);
}

try {
  const { run, known, lessons = {} } = await control({ do: 'start', version: chrome.runtime.getManifest().version });
  if (run) { try { await listen('tvld', patterns()); await Promise.allSettled(PLAN.map(p => portal(p, run, known, lessons[p.name] || []))); } finally { await control({ do: 'end', run }).catch(() => {}); } }
} catch (e) { console.error(e); } finally { await deaf('tvld'); chrome.tabs.remove((await chrome.tabs.getCurrent()).id); }
