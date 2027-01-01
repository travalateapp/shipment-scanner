import { ADMIN, may } from './engine.js';
const SEE = 'pack.e|ships.v|dn.v|labels.e|items.v', BOX = 'pack.e|ships.box|ships.edit';
/** part or tick → the module that the app itself keeps. */
const MODULE = { 'pack.e': 'SHIPMENT_CREATION', 'ships.v': 'SHIPMENTS_VIEW', 'ships.box': 'SHIPMENT_BOX_DETAILS', 'ships.labels': 'SHIPMENT_LABELS', 'ships.edit': 'SHIPMENT_EDIT', 'ships.balance': 'SHIPMENT_BALANCE', 'ships.pod': 'SHIPMENT_POD', 'ships.adjust': 'SHIPMENT_ADJUST',
  'ships.ro': 'RO_INVOICE', 'ships.tally': 'TALLY_EXCEL', 'ships.eway': 'RO_EWAYBILL', 'ships.roedit': 'RO_EDIT', 'ships.del': 'SHIPMENT_DELETE', 'dn.v': 'SHIPMENT_GRN_DN', 'dn.portals': 'PORTAL_UPDATE', 'dn.tally': 'DN_TALLY_ENTRY',
  'stock.v': 'INVENTORY_LIVE_SNAPSHOT', 'labels.e': 'SKU_LABEL_PRINT', 'items.v': 'SKU_MASTER', 'items.del': 'SKU_MASTER_DELETE', 'wh.v': 'WAREHOUSES', 'stay.e': 'EXTENDED_SESSION_TIMEOUT' };
const EDIT = ['dn', 'items', 'wh']; // in the app itself these are one right for seeing and changing
export default {
  parts: [
    { id: 'pack', name: 'Pack (new shipment)', what: 'Upload POs, pack boxes and save shipments', lv: 'e' },
    { id: 'ships', name: 'Shipments', what: 'The list and every shipment. Tick what this person may do there', lv: 'v',
      acts: [['box', 'Box details'], ['labels', 'Labels and PDF'], ['edit', 'Edit a shipment'], ['balance', 'Balance'], ['pod', 'Upload POD, mark as sent'], ['adjust', 'Adjust quantities'], ['ro', 'Make RO invoice'], ['tally', 'Tally Excel'], ['eway', 'E-way bill and delivery partner'], ['roedit', 'Edit RO invoice'], ['del', 'Delete a shipment']] },
    { id: 'dn', name: 'Debit notes (GRN & DN Check)', what: 'GRNs, debit notes and the Return box. Edit: notes and returned items', lv: 've', he: 'addDnNote_ saveDnAccept_ toggleDnAcceptEditor_ openPoNoteModal_ savePoNoteModal_ editGrnDnDashNote_ saveGrnDnDashNote_ saveDnReturn_ retryDnReturn_ openDnReturnForm_', acts: [['portals', 'Update from portals'], ['tally', 'Enter Tally numbers']] },
    { id: 'stock', name: 'Stock', what: 'Live stock from the Inventory', lv: 'v' },
    { id: 'labels', name: 'Print SKU labels', what: 'Barcode labels on the label printer', lv: 'e' },
    { id: 'items', name: 'Items (SKU Master)', what: 'Codes, prices and tax for each platform', lv: 've', he: 'openSkuFormModal_ saveSkuForm_', acts: [['del', 'Delete an item']] },
    { id: 'wh', name: 'Warehouses', what: 'Names, GST and consignee', lv: 've', he: 'openAddWarehouseModal editWarehouseFromTab_ submitAddWarehouse' },
    { id: 'stay', name: 'Stay signed in for 2 days', what: 'Without it: signed out after 5 minutes of doing nothing', lv: 'e' },
  ],
  need: {
    maintStatus: '', maintImage: '', maintUnlock: '', getEmployees: '', loginEmployee: '', getEmployeeSession: '', updateOwnProfile: '', getQzCertificate: '', signQzRequest: '', getBlinkitWarehouses: '', getRoSettings: '', getInventorySkuListFromInventory: '',
    addEmployee: ADMIN, updateEmployee: ADMIN, deleteEmployee: ADMIN, toggleEmployeeStatus: ADMIN, updateRoSettings: ADMIN, restoreCancelledInvoiceNumber: ADMIN, getCancelledInvoiceNumbers: ADMIN,
    getDashboardStats: SEE, getSkuData: SEE, getShipments: SEE, getPodStatusMap: SEE, getOpenBlinkitPos: SEE, getOpenSwiggyPos: SEE, getOpenZeptoPos: SEE, getPoFulfillmentMap: SEE, getSwiggyPoFulfillmentMap: SEE, getZeptoPoFulfillmentMap: SEE, getPoLineItems: SEE, getSwiggyPoLineItems: SEE, getZeptoPoLineItems: SEE,
    parsePoPdfBytes: 'pack.e', parseSwiggyPoPdfBytes: 'pack.e', parseZeptoPoPdfBytes: 'pack.e', uploadBlinkitPo: 'pack.e', uploadSwiggyPo: 'pack.e', uploadZeptoPo: 'pack.e', submitShipment: 'pack.e', getAiSuggestedBoxLayout: BOX, addUpc: BOX + '|items.e',
    getBlinkitShortLines: 'pack.e|ships.v', saveBlinkitShortReasons: BOX, updateShipment: 'ships.edit', syncRoInvoiceNumber: 'ships.edit', setInvoiceNumberAndSyncRo: 'ships.labels', adjustShipmentQuantities: 'ships.adjust', setShipmentDispatchDate: 'ships.pod|ships.edit',
    getPod: 'ships.v', getPodShare: 'ships.v', getPodCheckList: 'ships.pod', checkPod: 'ships.pod', checkSavedPod: 'ships.pod', uploadPod: 'ships.pod', getPicklistAccessories: 'pack.e|ships.v', savePicklistAccessories: BOX,
    getRoEligibility: 'ships.ro|ships.roedit|ships.tally', getDummyRoEligibility: 'ships.ro', createRoInvoice: 'ships.ro', createDummyRoInvoice: 'ships.ro', setRoFieldsForSku: 'ships.ro|ships.roedit|items.e', getRoInvoiceDetails: 'ships.ro|ships.roedit|ships.eway', redownloadRoInvoice: 'ships.ro|ships.tally', updateRoInvoice: 'ships.roedit', updateRoInvoiceDetails: 'ships.eway',
    deleteShipmentRecord: 'ships.del', cancelDummyPo: 'ships.del', getGrnDnForShipments: 'dn.v', getUnlinkedDns: 'dn.v', getGrnDnDashboard: 'dn.v', getGrnDnNotes: 'dn.v', getDnPdf: 'dn.v',
    addDnNote: a => (/^(TALLY|FINANCE)$/i.test(String((a[0] && a[0].type) || '')) ? 'dn.tally' : 'dn.e'), setPoNote: 'dn.e', recordDnReturn: 'dn.e', retryDnReturn: 'dn.e', getPortalKnown: 'dn.portals', savePortalData: 'dn.portals',
    getInventoryStockSnapshot: 'stock.v', getInventoryStockForSkus: 'pack.e|ships.v|stock.v', generateSkuLabelTspl: 'labels.e', getSkuMasterFull: 'items.v', addSkuRow: 'items.e', updateSkuRow: 'items.e', setInventorySkuMapping: 'items.e|pack.e', deleteSkuRow: 'items.del', addBlinkitWarehouse: 'wh.e', updateBlinkitWarehouse: 'wh.e',
  },
  from(n) {
    if (n.role === 'admin') return { full: true }; const r = {}, has = m => n.perms.includes(m);
    for (const [k, m] of Object.entries(MODULE)) if (has(m)) { const [p, a] = k.split('.'); if (a === 'e' || (a === 'v' && EDIT.includes(p))) r[p] = 2; else if (a === 'v') r[p] = 1; else r[k] = 1; } return r;
  },
  to(r, was) { const perms = Object.entries(MODULE).filter(([k]) => may(r, k)).map(x => x[1]); return { role: was.role === 'finance' ? 'finance' : perms.length ? 'employee' : 'viewer', perms }; }, // an employee without any module would get the usual three
  full: { role: 'admin', perms: [] },
  change: { updateEmployee: a => [a[0], a[1] && a[1].role, a[1] && a[1].modules === undefined ? undefined : String((a[1] && a[1].modules) || '').split(',').map(s => s.trim()).filter(Boolean)] },
  moved: { deleteEmployee: (a, r) => (r && r.success ? [a[0], ''] : null), updateOwnProfile: (a, r) => (r && r.success && r.name !== a[0] ? [a[0], r.name] : null) },
};
