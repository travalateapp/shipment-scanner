// The lock on the door of an app that had none of its own: on Google its link could not be guessed, a workers.dev address can.
// Whoever signs in once with a PIN gets a pass for that phone or computer. Without a pass only the functions in `open` answer.
// Wrong PINs are counted per device or internet connection, and for all unknown devices together.
//   gate: { open: [functions before signing in; left out = the app checks its own login], weak: PINs that are not accepted here, pin: [functions that check a PIN], login: 'function', active: (engine, name) => true/false }
import { createHash, randomBytes } from 'node:crypto';
const MIN = 60000, DAYS = 86400000, hash = s => createHash('sha256').update(s).digest('hex');
const net = ip => (ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip); // one home or office has many IPv6 addresses
export const SIGN_IN = 'Please sign in with your PIN first.';
export class Gate {
  constructor(eng, opts) {
    this.eng = eng; this.o = opts;
    eng.sql.exec('CREATE TABLE IF NOT EXISTS passes (id TEXT PRIMARY KEY, who TEXT NOT NULL, until INTEGER NOT NULL)');
    eng.sql.exec('CREATE TABLE IF NOT EXISTS tries (id TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)');
  }
  one(q, ...a) { return [...this.eng.sql.exec(q, ...a)][0]; }
  /** Who signed in on this device? '' = nobody, or somebody who is no longer active. */
  known(pass) {
    if (typeof pass !== 'string' || !/^[0-9a-f]{64}$/.test(pass)) return '';
    const id = hash(pass), r = this.one('SELECT who, until FROM passes WHERE id = ?', id), now = Date.now();
    if (!r || r.until < now || !this.o.active(this.eng, r.who)) return '';
    if (r.until < now + 60 * DAYS) this.eng.sql.exec('UPDATE passes SET until = ? WHERE id = ?', now + 90 * DAYS, id);
    return id;
  }
  count(id) { const r = this.one('SELECT n, until FROM tries WHERE id = ?', id); return r && r.until > Date.now() ? r.n : 0; }
  wrong(id, min) { const n = this.count(id); if (n) this.eng.sql.exec('UPDATE tries SET n = n + 1 WHERE id = ?', id); else this.eng.sql.exec('INSERT OR REPLACE INTO tries (id, n, until) VALUES (?, 1, ?)', id, Date.now() + min * MIN); }
  /** Before Code.gs is asked: gives { no: 'why not' } or what after() needs. */
  before(b, ip) {
    const fn = b.fn === 'maintCall' && Array.isArray(b.args) ? String(b.args[1]) : b.fn, id = this.known(b.pass);
    if (!id && this.o.open && !this.o.open.includes(fn)) return { no: SIGN_IN };
    if (this.o.pin.includes(fn) && this.o.weak && Array.isArray(b.args) && b.args.some(x => this.o.weak.test(String(x)))) return { no: 'This PIN is too easy for a public address. Please change it in the app first.' };
    if (!this.o.pin.includes(fn)) return { fn };
    const from = id ? 'pass ' + id : 'ip ' + net(ip);
    if (this.count(from) >= 10 || (!id && this.count('all') >= 60)) return { no: 'Too many wrong PINs. Try again in 15 minutes.' };
    return { fn, from, stranger: !id };
  }
  /** What this person must not see is taken out of the answer (gate.answer). */
  seen(b, text) {
    if (!this.o.answer) return text; const inner = b.fn === 'maintCall' && Array.isArray(b.args) ? String(b.args[1]) : b.fn, id = this.known(b.pass), a = JSON.parse(text); if (a.ok !== true) return text;
    const who = id ? this.one('SELECT who FROM passes WHERE id = ?', id).who : '', r = this.o.answer(this.eng, who, inner, a.result); return r === a.result ? text : JSON.stringify({ ...a, result: r });
  }
  after(g, text) {
    if (!g.from) return text;
    const a = JSON.parse(text), r = a.result;
    if (a.ok !== true || (r && (r.success === false || r.valid === false))) { this.wrong(g.from, 15); if (g.stranger) this.wrong('all', 15); return text; }
    if (g.fn !== this.o.login) return text;
    const pass = randomBytes(32).toString('hex'); this.eng.sql.exec('INSERT INTO passes (id, who, until) VALUES (?, ?, ?)', hash(pass), String(r.name), Date.now() + 90 * DAYS);
    return JSON.stringify({ ...a, pass });
  }
  tidy() { for (const t of ['passes', 'tries']) this.eng.sql.exec(`DELETE FROM ${t} WHERE until < ?`, Date.now()); }
}
