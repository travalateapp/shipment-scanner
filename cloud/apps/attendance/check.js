/* Not part of the app: the same questions are asked to the old and the new server while moving, and the answers compared.
   Only fingerprints of the answers leave the server, never the answers. Nothing is changed. */
function check_() {
  const out = {}, note = (name, x) => {
    const text = JSON.stringify(x, (k, v) => (k === 'generated' || k === 'ms' ? undefined : k === 'html' ? String(v).replace(/Generated [^<]*/, '') : v)) || '';
    out[name] = text.length + ':' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16);
  };
  const real = sessionEmpId_; let who = ''; sessionEmpId_ = () => who;
  try {
    const people = getPeople_(), boss = people.find(p => p.active && p.role === 'SUPER_ADMIN').id, ask = (name, fn, ...a) => { let x; try { x = API_FUNCTIONS[fn]('t', ...a); } catch (e) { x = 'ERROR ' + e.message; } note(name, x); };
    const months = Array.from(new Set(readAttendance_().map(r => r.date.slice(0, 7)))).filter(m => /^20\d\d-\d\d$/.test(m)).sort().slice(-14);
    who = boss;
    months.forEach(m => { ask('Payroll ' + m, 'adminMonth', m); ask('Summary ' + m, 'adminSummary', m); ask('Payroll export ' + m, 'adminExportPayroll', m); ask('Register ' + m, 'adminAttendanceRegister', m); });
    ['adminStaff', 'adminEmployees', 'adminAdvances', 'adminRequests', 'adminOtStatus', 'adminGroups', 'adminEntryOptions', 'adminCelebrations', 'superListAdmins', 'proxyFaces'].forEach(f => ask(f, f));
    ask('Holidays', 'adminHolidays', todayStr_().slice(0, 4));
    // Every person: the last two months and a payslip
    const mine = []; people.forEach(p => { who = p.id; months.slice(-2).forEach(m => { ['getMyMonth', 'getPayslip'].forEach(f => { let x; try { x = API_FUNCTIONS[f]('t', m); } catch (e) { x = 'ERROR ' + e.message; } mine.push(x); }); }); });
    note('Every employee: month and payslip', mine);
    out.people = String(people.length); out.months = String(months.length);
  } finally { sessionEmpId_ = real; }
  return out;
}
