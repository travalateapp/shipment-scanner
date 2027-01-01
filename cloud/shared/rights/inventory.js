import { ADMIN } from './engine.js';
const SEE = 'stock.v|entry.e|mine.v|all.v|reports.v|new.e|fav.e|pack.e';
export default {
  parts: [
    { id: 'stock', name: 'Home and Stock', what: 'Stock of every item, day by day', lv: 'v', hv: '#nbFind' },
    { id: 'entry', name: 'New entry', what: 'Write down what went out or came in', lv: 'e', he: '[data-go=entry] [data-take]' },
    { id: 'mine', name: 'Own entries', what: 'The last 3 days. Edit: correct each one once', lv: 've', he: '[data-edit]:not([data-all])' },
    { id: 'all', name: "Everyone's entries", what: 'Entries of all people. Edit: correct them', lv: 've', he: '[data-edit][data-all]' },
    { id: 'reports', name: 'Reports', what: 'What went out and came in, PDF and Excel', lv: 'v' },
    { id: 'new', name: 'New item', what: 'Add a single item, combo or set', lv: 'e', he: '[data-go=addsku]' },
    { id: 'fav', name: 'Favourites', what: 'Items in the weekly report', lv: 'e', he: '[data-set=Favourites]' },
    { id: 'pack', name: 'Packaging', what: 'Boxes that go out with an item', lv: 'e', he: '[data-set=Packaging]' },
  ],
  need: {
    maintStatus: '', maintImage: '', maintUnlock: '', getFormInitData: '', getEmployees: '', loginEmployeeSession: '', verifyEmployeeCode: '', verifyAdminCode: '', updateOwnPin: '', getFavorites: '', getCurrentStock: SEE,
    getDashboardData: 'stock.v|reports.v', getInventorySnapshot: SEE, getCustomRangeReport: 'stock.v|reports.v', processInventoryEntry: 'entry.e', getMyTodayEntries: 'mine.v',
    editTransactionGroup: a => (a[0] && a[0].adminCode ? 'all.e' : 'mine.e'), getAllEntriesForAdmin: 'all.v', addNewSKU: 'new.e', toggleFavorite: 'fav.e', getPackagingLinks: 'pack.e', setPackagingLink: 'pack.e', getAdminPanelInitData: 'fav.e|pack.e',
    getEmployeeNamesForAdmin: ADMIN, resetEmployeePin: ADMIN, addEmployee: ADMIN, removeEmployee: ADMIN, setEmployeeStatus: ADMIN,
  },
  from: n => (n.role === 'admin' ? { full: true } : { stock: 1, entry: 2, mine: 2, reports: 1, new: 2 }),
  to: () => ({ role: 'employee', perms: [] }), full: { role: 'admin', perms: [] },
  change: {}, moved: { removeEmployee: (a, r) => (r && r.success ? [a[1], ''] : null) },
};
