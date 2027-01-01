// The Blinkit Planner on Cloudflare. Its rules are blinkit-planner-app/Planner.gs itself (made into code.js during each install).
// Until the switch (tools/move.mjs planner live) a test copy that writes to no Sheet; from then on the Blinkit Sheet follows it.
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
import { people } from '../../../shared/gas/portal.js';
import cat from '../../../shared/rights/planner.js';
import { play } from '../play.js';
const CONTROL = { pos: { fn: 'controlPos_' }, po: { fn: 'controlPo_' } }; // written like this, so that build-gas.mjs lets them be called from here
const soon = (p, ms) => Promise.race([p.catch(e => console.error('control, pull: ' + e.message)), new Promise(r => setTimeout(r, ms))]);
export const { worker, Book, PortalLink } = gasApp({
  name: 'Planner', app: 'planner', code, india: true, formulas: true, other: 'SM/', wide: /^[A-Z][a-z]+ 20\d\d$/, ping: true,
  memoryOnly: /^(maint_(on|img)|usr_|ti_stock|due_ship|loghead_)/, bind: { 'inventory.travalate.workers.dev': 'INVENTORY', 'shipment.travalate.workers.dev': 'SHIPMENT' },
  rights: { cat, native: { fn: 'rightsNative_' }, who: x => x.u }, // set in Portals: People → Permissions
  /** Signing in from portals.travalate.workers.dev: the login is written as Code.gs writes it. */
  portal: {
    list: E => people(E, 'Planner Users').filter(c => c(0) && !/^n/i.test(c(4))).map(c => ({ id: c(0), name: c(1) || c(0), role: c(3) || 'Viewer' })),
    token: (who, token, until) => [JSON.stringify({ u: who.id, x: until }), { local: { bp_token: token, bp_user: who.id } }],
    /** For the Control Room (apps/control): which POs are in the Sheet, and entering one. Only our own Workers can ask this. */
    more: {
      controlPos: async book => { await book.turn; return book.run(c => c[CONTROL.pos.fn]()); },
      /** What would happen with each PO. First what was typed in the Sheet by hand meanwhile is fetched. */
      controlCheck: async (book, b) => { await book.turn; if (book.follow && book.follow.on) await soon(book.follow.pull(), 12000); return book.run(c => b.list.map(x => c[CONTROL.po.fn](x, false))); },
      controlAdd: async (book, b) => { if (!book.live) throw new Error('The Planner is only a test copy here.'); await book.turn; return book.run(c => c[CONTROL.po.fn](b.x, true)); },
    },
  },
  gate: { pin: ['login'], login: '', weak: /^(1234|0000|1111)$/, active: () => false }, // Planner.gs has its own login; here wrong PINs are also counted per internet connection
  // What the triggers in Apps Script did, India time (dailyTidy only works from 10 AM on, once a day).
  jobs: [{ fn: 'syncFromShipmentManager', at: ['00:35', '03:35', '06:35', '09:35', '12:35', '15:35', '18:35', '21:35'] }, { fn: 'cleanupDeliveredROs', at: ['01:10', '07:10', '13:10', '19:10'] }, { fn: 'dailyTidy', at: '10:05' }],
  // The Blinkit Sheet follows (the month tab with its colours and formulas); the daily upload and the shipments come back from there.
  follow: { from: /^([A-Z][a-z]+ 20\d\d|Formula Sheet|Swiggy Planning\s*|Zepto\s*)$/, own: /^(Planner .+|RO Log)$/, layout: /^[A-Z][a-z]+ 20\d\d$/, every: 10, fresh: { fn: 'getSheetInventory', tab: /^Formula Sheet$/ }, settings: ['FROZEN_TABS', 'MAINTENANCE'], google: ['startMonth', 'addWarehouseBlock', 'applyGroupMove'] },
  play, // rehearsal on a copy of the Sheet
  secretColumns: { 'Planner Users': ['PIN'] }, privateTabs: [],
});
export default worker;
