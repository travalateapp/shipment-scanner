// The Karigar app (Production) on Cloudflare. Its rules are production-app/Code.gs itself (made into code.js during each install).
// Until the switch (tools/move.mjs production live) a test copy: it changes nothing in the Inventory, the Planner and the PO App.
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
const every5 = Array.from({ length: 288 }, (_, i) => String(Math.floor(i / 12)).padStart(2, '0') + ':' + String(i % 12 * 5 + 3).padStart(2, '0'));
export const { worker, Book } = gasApp({
  name: 'Production', app: 'production', code, india: true, ping: true,
  // Code.gs keeps a copy of every tab for speed. Here the tabs are in memory anyway: these copies are never saved.
  memoryOnly: /^(d\||ver\||maint_(on|img)|pl_proj|inv_skus|inv_old)/,
  replay: true, // saves first and asks the other apps afterwards: see runReplay. Everything it sends there can come twice without harm (batch, bill, repair and PO numbers go along).
  bind: { 'inventory.travalate.workers.dev': 'INVENTORY' },
  testCopy(url, o) {
    if (!o.payload) return null; let a = ''; try { a = JSON.parse(o.payload).action; } catch { /* not a question */ }
    if (/^(get[A-Z]|vendorInfo$|poStatus$|vendorPOs$|poForm$|previewPO$|productionProjection$)/.test(a)) return null; // only looks something up
    return a === 'createPO' ? { success: true, poNumber: 'TEST', fileName: 'TEST.pdf', pdfBase64: '', company: '', whatsapp: '' } : a === 'addSku' ? { success: true, sku: JSON.parse(o.payload).sku } : { success: true, applied: [], skipped: [] };
  },
  // Not one after the other: what only looks something up, and what waits for the PO App or the Planner (seconds, on Google).
  reads: /^(maintStatus|maintImage|publicInfo|getHome|my(Work|Payslip|Advances)|adminDashboard|alertList|storeView|countQueue|batch(List|Detail|Photo)|moveList|materialBalance|orderList|machineView|karigarLedger|cuttingView|materialRoom|projectionView|projectionSkus|inventorySkus|fgSkuList|fgBillsOn|repairView|countedJobs|payroll|payslip|advances|karigarList|rateList|itemList|materialList|staffList|changeLog|vendorReport|materialSuggest|vendorPos|poFormData|poPreview|poApp(Prefill|Pdf|Share|Sync))$/,
  jobs: [{ fn: 'syncInventory', at: every5 }], jobsFree: true, most: 40, // what is left waits for the next run
  /** Photos of the counts that still are in Google Drive. */
  wanted(E) { const t = E.tabs.get('Batches'); return t ? [...new Set(t.rows.slice(1).map(r => String(r[8] || '').trim()).filter(x => /^[\w-]{20,}$/.test(x)))] : []; },
  secretColumns: { Karigars: ['PIN'], Staff: ['PIN'], Settings: ['Value'] }, privateTabs: [],
});
export default worker;
