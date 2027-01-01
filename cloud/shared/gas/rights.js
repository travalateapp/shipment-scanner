// What each person may do (shared/rights), for an app whose Code.gs runs unchanged. Kept as the script property 'rights_<login>'.
//   rights: { cat: shared/rights/<app>.js, native: { fn: 'rightsNative_' }, who: login => id (an app with tokens; with gate.js it is the name) }
import { clean, head, KEY, NO, refuse, same, SET, show } from '../rights/engine.js';
export class Rights {
  constructor(book, app) { this.book = book; this.eng = book.eng; this.o = app.rights; this.cat = app.rights.cat; }
  kept(id) { const t = id && this.eng.props.get(KEY + id); if (!t) return null; try { return JSON.parse(t); } catch { return {}; } }
  /** Whose login is this? '' = nobody is signed in. */
  by(token, pass) {
    const E = this.eng; if (!this.o.who) { const g = this.book.gate, id = g.known(pass); return id ? g.one('SELECT who FROM passes WHERE id = ?', id).who : ''; }
const key = 'tok_' + token, c = E.cache.get(key); if (c && c.until > Date.now()) return String(c.v); // Code.gs looks there first, with the login itself
    try { const x = JSON.parse(E.props.get(key) || 'null'); return x && x.x > Date.now() ? this.o.who(x) : ''; } catch { return ''; }
  }
  inner(b) { return b.fn === 'maintCall' && Array.isArray(b.args) ? { fn: String(b.args[1]), args: Array.isArray(b.args[2]) ? b.args[2] : [] } : { fn: String(b.fn), args: Array.isArray(b.args) ? b.args : [] }; }
  native(id, set) { const go = () => this.book.run(c => c[this.o.native.fn](id, set)); return this.book.app.reads ? this.book.alone(go) : go(); }
  /** Before Code.gs is asked. '' = go on. */
  async before(b) {
    const { fn, args } = this.inner(b), r = this.kept(this.by(args[0], b.pass)); if (r) { const no = refuse(this.cat, r, fn, args); if (no) return no; }
    const c = Object.hasOwn(this.cat.change, fn) ? this.cat.change[fn](args) : null; if (!c || !c[0] || !this.kept(c[0])) return '';
    const now = await this.native(c[0]); return now && ((c[1] !== undefined && c[1] !== now.role) || (c[2] !== undefined && !same(c[2], now.perms))) ? SET : '';
  }
  /** Afterwards: a login that got another name takes its permissions along. Gives the header for the page. */
  after(b, text) {
    const { fn, args } = this.inner(b); let a = null; const move = Object.hasOwn(this.cat.moved, fn) ? this.cat.moved[fn] : null, login = /^login/.test(fn); if (move || login) try { a = JSON.parse(text); } catch { /* no answer */ }
    const m = move && a && a.ok === true ? move(args, a.result) : null; if (m && m[0]) { const r = this.eng.props.get(KEY + m[0]); if (r) { this.put(m[0], null); if (m[1]) this.put(m[1], r); } }
    const id = login ? (a && a.ok === true && a.result ? this.by(a.result.token, a.pass) : '') : this.by(args[0], b.pass); return id ? head(this.kept(id)) : '';
  }
  put(id, text) { const E = this.eng; if (text === null) E.props.delete(KEY + id); else E.props.set(KEY + id, text); E.newProps.add(KEY + id); this.book.save(); }
  /** For Portals. */
  async ask(step, b) {
    const id = String(b.id), now = await this.native(id); if (step === 'rights') return show(this.cat, this.kept(id), now); if (this.eng.meta.get('back') === '1') throw new Error(this.book.app.name + ' has moved back.');
    const s = show(this.cat, null, now); if (s.no) throw new Error(s.no);
    if (b.full) { if (!this.cat.full) throw new Error('This can only be given in ' + this.book.app.name + ' itself.'); await this.native(id, this.cat.full); this.put(id, null); }
    else { const r = clean(this.cat, b.r); await this.native(id, this.cat.to(r, now)); this.put(id, JSON.stringify(r)); }
    return show(this.cat, this.kept(id), await this.native(id));
  }
}
export { NO };
