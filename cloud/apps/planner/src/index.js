// The Blinkit Planner on Cloudflare. Its rules are blinkit-planner-app/Planner.gs itself (made into code.js during each install).
// Until the switch (tools/move.mjs planner live) a test copy that writes to no Sheet; from then on the Blinkit Sheet follows it.
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
import { play } from '../play.js';
export const { worker, Book } = gasApp({
  name: 'Planner', app: 'planner', code, india: true, formulas: true, other: 'SM/', wide: /^[A-Z][a-z]+ 20\d\d$/, ping: true,
  memoryOnly: /^(maint_(on|img)|usr_|ti_stock|due_ship|loghead_)/, bind: { 'inventory.travalate.workers.dev': 'INVENTORY', 'shipment.travalate.workers.dev': 'SHIPMENT' },
  gate: { pin: ['login'], login: '', weak: /^(1234|0000|1111)$/, active: () => false }, // Planner.gs has its own login; here wrong PINs are also counted per internet connection
  // What the triggers in Apps Script did, India time (dailyTidy only works from 10 AM on, once a day).
  jobs: [{ fn: 'syncFromShipmentManager', at: ['00:35', '03:35', '06:35', '09:35', '12:35', '15:35', '18:35', '21:35'] }, { fn: 'cleanupDeliveredROs', at: ['01:10', '07:10', '13:10', '19:10'] }, { fn: 'dailyTidy', at: '10:05' }],
  // The Blinkit Sheet follows (the month tab with its colours and formulas); the daily upload and the shipments come back from there.
  follow: { from: /^([A-Z][a-z]+ 20\d\d|Formula Sheet|Swiggy Planning\s*|Zepto\s*)$/, own: /^(Planner .+|RO Log)$/, layout: /^[A-Z][a-z]+ 20\d\d$/, every: 10, fresh: { fn: 'getSheetInventory', tab: /^Formula Sheet$/ }, settings: ['FROZEN_TABS', 'MAINTENANCE'], google: ['startMonth', 'addWarehouseBlock', 'applyGroupMove'] },
  play, // rehearsal on a copy of the Sheet
  secretColumns: { 'Planner Users': ['PIN'] }, privateTabs: [],
});
export default worker;
