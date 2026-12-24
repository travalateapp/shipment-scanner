// The Attendance app on Cloudflare. Its rules are attendance-app/Code.gs itself (made into code.js during each install).
import code from './code.js';
import { gasApp } from '../../../shared/gas/app.js';
const DAYS = 62; // older photos were already deleted ("Keep Selfies (days)" is 60)
export const { worker, Book } = gasApp({
  name: 'Attendance', app: 'attendance', code, address: 'https://attendance.travalate.workers.dev', hourly: 'autoCheckout', ping: true,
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
