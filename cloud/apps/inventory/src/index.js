// The Inventory on Cloudflare. Its rules are inventory-app/Code.gs and StockSnapshot.gs themselves (made into code.js during each install).
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
import { people } from '../../../shared/gas/portal.js';
import cat from '../../../shared/rights/inventory.js';
import { mirrorStep } from './mirror.js';
const made = gasApp({
  name: 'Inventory', app: 'inventory', code, india: true, memoryOnly: /^maint_(on|img)/, wide: /^[A-Z][a-z]+-\d\d$/,
  rights: { cat, native: { fn: 'rightsNative_' } }, // set in Portals: People → Permissions
  /** Signing in from portals.travalate.workers.dev: the login is written as Code.gs writes it. */
  portal: {
    list: E => people(E, 'Employees').filter(c => c(0) && c(3).toUpperCase() !== 'DISABLED').map(c => ({ id: c(0), name: c(0), role: c(2).toUpperCase() === 'TRUE' ? 'Admin' : 'Employee' })),
    pass: (who, pass) => ({ local: { ti_pass: pass }, tab: { ti_portal: JSON.stringify({ name: who.name, isAdmin: who.role === 'Admin' }) } }),
    // Its page sends the PIN along with admin work. The browser never gets the PIN: it sends this word, and the PIN of the signed-in person takes its place here.
    pin: (E, name) => { const c = people(E, 'Employees').find(x => x(0) === name); return c ? c(1) : ''; },
  },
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
export const { worker, PortalLink } = made;
/** Two more questions behind BACKUP_SECRET, for the Sheet that people look at (google/Mirror.gs). */
export class Book extends made.Book { backup(step, q) { return mirrorStep(this.eng, step, q) || super.backup(step, q); } }
export default worker;
