import { ADMIN } from './engine.js';
const SEE = 'today.v|plan.e|orders.v|stock.v|set.e', PO = 'plan.e|orders.e';
export default {
  parts: [
    { id: 'today', name: 'Today', what: 'What has to be done today', lv: 'v' },
    { id: 'plan', name: 'Plan', what: 'Plan Blinkit, Swiggy and Zepto, and make ROs', lv: 'e' },
    { id: 'orders', name: 'Orders', what: 'ROs and POs, calendar. Edit: dates, quantities, upload POs, move an RO', lv: 've' },
    { id: 'stock', name: 'Stock', what: 'Stock at the warehouses, and what to make', lv: 'v' },
    { id: 'set', name: 'Settings', what: 'Days to cover, items, new month, connections. Not logins', lv: 'e' },
  ],
  need: {
    maintStatus: '', maintImage: '', publicInfo: '', login: '', logout: '', changePin: '', getBoot: '', tidyIfDue: '', setMaintenance: ADMIN, listUsers: ADMIN, saveUser: ADMIN, resetUserPin: ADMIN,
    getDashboard: SEE, listROs: SEE, getTiStock: SEE, getQc: SEE, dueCheck: SEE, poBalance: SEE, syncShipments: a => (a[1] ? 'set.e' : SEE), saveProdProjection: SEE, getSheetInventory: 'plan.e|stock.v',
    saveSnapshot: 'plan.e', saveQcSnapshot: 'plan.e', getQcSales: 'plan.e', saveQcSkus: 'plan.e|set.e', createROs: 'plan.e|orders.e', orderWarehouseBlocks: 'plan.e|set.e', syncMonthTabs: 'plan.e|orders.e|set.e', tidyPending: PO + '|set.e',
    updateROLine: 'orders.e', updateBatch: 'orders.e', moveRo: 'orders.e', importPdfRO: PO, importQcPo: PO, poToShipmentManager: PO, setDispatchDates: PO, dummyRoInvoice: PO, removeQcPo: PO, setQcDates: PO, setQcPlan: PO, saveManualPlan: PO, updateManualPlan: PO, deleteManualPlan: PO,
    saveSettings: 'set.e', saveSkus: 'set.e', startMonth: 'set.e', addWarehouseBlock: 'set.e', groupsFromMonthTab: 'set.e', previewGroupMove: 'set.e', applyGroupMove: 'set.e', compactMonthTabs: 'set.e', getTiLink: 'set.e', saveTiLink: 'set.e', getShipLink: 'set.e', saveShipLink: 'set.e', getSmApi: 'set.e', saveSmApi: 'set.e',
  },
  from: n => (/admin/i.test(n.role) ? { full: true } : n.role === 'Planner' ? { today: 1, plan: 2, orders: 2, stock: 1 } : { today: 1, orders: 1, stock: 1 }),
  to: r => ({ role: r.set ? 'Admin' : r.plan || r.orders === 2 ? 'Planner' : 'Viewer', perms: [] }), full: { role: 'Admin', perms: [] },
  change: { saveUser: a => [a[1] && a[1].id, a[1] && a[1].role] }, moved: {},
};
