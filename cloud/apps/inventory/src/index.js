// The Inventory on Cloudflare. Its rules are inventory-app/Code.gs and StockSnapshot.gs themselves (made into code.js during each install).
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
export const { worker, Book } = gasApp({
  name: 'Inventory', app: 'inventory', code, india: true, memoryOnly: /^maint_(on|img)/, wide: /^[A-Z][a-z]+-\d\d$/,
  // Google's timers, India time. On the 1st the new month is made first.
  jobs: [{ fn: 'monthlyRollover', at: '00:01', day: 1 }, { fn: 'carryForwardStock', at: '00:02' }, { fn: 'sendWeeklyFavoriteReport', at: '07:00', weekday: 6 }, { fn: 'dailyStockSnapshot', at: '23:45' }],
  // Google does the midnight job at any minute between 0:00 and 1:00. Doing it again changes nothing: it only fills what is empty.
  onLive: ['carryForwardStock'],
  gate: {
    open: ['maintStatus', 'maintImage', 'maintUnlock', 'getFormInitData', 'getEmployees', 'loginEmployeeSession'],
    pin: ['maintUnlock', 'loginEmployeeSession', 'verifyEmployeeCode', 'verifyAdminCode', 'updateOwnPin'], login: 'loginEmployeeSession',
    active(E, name) { const t = E.tabs.get('Employees'); return !!t && t.rows.slice(1).some(r => String(r[0] || '').trim() === name && String(r[3] || '').trim().toUpperCase() !== 'DISABLED'); },
  },
  secretColumns: { Employees: ['PIN'] }, privateTabs: [],
});
export default worker;
