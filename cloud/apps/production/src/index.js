// The Karigar app (Production) on Cloudflare. Its rules are production-app/Code.gs itself (made into code.js during each install).
// Until the switch (tools/move.mjs production live) a test copy: it changes nothing in the Inventory, the Planner and the PO App.
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
import { people } from '../../../shared/gas/portal.js';
import cat from '../../../shared/rights/production.js';
const yes = v => !/^(false|no|0)$/i.test(v); // as bool_ in Code.gs
/** What the Control Room (apps/control) may ask, functions of Code.gs. */
const CONTROL = { data: { fn: 'controlData_' }, plan: { fn: 'controlPlan_' } };
const every5 = Array.from({ length: 288 }, (_, i) => String(Math.floor(i / 12)).padStart(2, '0') + ':' + String(i % 12 * 5 + 3).padStart(2, '0'));
export const { worker, Book, PortalLink } = gasApp({
  name: 'Production', app: 'production', code, india: true, ping: true,
  rights: { cat, native: { fn: 'rightsNative_' }, who: x => x.w }, // set in Portals: People → Permissions
  /** Signing in from portals.travalate.workers.dev: the login is written as Code.gs writes it. */
  portal: {
    list: E => [...people(E, 'Staff').filter(c => c(0) && yes(c(6))).map(c => ({ id: 'S:' + c(0).toUpperCase(), name: c(1), role: c(4).toUpperCase() === 'SUPER' ? 'Super admin' : 'Staff' })),
      ...people(E, 'Karigars').filter(c => c(0) && yes(c(4))).map(c => ({ id: 'K:' + c(0).toUpperCase(), name: c(1), role: 'Karigar' }))],
    token: (who, token, until) => [JSON.stringify({ w: who.id, x: until }), { local: { prod_token: token, prod_lastId: who.id.slice(2), prod_screens: null }, tab: { prod_lastView: null } }],
    /** The PO App (on Google) has one PIN and no names. This app knows its link and secret, so it asks for the pass. */
    more: { async po(book) {
      const set = Object.fromEntries(people(book.eng, 'Settings').map(c => [c(0), c(1)])), link = set['PO App URL'], secret = set['PO App Secret']; if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(link || '')) throw new Error('The PO App is not connected (Production → Stock & bills → Orders → connect).');
      const a = await book.outside({ url: link, o: { method: 'post', contentType: 'text/plain', payload: JSON.stringify({ secret, action: 'portalPass' }) } }); let r = null; try { r = JSON.parse(a.text); } catch { /* not reachable, or an older PO App: it asks for its PIN */ }
      return { url: r && r.success && r.pass ? link + '?portal=' + encodeURIComponent(r.pass) : link };
    },
    control: book => book.run(c => c[CONTROL.data.fn]()),
    controlPlan(book, b) { if (!book.live) throw new Error('Production is not live here.'); return book.alone(() => book.run(c => c[CONTROL.plan.fn](b.sku, b.qty, b.ref, b.undo === true))); } },
  },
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
