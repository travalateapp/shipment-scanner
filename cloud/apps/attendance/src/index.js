// The Attendance app on Cloudflare. Its rules are attendance-app/Code.gs itself (made into code.js during each install).
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
import { people } from '../../../shared/gas/portal.js';
import cat from '../../../shared/rights/attendance.js';
const DAYS = 62; // older photos were already deleted ("Keep Selfies (days)" is 60)
export const { worker, Book, PortalLink } = gasApp({
  name: 'Attendance', app: 'attendance', code, address: 'https://attendance.travalate.workers.dev', hourly: 'autoCheckout', ping: true,
  rights: { cat, native: { fn: 'rightsNative_' }, who: x => x.e }, // set in Portals: People → Permissions
  /** Signing in from portals.travalate.workers.dev: the login is written as Code.gs writes it. */
  portal: {
    list: E => people(E, 'Employees').filter(c => c(0) && !/^(n|no|false|0|inactive)$/i.test(c(5))).map(c => ({ id: c(0).toUpperCase(), name: c(1), role: /^super[\s_-]*admin$/i.test(c(4)) ? 'Super admin' : /^admin$/i.test(c(4)) ? 'Admin' : /^(guard|security)$/i.test(c(4)) ? 'Guard' : 'Employee' })),
    token: (who, token, until) => [JSON.stringify({ e: who.id, x: until }), { local: { att_token: token, att_emp: who.id, att_home: null, att_role: null } }],
  },
  memoryOnly: /^(sv2_|att|ldr|ldp|perf_|maint_|tok_)/,
  wanted(E) {
    const t = E.tabs.get('Attendance'); if (!t || !t.getLastRow()) return [];
    const head = t.rows[0].map(String), cols = ['Selfie', 'Out Photo'].map(h => head.indexOf(h)).filter(i => i >= 0), from = Date.now() - DAYS * 86400000, ids = new Set();
    for (const r of t.rows.slice(1)) { const d = r[0] instanceof Date ? r[0].getTime() : Date.parse(String(r[0]).slice(0, 10)); if (d < from) continue; for (const c of cols) { const m = /\/d\/([\w-]+)/.exec(String(r[c] || '')) || /id=([\w-]+)/.exec(String(r[c] || '')); if (m) ids.add(m[1]); } }
    return [...ids];
  },
  secretColumns: { Employees: ['PIN'] }, privateTabs: ['Faces'],
});
export default worker;
