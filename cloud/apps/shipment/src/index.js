// The Shipment Manager on Cloudflare. Its rules are shipment-app/Code.gs itself (made into code.js during each install).
// Until the switch (tools/move.mjs shipment live) a test copy: it writes to no Sheet and changes no stock. From then on its Sheet follows it: the Planner reads there.
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
import { people } from '../../../shared/gas/portal.js';
import cat from '../../../shared/rights/shipment.js';
import { play } from '../play.js';
const admin = (E, name) => { const t = E.tabs.get('EMPLOYEES'); return !!t && t.rows.slice(1).some(r => String(r[0] || '').trim() === name && String(r[2] || '').trim().toLowerCase() === 'admin' && String(r[3] || 'enabled').trim().toLowerCase() !== 'disabled'); };
const SKUS = { fn: 'getSkuData' }, NOTES = { fn: 'controlNotes_' }; // written like this, so that build-gas.mjs lets it be called from here
export const { worker, Book, PortalLink } = gasApp({
  name: 'Shipment Manager', app: 'shipment', code, india: true, other: 'QC/', wide: /^(PO_POD|DN_PDFS)$/,
  replay: true, // saves first and asks the Inventory afterwards: see runReplay
  rights: { cat, native: { fn: 'rightsNative_' } }, // set in Portals: People → Permissions
  /** Signing in from portals.travalate.workers.dev: the login is written as Code.gs writes it. */
  portal: {
    list: E => people(E, 'EMPLOYEES').filter(c => c(0) && (c(3) || 'enabled').toLowerCase() !== 'disabled').map(c => ({ id: c(0), name: c(0), role: c(2).toLowerCase() === 'admin' ? 'Admin' : 'Employee' })),
    pass: (who, pass) => ({ local: { sm_pass: pass }, tab: { tsm_session_v1: JSON.stringify({ success: true, name: who.name }), tsm_last_activity_v1: null } }), // the page then asks the server for the rights
    /** For the Control Room (apps/control): which number each portal has for our SKU, and its GST %. Only our own Workers can ask this. */
    more: { skuCodes: async book => ({ list: [].concat(await book.run(c => c[SKUS.fn]())).map(x => { const n = (...v) => [...new Set(v.map(y => String(y || '').trim()).filter(Boolean))]; return { sku: x.inventorySku || x.sku, tax: x.tax > 0 && x.tax <= 40 ? x.tax : null, Blinkit: n(x.blinkitItemId, x.blinkit), Zepto: n(x.zeptoItemId, x.zepto), Swiggy: n(x.swiggyItemId, x.swiggy) }; }).filter(x => x.sku) }),
      /** Every debit note with what is known about it, also for the Control Room. Its rules are in apps/control/public/rules.js. */
      debitNotes: book => book.run(c => c[NOTES.fn]()) },
  },
  memoryOnly: /^(maint_(on|img)|QC_PORTAL_V1)/, bind: { 'inventory.travalate.workers.dev': 'INVENTORY' },
  // Until the switch no stock may change: anything but a question to the Inventory is answered here.
  testCopy(url, o) { if (!o.payload || new URL(url).hostname !== 'inventory.travalate.workers.dev') return null; let a = ''; try { a = JSON.parse(o.payload).action; } catch { /* not a question */ } return /^get[A-Z]/.test(a) ? null : { success: true, applied: [], skipped: [] }; },
  // These only look something up; everything else is done one after the other.
  reads: /^(get(?!DnPdf$)|parse|maint(Status|Image|Unlock)$|signQzRequest$|generateSkuLabelTspl$|redownloadRoInvoice$|checkPod$)/,
  gate: {
    open: ['maintStatus', 'maintImage', 'maintUnlock', 'getEmployees', 'loginEmployee'],
    pin: ['maintUnlock', 'loginEmployee', 'updateOwnProfile'], login: 'loginEmployee', weak: /^(1234|0000|1111)$/,
    active(E, name) { const t = E.tabs.get('EMPLOYEES'); return !!t && t.rows.slice(1).some(r => String(r[0] || '').trim() === name && String(r[3] || 'enabled').trim().toLowerCase() !== 'disabled'); },
    // On Google the login screen was given everybody's PIN. Here only a signed-in admin sees them (Admin → Employees).
    answer(E, who, fn, r) { return fn === 'getEmployees' && Array.isArray(r) && !admin(E, who) ? r.map(({ pin, ...x }) => ({ ...x, pin: '' })) : r; },
  },
  jobs: [{ fn: 'archiveQcDnPdfs', at: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':25') }],
  gets: { archiveDnPdfs: { every: 5 } }, most: 25, // the daily portal scrape opens ?archiveDnPdfs=1 after it has written the QC Sheet
  // Every tab of the app goes to the Sheet. SKU_MASTER is also filled in there by hand: such changes come back. The QC Sheet is fetched every 10 minutes while the app is used.
  follow: { from: /^SKU_MASTER$/, own: /^(SKU_MASTER|EMPLOYEES|SHIPMENT_LOG|SHIPMENTS|BLINKIT_WAREHOUSES|RO_SETTINGS|RO_INVOICES|CANCELLED_INVOICE_NUMBERS|BLINKIT_PO|ZEPTO_PO|SWIGGY_PO|PO_POD|POD_LOG|DN_PDFS|DN_NOTES|DN_RETURNS|PO_NOTES)$/, rows: /^DN_PDFS$/, every: 10, settings: [], google: [], portal: 'savePortalData' /* PortalSave.gs */ },
  play, // rehearsal on a copy of the Sheet
  secretColumns: { EMPLOYEES: ['PIN'] }, privateTabs: ['PO_POD', 'DN_PDFS'],
});
export default worker;
