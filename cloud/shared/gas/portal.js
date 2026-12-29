// Signing in from Portals (shared/portal.js) for an app whose Code.gs runs unchanged. The login is written exactly as Code.gs itself keeps it.
//   portal: { list: E => [{ id, name, role }],
//             token: (id, role) => [text of the script property 'tok_…', keep], or
//             pass: (id, person) => keep          for an app behind gate.js (keep.local.PASS is filled in here) }
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { CODE, USED } from '../portal.js';
const hash = s => createHash('sha256').update(s).digest('hex'), DAY = 86400000;
/** The rows of a tab as { row, get('Header') }. */
export const people = (E, tab) => { const t = E.tabs.get(tab); return t ? t.rows.slice(1).map(r => i => String(r[i] ?? '').trim()) : []; };
export const PIN_WORD = '@portal-pin';
export class Portal {
  constructor(book, app) {
    this.book = book; this.app = app; this.eng = book.eng;
    for (const q of ['portal_codes (id TEXT PRIMARY KEY, who TEXT NOT NULL, tag TEXT NOT NULL, until INTEGER NOT NULL)', 'portal_logins (key TEXT PRIMARY KEY, tag TEXT NOT NULL, at INTEGER NOT NULL)']) this.eng.sql.exec('CREATE TABLE IF NOT EXISTS ' + q);
  }
  find(id) { return this.app.portal.list(this.eng).find(x => x.id === String(id)); }
  ask(step, b) {
    const sql = this.eng.sql;
    if (step === 'list') return this.app.portal.list(this.eng);
    if (this.eng.meta.get('back') === '1') throw new Error(this.app.name + ' has moved back.');
    if (step === 'open') {
      if (!this.find(b.id)) throw new Error('This login is no longer active in ' + this.app.name + '.');
      const code = randomBytes(32).toString('hex'); sql.exec('DELETE FROM portal_codes WHERE until < ?', Date.now());
      sql.exec('INSERT INTO portal_codes (id, who, tag, until) VALUES (?, ?, ?, ?)', hash(code), String(b.id), b.tag, Date.now() + 60000); return { code };
    }
    if (step === 'close') {
      sql.exec("DELETE FROM portal_codes WHERE tag LIKE ?", b.tag + '%');
      for (const r of [...sql.exec('SELECT key FROM portal_logins WHERE tag LIKE ?', b.tag + '%')]) this.drop(r.key);
      this.save(); return true;
    }
    throw new Error('Unknown step.');
  }
  /** Somebody who came from Portals never typed a PIN here. Where the page has to send it, it sends PIN_WORD instead (portal.pin). */
  withPin(b, contents) {
    if (!this.app.portal.pin || !contents.includes(PIN_WORD)) return contents;
    const id = this.book.gate.known(b.pass), r = id && [...this.eng.sql.exec('SELECT p.who FROM passes p JOIN portal_logins l ON l.key = p.id WHERE p.id = ?', id)][0], pin = r ? this.app.portal.pin(this.eng, r.who) : ''; if (!pin) return contents;
    b.args = JSON.parse(JSON.stringify(b.args ?? []), (k, v) => (v === PIN_WORD ? pin : v)); return JSON.stringify(b);
  }
  save() { this.book.ctx.storage.transactionSync(() => this.eng.save()); }
  drop(key) {
    const E = this.eng; E.sql.exec('DELETE FROM portal_logins WHERE key = ?', key);
    if (this.app.portal.pass) { E.sql.exec('DELETE FROM passes WHERE id = ?', key); return; }
    if (E.props.delete(key)) E.newProps.add(key); if (E.cache.delete(key)) E.newCache.add(key);
  }
  /** The code from the browser → what its page has to keep. */
  use(code) {
    const E = this.eng, id = CODE.test(code) ? hash(code) : '-', r = [...E.sql.exec('SELECT who, tag, until FROM portal_codes WHERE id = ?', id)][0]; E.sql.exec('DELETE FROM portal_codes WHERE id = ?', id);
    const who = r && r.until > Date.now() ? this.find(r.who) : null; if (!who) throw new Error(USED);
    let key, keep; const p = this.app.portal;
    if (p.pass) { const pass = randomBytes(32).toString('hex'); key = hash(pass); E.sql.exec('INSERT INTO passes (id, who, until) VALUES (?, ?, ?)', key, who.id, Date.now() + 90 * DAY); keep = p.pass(who, pass); }
    else { const token = randomUUID(); key = 'tok_' + token; const [text, k] = p.token(who, token, Date.now() + 30 * DAY); E.props.set(key, text); E.newProps.add(key); keep = k; this.save(); }
    E.sql.exec('INSERT INTO portal_logins (key, tag, at) VALUES (?, ?, ?)', key, r.tag, Date.now()); E.sql.exec('DELETE FROM portal_logins WHERE at < ?', Date.now() - 400 * DAY); return keep;
  }
}
