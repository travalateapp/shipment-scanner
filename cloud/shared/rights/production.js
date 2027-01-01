import { ADMIN } from './engine.js';
const L = (need, fns) => Object.fromEntries(fns.trim().split(/\s+/).map(f => [f, need]));
const CUT = 'cutting.v|cutstock.v|machines.e', ORDER = 'store.e|cutstock.e|machines.e', COUNTED = 'count.v|repairs.v|batches.v|machines.e';
const REPORTS = ['dash', 'count', 'repairs', 'batches', 'orders', 'cutting', 'cutstock', 'proj', 'material', 'balance', 'payroll', 'karigars', 'ledger', 'items', 'materials', 'store'];
export default {
  parts: [
    { id: 'dash', name: 'Dashboard', what: 'Pieces, pay and what waits today', lv: 'v' },
    { id: 'count', name: 'Count goods', what: 'What waits for a count', lv: 'v', acts: [['c1', 'Count 1: start a batch, count with photo', 'newBatch cancelBatch machComplete machCompleteAll'], ['c2', 'Count 2: the final, blind count', 'machCount2']] },
    { id: 'repairs', name: 'Repairs', what: 'Repairs, rejections and half made. Edit: log and receive them', lv: 've', he: 'repairForm repairDoneForm halfDoneForm' },
    { id: 'batches', name: 'Batches', what: 'All counted batches with photos', lv: 'v' },
    { id: 'orders', name: 'Work orders', what: 'Open and closed jobs. Edit: close, reopen, target date', lv: 've', he: 'woStatus woResume woNextStart woNextRemove', acts: [['old', 'Old entry (up to 30 days back)', 'oldEntry']] },
    { id: 'machines', name: 'Machine Dashboard', what: 'Start jobs, plan the next ones, hold and finish', lv: 'e', acts: [['setup', 'Add, rename and remove machines', 'machAdd machRename machRemove machFix']] },
    { id: 'cutting', name: 'Cutting Room', what: 'Cutting today, required and ready. Edit: enter and complete', lv: 've', he: '#cuNew cutPrefill cutTodayAdd cutTodayDone cutNotToday cutOpening cutActual cutMove cutEdit' },
    { id: 'cutstock', name: 'Material Room', what: 'Material left and needed. Edit: order it, set groups', lv: 've', he: 'mrSuggest mrOrder mrGroup mrComplete mrRemove mrPo' },
    { id: 'proj', name: 'Projections', what: 'Channel sales and stock. Edit: plan in Jaipur or order from a vendor', lv: 've', he: 'pjPlan pjPlanEdit pjMap pjRemap pjClose pjLinkPo pjLink pjAddItem pjMinutes' },
    { id: 'material', name: 'Material issue', what: 'Issues and returns', lv: 'v', acts: [['issue', 'Enter issues and returns', 'addMvLine saveMv'], ['confirm', 'Confirm or reject them', 'confirmLot decide']] },
    { id: 'balance', name: 'Material balance', what: 'What each karigar still holds', lv: 'v' },
    { id: 'payroll', name: 'Payroll', what: 'Pay per karigar and period, payslips', lv: 'v', acts: [['pay', 'Approve and mark as paid', 'approve paid']] },
    { id: 'advances', name: 'Advances', what: 'Advances and deductions. Edit: give and change them', lv: 've', he: 'saveAdv advPeriod advMore adjSave adjRemove advStatus payAdv' },
    { id: 'karigars', name: 'Karigars and rates', what: 'Names, teams and rates. Edit: add and change', lv: 've', he: 'addKarigar editKarigar kTeam mhSettings' },
    { id: 'ledger', name: 'Karigar ledger', what: 'Everything of one karigar', lv: 'v' },
    { id: 'items', name: 'Items and rates', what: 'SKUs, parts and labour. Edit: add and change', lv: 've', he: 'addItem stdRate bomForm toggleItem deleteItem bomCopy', acts: [['profit', 'Selling price and profit', 'sellForm']] },
    { id: 'materials', name: 'Materials', what: 'Materials and prices. Edit: add and change', lv: 've', he: 'addMat matPrice matEdit matCheck matTag metersForm' },
    { id: 'store', name: 'Stock and bills', what: 'Opening stock, purchase bills, vendors. Edit: enter them', lv: 've', he: 'billForm fgBillForm openingForm storePo poConnect storeOrdDone fgAdjForm fgAdjRemove supRename billNoForm billFromOrder fgFromOrder' },
    { id: 'alerts', name: 'Alerts', what: 'The bell: counts differ, material short, big advances', lv: 'v' },
  ],
  need: {
    ...L('', 'maintStatus maintImage publicInfo login logout changePin getHome'), ...L(ADMIN, 'correctBatch deleteJobs editCutting unapprovePay staffList saveStaff changeLog addUnit myWork myPayslip myAdvances'),
    adminDashboard: 'dash.v', ...L('alerts.v', 'alertList alertsSeen'),
    countQueue: 'count.v', countedJobs: COUNTED + '|dash.v', batchList: 'batches.v', batchDetail: COUNTED + '|orders.v|payroll.v|ledger.v|dash.v|alerts.v', batchPhoto: COUNTED + '|orders.v|payroll.v|ledger.v|dash.v', retryInventory: COUNTED,
    startBatch: 'count.c1', cancelBatch: 'count.c1', saveCount: 'count.c1|count.c2', repairView: 'repairs.v', ...L('repairs.e', 'saveRepair repairDone halfMadeDone'),
    orderList: 'orders.v', saveOrder: 'orders.e', saveOrders: a => (a[1] && a[1].machine ? 'machines.e' : 'orders.e'), setOrderStatus: 'orders.e', saveOldEntry: 'orders.old', setOrderRate: 'items.e|karigars.e',
    ...L('machines.e|orders.e', 'saveNextOrder startNextOrder removeNextOrder setOrderTarget addOrderQty giveOrderMaterial requestQtyChange decideQtyChange'),
    machineView: 'machines.e', ...L('machines.e', 'completeShort holdJob'), resumeJob: 'machines.e', ...L('machines.setup', 'machineSave machineRemove machineSetting setCount2'), setMachineKarigar: 'machines.setup|karigars.e', setKarigarAway: 'machines.e|karigars.e',
    cuttingView: CUT, ...L('cutting.e', 'saveCutting setCuttingStatus setCuttingActual setCuttingPriority saveOpeningCuttings'),
    ...L(CUT + '|store.v', 'materialRoom materialSuggest'), ...L(ORDER, 'placeOrder completeOrder removeOrder'), setMaterialGroup: 'materials.e|store.e|cutstock.e', poAppLink: 'store.e',
    ...L(ORDER + '|proj.e', 'poAppPrefill createPoForOrders setOrderExpected'), ...L('store.v|cutstock.v|machines.e|proj.v', 'poAppPdf poAppSync poAppShare vendorReport'), ...L('proj.e|store.e', 'poFormData poPreview vendorPos closeProductOrder'),
    projectionView: 'proj.v', ...L('proj.e', 'projectionSkus uploadSales mapSku setBlinkitLink setProduct planJaipur planProduct productOrder setProjectionDays linkOrderPo'),
    moveList: 'material.v', saveMove: 'material.issue', ...L('material.confirm', 'decideMove confirmLot'), materialBalance: 'balance.v|material.v|machines.e', stockTake: 'material.issue|material.confirm|store.e',
    ...L('payroll.v', 'payroll payslip'), ...L('payroll.pay', 'approvePay markPaid'), setPayAdvance: 'payroll.pay|advances.e', setAdvancePeriod: 'payroll.pay|advances.e', advances: 'advances.v', ...L('advances.e', 'saveAdvance topUpAdvance setAdvanceStatus saveAdjustment removeAdjustment'),
    karigarList: 'karigars.v|advances.v|payroll.v', rateList: 'karigars.v|items.v', ...L('karigars.e', 'saveKarigar resetPin setKarigarTeam setManHourSettings'), saveRate: 'karigars.e|items.e', karigarLedger: 'ledger.v',
    itemList: 'items.v|orders.v|count.v|machines.e|karigars.v', ...L('items.e', 'saveItem deleteItem saveStandardRate saveBom inventorySkus'), addInventorySku: 'items.e|store.e', saveSellingPrice: 'items.profit',
    materialList: 'materials.v|items.v|material.v', ...L('materials.e', 'saveMaterial setMaterialPrice changeToMeters setMaterialCheck setMaterialTag'),
    storeView: 'store.v', ...L('store.e', 'saveBill renameSupplier setBillNo saveFgBill fgBillAdjust fgBillsSent'), setOpeningStock: 'store.e', fgSkuList: 'store.v|repairs.v|proj.v|count.v', fgBillsOn: 'store.v',
  },
  from(n) {
    if (n.kind === 'K') return { no: 'A karigar sees only their own work, payslips and advances.' }; if (n.role === 'SUPER') return { full: true }; const h = p => n.perms.includes(p), any = (...p) => p.some(h), r = {}, set = (id, e, v) => { if (e) r[id] = 2; else if (v) r[id] = 1; };
    const rep = h('reports'), c = any('count', 'count2'), ma = h('masters');
    set('dash', 0, rep); set('count', 0, c || rep); set('repairs', c, rep); set('batches', 0, c || rep); set('orders', h('orders'), rep || h('issue')); set('machines', h('machines')); set('cutting', h('cutting'), rep || h('machines')); set('cutstock', any('cutting', 'machines'), rep); set('proj', h('projections'), rep);
    set('material', 0, any('issue', 'confirm') || rep); set('balance', 0, any('issue', 'confirm') || rep); set('payroll', 0, h('approve') || rep); set('advances', h('advances'), h('approve')); set('karigars', ma, rep); set('ledger', 0, rep || ma || h('count') || h('machines')); set('items', ma, rep); set('materials', ma, rep); set('store', h('store'), rep || ma); set('alerts', 0, h('alerts'));
    for (const [k, p] of [['count.c1', 'count'], ['count.c2', 'count2'], ['orders.old', 'oldentry'], ['machines.setup', 'machinesetup'], ['material.issue', 'issue'], ['material.confirm', 'confirm'], ['payroll.pay', 'approve'], ['items.profit', 'profit']]) if (h(p) && r[k.split('.')[0]]) r[k] = 1; return r;
  },
  to(r) {
    const s = new Set(), e = id => r[id] === 2, add = (on, p) => { if (on) s.add(p); };
    add(REPORTS.some(id => r[id]), 'reports'); add(r['count.c1'], 'count'); add(r['count.c2'], 'count2'); add(e('repairs') && !s.has('count') && !s.has('count2'), 'count'); add(e('orders'), 'orders'); add(r['orders.old'], 'oldentry'); add(e('machines'), 'machines'); add(r['machines.setup'], 'machinesetup');
    add(e('cutting') || e('cutstock'), 'cutting'); add(e('proj'), 'projections'); add(r['material.issue'], 'issue'); add(r['material.confirm'], 'confirm'); add(r['payroll.pay'], 'approve'); add(r.advances, 'advances'); add(e('karigars') || e('items') || e('materials'), 'masters'); add(r['items.profit'], 'profit'); add(e('store'), 'store'); add(r.alerts, 'alerts');
    return { role: 'ADMIN', perms: [...s] };
  },
  full: { role: 'SUPER', perms: [] },
  change: { saveStaff: a => [a[1] && a[1].id ? 'S:' + a[1].id : '', a[1] && (a[1].role === 'SUPER' ? 'SUPER' : 'ADMIN'), (a[1] && a[1].perms) || []] }, moved: {},
};
