import { ADMIN, may } from './engine.js';
const PERM = { 'today.v': 'viewToday', 'sum.v': 'viewSummary', 'pay.v': 'viewPayroll', 'pay.split': 'viewSplit', 'pay.export': 'exportPayroll', 'pay.lock': 'lockPayroll', 'mark.e': 'markOthers', 'req.v': 'approveRequests', 'entries.e': 'editAttendance', 'staff.v': 'manageEmployees', 'adv.v': 'manageAdvances', 'hol.v': 'manageHolidays', 'pf.v': 'editPf', 'travel.v': 'manageTravel', 'own.e': 'editOwn', 'men.v': 'seeMenLeaders', 'women.v': 'seeWomenLeaders' };
const EDIT = ['req', 'staff', 'adv', 'hol', 'pf', 'travel']; // one right in the app itself
export default {
  parts: [
    { id: 'today', name: 'Today', what: "Who is in, selfies and late arrivals", lv: 'v' },
    { id: 'mark', name: 'Mark attendance for others', what: 'Check people in and out from this phone', lv: 'e' },
    { id: 'sum', name: 'Monthly Summary', what: 'Presents, absents, OT and payment of everybody', lv: 'v' },
    { id: 'pay', name: 'Payroll', what: 'Monthly salary and payslips', lv: 'v', acts: [['split', 'See bank and cash amounts'], ['export', 'Download as Excel', 'exportPayroll'], ['lock', 'Lock a finished month', 'lockMonth']] },
    { id: 'req', name: 'Requests', what: 'Leave, corrections and OT. Edit: approve and reject. Requests for an advance come with Advances', lv: 've', he: 'decideRequest decideOt' },
    { id: 'entries', name: 'Entries', what: 'Add, change and delete attendance', lv: 'e' },
    { id: 'staff', name: 'Employees', what: 'Salaries and details. Edit: add people, change salary, reset PINs', lv: 've', he: 'saveStaff resetPin registerFace removeFace addIncrement deleteIncrement saveOtStatus saveGroup editGroup deleteGroup saveLeaderboardPicker' },
    { id: 'adv', name: 'Advances', what: 'Advances, arrears and purchases. Edit: give and change them', lv: 've', he: 'saveAdvance openArrear openPurchase advManage advAddMore saveArrear savePurchase deleteArrear deletePurchase' },
    { id: 'travel', name: 'Trips & travel', what: 'Bike trips, bus and train tickets. Edit: approve, pay, choose people, set the rate', lv: 've', he: 'trvDecide trvOkAll trvPay trvUnpay trvPerson trvSavePerson trvSaveRate' },
    { id: 'hol', name: 'Holidays', what: 'Holidays and birthdays. Edit: add and remove', lv: 've', he: 'saveHoliday editHoliday deleteHoliday saveCelebration editCelebration deleteCelebration saveBirthdayWishes' },
    { id: 'pf', name: 'PF Setup', what: 'PF on or off and its amount', lv: 've', he: 'savePf' },
    { id: 'own', name: 'Change own entries', what: 'Own attendance, PF and salary. Normally off', lv: 'e' },
    { id: 'men', name: "Men's leaders card", what: 'Top hours on the home screen', lv: 'v' }, { id: 'women', name: "Women's leaders card", what: 'Top hours on the home screen', lv: 'v' },
  ],
  note: 'Everybody can always mark their own attendance and see their own month. Which employees an admin looks after is chosen in Attendance → Admins.',
  need: {
    ...Object.fromEntries('maintStatus maintImage publicInfo login logout changePin getHome checkIn checkOut getMyMonth getPayslip submitRequest myRequests cancelRequest walkiePass getTravel tripStart tripStop tripBill tripEnd tripCancel ticketSave travelAsk travelFile'.split(' ').map(f => [f, ''])),
    ...Object.fromEntries('superListAdmins superSavePermissions superSetRole superAuditLog superSetLeaderboard superRefreshApps superUnlockMonth adminTravelKey'.split(' ').map(f => [f, ADMIN])),
    ...Object.fromEntries('proxyList proxyCheckIn proxyCheckOut proxyFaces guardRequestTime guardCancelRequest'.split(' ').map(f => [f, 'mark.e'])),
    adminToday: 'today.v', adminDashboard: 'today.v', adminGetSelfie: 'today.v|entries.e', adminClearMissed: 'entries.e|req.e', adminSummary: 'sum.v', adminMonth: 'pay.v', adminEmployeeMonth: 'pay.v|sum.v|entries.e|req.v', adminAttendanceRegister: 'pay.v|sum.v', adminExportPayroll: 'pay.export', adminLockMonth: 'pay.lock',
    ...Object.fromEntries('adminEntryOptions adminGetEntry adminSaveEntry adminDeleteEntry adminBulkEntry'.split(' ').map(f => [f, 'entries.e'])),
    adminRequests: 'req.v|adv.v', adminDecideRequest: 'req.e|adv.e', adminDecideOt: 'req.e', adminStaff: 'staff.v', adminGroups: 'staff.v', adminOtStatus: 'staff.v', adminEmployees: 'pf.v', adminSavePf: 'pf.e', adminAdvances: 'adv.v', adminAdvanceInfo: 'adv.v', adminHolidays: 'hol.v', adminCelebrations: 'hol.v',
    ...Object.fromEntries('adminSaveStaff adminResetPin adminSaveOtStatus adminSaveGroup adminDeleteGroup adminAddIncrement adminDeleteIncrement adminSaveFace adminDeleteFace'.split(' ').map(f => [f, 'staff.e'])),
    ...Object.fromEntries('adminSaveAdvance adminSaveArrear adminDeleteArrear adminSavePurchase adminDeletePurchase adminSetAdvanceStatus adminSetAdvanceMonth adminTopUpAdvance'.split(' ').map(f => [f, 'adv.e'])),
    adminTravel: 'travel.v', ...Object.fromEntries('adminTravelDecide adminTravelOkAll adminTravelPaid adminTravelPerson adminTravelRate'.split(' ').map(f => [f, 'travel.e'])),
    ...Object.fromEntries('adminSaveHoliday adminDeleteHoliday adminSaveCelebration adminDeleteCelebration adminSaveBirthdaySettings'.split(' ').map(f => [f, 'hol.e'])),
  },
  from(n) {
    if (n.role === 'SUPER_ADMIN') return { full: true }; if (n.role === 'GUARD') return { no: 'A guard only marks attendance for others.' }; const r = {}; if (n.role !== 'ADMIN') return r;
    for (const [k, m] of Object.entries(PERM)) if (n.perms.includes(m)) { const [p, a] = k.split('.'); if (a === 'e' || (a === 'v' && EDIT.includes(p))) r[p] = 2; else if (a === 'v') r[p] = 1; else r[k] = 1; } return r;
  },
  to(r) { const perms = Object.entries(PERM).filter(([k]) => may(r, k)).map(x => x[1]); return { role: perms.length ? 'ADMIN' : 'EMPLOYEE', perms }; },
  full: null, // a super admin is only made in the Employees tab itself
  change: { superSavePermissions: a => [String(a[1]).toUpperCase(), undefined, Object.keys(a[2] || {}).filter(k => k !== 'employees' && k !== 'superAdmin' && a[2][k])], superSetRole: a => [String(a[1]).toUpperCase(), String(a[2]).toUpperCase()], adminSaveStaff: a => [a[1] && String(a[1].id || '').toUpperCase(), a[1] && a[1].role ? String(a[1].role).toUpperCase() : undefined] }, moved: {},
};
