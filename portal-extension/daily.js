// The daily reading for the Control Room. background.js opens this in a background tab when the Control Room says that it is time.
// It only reads (see capture.js), and sends what it read with this browser's own key.
import { blinkitPos, swiggyPos } from './logic.js';
import { deaf, link, listen, SignIn } from './link.js';
import { control } from './home.js';
import { blinkitSales, blinkitStock, swiggySales, swiggyStock, zeptoPos, zeptoSales, zeptoStock } from './figures.js';
import { blinkitAds, swiggyAds, zeptoAds } from './ads.js';

/** What is read on each portal. A thing without a reader shows "Not possible yet". */
const PLAN = [
  { name: 'Blinkit', read: { pos: blinkitPos, sales: blinkitSales, stock: blinkitStock }, ads: blinkitAds, adsAt: 'brands.blinkit.com' },
  { name: 'Zepto', read: { pos: zeptoPos, sales: zeptoSales, stock: zeptoStock }, ads: zeptoAds, adsAt: 'brands.zepto.co.in' },
  { name: 'Swiggy', read: { pos: swiggyPos, sales: swiggySales, stock: swiggyStock }, ads: swiggyAds, adsAt: 'partner.instamart.in' },
], KINDS = ['pos', 'sales', 'stock', 'ads'];

async function portal(p, run, known) {
  const c = link(p.name, {}, () => {}), part = (kind, state, text, count = 0) => control({ do: 'part', run, portal: p.name, kind, state, text, count });
  let out = null; // signed out: the rest of this portal needs no try
  for (const kind of KINDS) {
    if (kind === 'ads') { await ads(p, run, part); continue; }
    if (!p.read[kind]) { await part(kind, 'todo', ''); continue; }
    if (out) { await part(kind, 'sign', out); continue; }
    try {
      const r = await p.read[kind](c, new Set(known[p.name] || []));
      if (r.ids?.length) await control({ do: 'ids', run, portal: p.name, rows: r.ids.slice(0, 2000) });
      if (kind === 'pos') for (let i = 0; i < r.rows.length; i += 200) await control({ do: kind, run, portal: p.name, rows: r.rows.slice(i, i + 200) });
      else await control({ do: kind, run, portal: p.name, rows: r.rows.slice(0, 2000), days: r.days || [], payouts: r.payouts || [] });
      await part(kind, r.partial || (kind !== 'pos' && r.notes.length) ? 'part' : 'ok', r.notes.join(' '), r.rows.length);
    } catch (e) {
      if (e instanceof SignIn) await part(kind, 'sign', out = 'Sign in to ' + p.name + ' on this computer.');
      else await part(kind, 'bad', (e && e.message) || 'Could not be read.');
    }
  }
  c.close();
}

/** The ads have their own tab: Blinkit's ads have their own sign-in. */
async function ads(p, run, part) {
  const c = link(p.name, {}, () => {});
  try {
    const r = await p.ads(c), notes = [r.note]; if (!r.rows.length) { await part('ads', 'ok', 'No ads cost anything in the last 14 days.'); return; } if (r.rows.length > 4000) { r.rows = r.rows.slice(0, 4000); notes.push('Only the 4,000 lines with the highest spend were kept.'); }
    await control({ do: 'ads', run, portal: p.name, ...r }); const text = notes.filter(Boolean).join(' '); await part('ads', text ? 'part' : 'ok', text, r.rows.length);
  } catch (e) { if (e instanceof SignIn) await part('ads', 'sign', 'Sign in to ' + p.adsAt + ' on this computer.'); else await part('ads', 'bad', (e && e.message) || 'The ads could not be read.'); } finally { c.close(); }
}

try {
  const { run, known } = await control({ do: 'start', version: chrome.runtime.getManifest().version });
  if (run) { try { await listen('tvld'); await Promise.allSettled(PLAN.map(p => portal(p, run, known))); } finally { await control({ do: 'end', run }).catch(() => {}); } }
} catch (e) { console.error(e); } finally { await deaf('tvld'); chrome.tabs.remove((await chrome.tabs.getCurrent()).id); }
