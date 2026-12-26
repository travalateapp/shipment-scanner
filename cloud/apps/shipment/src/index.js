// The Shipment Manager on Cloudflare. Its rules are shipment-app/Code.gs itself (made into code.js during each install).
// Until the switch (tools/move.mjs shipment live) a test copy: it writes to no Sheet and changes no stock.
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
const admin = (E, name) => { const t = E.tabs.get('EMPLOYEES'); return !!t && t.rows.slice(1).some(r => String(r[0] || '').trim() === name && String(r[2] || '').trim().toLowerCase() === 'admin' && String(r[3] || 'enabled').trim().toLowerCase() !== 'disabled'); };
export const { worker, Book } = gasApp({
  name: 'Shipment Manager', app: 'shipment', code, india: true, other: 'QC/', wide: /^(PO_POD|DN_PDFS)$/,
  replay: true, // saves first and asks the Inventory afterwards: see runReplay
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
  secretColumns: { EMPLOYEES: ['PIN'] }, privateTabs: ['PO_POD', 'DN_PDFS'],
});
export default worker;
