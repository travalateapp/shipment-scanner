// The Blinkit Planner on Cloudflare. Its rules are blinkit-planner-app/Planner.gs itself (made into code.js during each install).
// A TEST COPY: it works on copies of the Blinkit Sheet and of the Shipment Manager's Sheet and writes to neither.
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
import { play } from '../play.js';
export const { worker, Book } = gasApp({
  name: 'Planner', app: 'planner', code, india: true, formulas: true, other: 'SM/', wide: /^[A-Z][a-z]+ 20\d\d$/, ping: true,
  memoryOnly: /^(maint_(on|img)|usr_|ti_stock|due_ship|loghead_)/, bind: { 'inventory.travalate.workers.dev': 'INVENTORY' },
  gate: { pin: ['login'], login: '', weak: /^(1234|0000|1111)$/, active: () => false }, // Planner.gs has its own login; here wrong PINs are also counted per internet connection
  // The Blinkit Sheet follows (the month tab with its colours and formulas); the daily upload and the shipments come back from there.
  follow: { from: /^([A-Z][a-z]+ 20\d\d|Formula Sheet|Swiggy Planning\s*|Zepto\s*)$/, own: /^(Planner .+|RO Log)$/, layout: /^[A-Z][a-z]+ 20\d\d$/, every: 10, google: ['startMonth', 'addWarehouseBlock', 'applyGroupMove'] },
  play, // rehearsal on a copy of the Sheet
  secretColumns: { 'Planner Users': ['PIN'] }, privateTabs: [],
});
export default worker;
