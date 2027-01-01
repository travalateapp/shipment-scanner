// Travalate Cash Book: the same functions, rules and messages as cashbook-app/Code.gs, on a database.
// Amounts are added up in whole paise inside the database, so a balance can never drift by a rounding error.
import { createHash } from 'node:crypto';
import { pick, portalLink, server } from '../../../shared/server.js';
import { change, countTry, kvDel, kvGet, nowIso, parseArray, parseJson, row, rows, today, uuid, write } from '../../../shared/lib.js';
import cat from '../../../shared/rights/cashbook.js';
import { granted } from '../../../shared/rights/table.js';
import { MAINT_MSG, maintOn, maintPicture } from '../../../shared/maintenance.js';

const SESSION_MS = 30 * 864e5, MAX_TRIES = 5, LOCK_S = 900;
const MODES = ['Bank', 'Cash', 'Bank + Cash'], SPLIT = 'Bank + Cash'; // older entries may still say UPI / Card / Cheque / Other
// Sheet column → table column, for the fields an edit may change.
const COLS = { Date: 'date', Time: 'time', Type: 'type', Amount: 'amount', PartyName: 'party_name', PartyPhone: 'party_phone', Mode: 'mode', Category: 'category', Notes: 'notes', Attachments: 'attachments', CashPart: 'cash_part', BankPart: 'bank_part' };
const round2 = n => Math.round(n * 100) / 100, uid = () => uuid().replace(/-/g, '').slice(0, 12);

/* ── PINs and logins ── */
export function hashPin(pin, salt) {
  let h = salt + ':' + pin;
  for (let i = 0; i < 300; i++) h = createHash('sha256').update(h + salt).digest('base64');
  return h;
}
const checkPin = pin => { pin = String(pin || ''); if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN must be 4 to 6 digits.'); return pin; };
const publicUser = u => ({ id: u.id, name: u.name, role: u.role, active: !!u.active });
/** Pramil = the active owner whose name starts with "Pramil" (only an owner can add or rename users). */
const isPramil = u => u.role === 'OWNER' && /^pramil\b/i.test(u.name.trim());
async function maintStop(cx, u) { if (!(u && isPramil(u)) && await maintOn(cx)) throw new Error(MAINT_MSG); }
/** need: also for somebody who has this from Portals (shared/rights/cashbook.js). */
async function auth(cx, token, ownerOnly, need) {
  if (!token || !/^[\w-]{20,100}$/.test(String(token))) throw new Error('SESSION_EXPIRED');
  if (!cx.memo.me) {
    const [u, closed] = await Promise.all([row(cx, 'SELECT u.*, s.expires_at AS s_exp FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', String(token)), maintOn(cx)]);
    if (!u || !u.active || !(new Date(u.s_exp).getTime() > Date.now())) throw new Error('SESSION_EXPIRED');
    if (closed && !isPramil(u)) throw new Error(MAINT_MSG);
    cx.memo.me = u;
  }
  const u = cx.memo.me;
  if (ownerOnly && u.role !== 'OWNER' && !(await granted(cx, need))) throw new Error('Only the owner can do this.');
  return u;
}
const business = async cx => ((await row(cx, "SELECT value FROM settings WHERE key = 'BusinessName'")) || {}).value || 'My Cash Book';
const setBusiness = (cx, v) => change(cx, "INSERT INTO settings (key, value) VALUES ('BusinessName', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1", v);
const allUsers = async cx => (await rows(cx, 'SELECT * FROM users ORDER BY n')).map(publicUser);

/* ── Entries ── */
const entryOut = r => ({
  id: r.id, date: r.date, time: r.time, type: r.type, amount: Number(r.amount) || 0, partyName: r.party_name, partyPhone: r.party_phone,
  mode: r.mode, cashPart: Number(r.cash_part) || 0, bankPart: Number(r.bank_part) || 0, category: r.category, notes: r.notes, attachments: parseArray(r.attachments),
  createdByName: r.created_by_name, createdAt: r.created_at, updatedAt: r.updated_at, updatedByName: r.updated_by_name,
});
const PAISE = x => `CAST(ROUND(CAST(${x} AS REAL) * 100) AS INTEGER)`, SIGN = "CASE WHEN type = 'IN' THEN 1 ELSE -1 END";
const SQL_OPEN = `SELECT COALESCE(SUM(${SIGN} * ${PAISE('amount')}), 0) AS total, COALESCE(SUM(${SIGN} * CASE mode WHEN 'Cash' THEN ${PAISE('amount')} WHEN '${SPLIT}' THEN ${PAISE('cash_part')} ELSE 0 END), 0) AS cash FROM entries WHERE deleted = 0 AND date < ?`;
/* Party suggestions: each party's latest name and phone (an entry dated before an earlier-typed one does not count). */
const SQL_PARTIES = `WITH r AS (SELECT n, lower(party_name) AS k, party_name, party_phone, date, MAX(date) OVER (PARTITION BY lower(party_name) ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS seen FROM entries WHERE deleted = 0 AND party_name <> ''),
  g AS (SELECT * FROM r WHERE seen IS NULL OR date >= seen)
  SELECT a.party_name AS name, COALESCE(b.party_phone, '') AS phone FROM (SELECT k, party_name, MAX(n) FROM g GROUP BY k) a LEFT JOIN (SELECT k, party_phone, MAX(n) FROM g WHERE party_phone <> '' GROUP BY k) b ON b.k = a.k`;

/** prev = the entry as it is now: files it already has are not checked again. */
async function cleanEntry(cx, e, prev) {
  const out = {};
  if ('type' in e) { if (e.type !== 'IN' && e.type !== 'OUT') throw new Error('Type must be Cash In or Cash Out.'); out.Type = e.type; }
  if ('amount' in e) { const a = round2(Number(e.amount)); if (!(a > 0)) throw new Error('Enter an amount greater than 0.'); out.Amount = a; }
  if ('date' in e) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.date))) throw new Error('Pick a valid date.'); out.Date = String(e.date); }
  if ('time' in e) out.Time = /^\d{2}:\d{2}$/.test(String(e.time)) ? String(e.time) : '';
  if ('partyName' in e) out.PartyName = String(e.partyName || '').trim().slice(0, 120);
  if ('partyPhone' in e) out.PartyPhone = String(e.partyPhone || '').replace(/[^\d+\- ]/g, '').slice(0, 20);
  if ('mode' in e) {
    out.Mode = MODES.includes(e.mode) ? e.mode : 'Bank';
    if (out.Mode === SPLIT) {
      const c = round2(Number(e.cashPart)), b = round2(Number(e.bankPart));
      if (!(c > 0) || !(b > 0)) throw new Error('Enter both the Cash and the Bank amount.');
      out.CashPart = c; out.BankPart = b; out.Amount = round2(c + b);
    } else { out.CashPart = ''; out.BankPart = ''; }
  }
  if ('category' in e) out.Category = String(e.category || '').trim().slice(0, 60);
  if ('notes' in e) out.Notes = String(e.notes || '').slice(0, 1000);
  if ('attachments' in e) {
    const att = (e.attachments || []).slice(0, 10).map(a => ({ id: String(a.id), name: String(a.name || 'file'), mimeType: String(a.mimeType || '') }));
    const had = prev ? parseArray(prev.attachments).map(a => String(a.id)) : [], fresh = att.map(a => a.id).filter(id => !had.includes(id));
    if (fresh.length) {
      const known = (await rows(cx, 'SELECT id FROM files WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(fresh))).map(r => r.id);
      if (fresh.some(id => !known.includes(id))) throw new Error('Not a Cash Book attachment.');
    }
    out.Attachments = JSON.stringify(att);
  }
  return out;
}
const entryById = (cx, id) => row(cx, 'SELECT * FROM entries WHERE id = ?', String(id));
/** Changes the given fields and returns the entry as it then is. */
function updateEntry(cx, r, fields, by) {
  const set = { updated_at: nowIso(), updated_by_name: by };
  Object.entries(fields).forEach(([k, v]) => { if (COLS[k]) set[COLS[k]] = k === 'Amount' ? Number(v) : String(v); });
  change(cx, `UPDATE entries SET ${Object.keys(set).map(k => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(set), r.id);
  return entryOut({ ...r, ...set });
}
const removeEntry = (cx, id, by) => change(cx, 'UPDATE entries SET deleted = 1, updated_at = ?, updated_by_name = ? WHERE id = ?', nowIso(), by, id);
const addUser = (cx, name, role, pin) => { const salt = uid(); change(cx, 'INSERT INTO users (id, name, role, pin_hash, salt, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)', uid(), name, role, hashPin(pin, salt), salt, nowIso()); };

const actions = {
  maintStatus: maintOn, maintImage: maintPicture,
  async getBootstrap(cx) {
    const users = (await allUsers(cx)).filter(u => u.active);
    // An empty server offers no "create the owner" screen to strangers: the data is copied over instead.
    return { hasOwner: cx.env.ALLOW_BOOTSTRAP !== '1' || users.some(u => u.role === 'OWNER'), business: await business(cx), users };
  },
  async setupOwner(cx, biz, name, pin) {
    await maintStop(cx);
    await write(cx, async () => {
      if (cx.env.ALLOW_BOOTSTRAP !== '1' || await row(cx, "SELECT 1 AS x FROM users WHERE role = 'OWNER' LIMIT 1")) throw new Error('Owner is already set up.');
      name = String(name || '').trim();
      if (!name) throw new Error('Enter your name.');
      addUser(cx, name, 'OWNER', checkPin(pin));
      setBusiness(cx, String(biz || '').trim() || 'My Cash Book');
    });
    return actions.getBootstrap(cx);
  },
  /** from/to: also returns that month's book, so the app opens with one request. */
  async login(cx, userId, pin, from, to) {
    const key = 'pinfail_' + String(userId).slice(0, 100), fails = Number(await kvGet(cx, key)) || 0;
    if (fails >= MAX_TRIES) throw new Error('Too many wrong PINs. Try again in 15 minutes or ask the owner.');
    const u = await row(cx, 'SELECT * FROM users WHERE id = ? AND active = 1', String(userId));
    if (!u) throw new Error('User not found.');
    if (hashPin(String(pin || ''), u.salt) !== u.pin_hash) {
      await countTry(cx, key, LOCK_S);
      const left = MAX_TRIES - fails - 1;
      throw new Error(left > 0 ? 'Wrong PIN. ' + left + ' tries left.' : 'Too many wrong PINs. Try again in 15 minutes.');
    }
    await maintStop(cx, u);
    const token = uuid() + uuid(), now = Date.now();
    await cx.db.batch([
      cx.db.prepare('DELETE FROM kv WHERE key = ? OR exp < ?').bind(key, now), cx.db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso()), cx.db.prepare('DELETE FROM rids WHERE at < ?').bind(now - 864e5),
      cx.db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(token, u.id, nowIso(), new Date(now + SESSION_MS).toISOString()),
    ]);
    const out = { token, user: publicUser(u), business: await business(cx) };
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(from)) && /^\d{4}-\d{2}-\d{2}$/.test(String(to))) out.book = await actions.getBook(cx, token, from, to);
    return out;
  },
  async logout(cx, token) { await cx.db.prepare('DELETE FROM sessions WHERE token = ?').bind(String(token || '')).run(); return true; },
  async resume(cx, token) { const u = await auth(cx, token); return { user: publicUser(u), business: await business(cx) }; },

  async getBook(cx, token, from, to) {
    const me = await auth(cx, token), all = me.role === 'OWNER' || await granted(cx, 'requests.approve'), q = (s, ...a) => cx.db.prepare(s).bind(...a);
    from = String(from); to = String(to);
    const [open, list, parties, reqs, biz] = (await cx.db.batch([
      q(SQL_OPEN, from), q('SELECT * FROM entries WHERE deleted = 0 AND date >= ? AND date <= ? ORDER BY n', from, to), q(SQL_PARTIES),
      q("SELECT COUNT(*) AS c FROM edit_requests WHERE status = 'PENDING' AND (?1 = 1 OR requested_by = ?2)", all ? 1 : 0, me.id), q("SELECT value FROM settings WHERE key = 'BusinessName'"),
    ])).map(r => r.results);
    const o = open[0], key = e => e.date + e.time + e.createdAt;
    return {
      from, to, opening: o.total / 100, entries: list.map(entryOut).sort((a, b) => key(a).localeCompare(key(b))),
      openingCash: o.cash / 100, openingBank: (o.total - o.cash) / 100,
      parties: parties.map(p => ({ name: p.name, phone: p.phone })).sort((a, b) => a.name.localeCompare(b.name)),
      pendingRequests: reqs[0].c, modes: MODES, user: { id: me.id, name: me.name, role: me.role }, business: (biz[0] || {}).value || 'My Cash Book',
    };
  },
  /** A new entry (owner or staff), or a direct edit of an existing one (owner only). */
  saveEntry: (cx, token, e) => write(cx, async () => {
    const me = await auth(cx, token);
    e = e || {};
    if (e.id) {
      if (me.role !== 'OWNER' && !(await granted(cx, 'book.change'))) throw new Error('Staff cannot edit entries directly. Send an Edit Request.');
      const r = await entryById(cx, e.id);
      if (!r) throw new Error('Entry not found.');
      return updateEntry(cx, r, await cleanEntry(cx, e, r), me.name);
    }
    // The app makes the ID, so the same save sent again after a bad connection returns the first one.
    const cid = /^c[\w-]{8,40}$/.test(String(e.clientId || '')) ? String(e.clientId) : '', done = cid && await entryById(cx, cid);
    if (done) return entryOut(done);
    const f = await cleanEntry(cx, { time: '', partyName: '', partyPhone: '', mode: 'Bank', category: '', notes: '', attachments: [], ...e, date: e.date || today(cx) });
    if (!f.Type || !f.Amount) throw new Error('Type and amount are required.');
    const r = { id: cid || uid(), created_by: me.id, created_by_name: me.name, created_at: nowIso(), updated_at: '', updated_by_name: '' };
    Object.entries(COLS).forEach(([k, c]) => { r[c] = k === 'Amount' ? f[k] : String(f[k] ?? ''); });
    change(cx, `INSERT INTO entries (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`, ...Object.values(r));
    return entryOut(r);
  }),
  deleteEntry: (cx, token, id) => write(cx, async () => {
    const me = await auth(cx, token, true, 'book.change'), r = await entryById(cx, id);
    if (!r) throw new Error('Entry not found.');
    removeEntry(cx, r.id, me.name);
    return true;
  }),

  /** The file itself came through /upload; here it is only checked and named. */
  async uploadAttachment(cx, token, a) {
    const me = await auth(cx, token); a = a || {};
    const f = await row(cx, 'SELECT * FROM files WHERE id = ? AND employee_id = ?', String(a.upload || ''), me.id);
    if (!f) throw new Error('The upload was lost. Add the file again.');
    if (!/^image\//.test(f.mime) && f.mime !== 'application/pdf') throw new Error('Only photos and PDF files can be attached.');
    return { id: f.id, name: String(a.name || 'file').replace(/[\\/]/g, '_').slice(0, 100), mimeType: f.mime };
  },

  async createEditRequest(cx, token, entryId, action, changes, reason) {
    const me = await auth(cx, token);
    reason = String(reason || '').trim();
    if (!reason) throw new Error('Please write what was wrong.');
    if (action !== 'EDIT' && action !== 'DELETE') throw new Error('Bad request type.');
    return write(cx, async () => {
      const ent = await row(cx, 'SELECT * FROM entries WHERE id = ? AND deleted = 0', String(entryId));
      if (!ent) throw new Error('Entry not found.');
      const ch = action === 'EDIT' ? await cleanEntry(cx, changes || {}, ent) : {};
      if (action === 'EDIT') {
        Object.keys(ch).forEach(k => { if (String(ch[k]) === String(ent[COLS[k]])) delete ch[k]; }); // only what really changes
        if (!Object.keys(ch).length) throw new Error('Nothing was changed.');
      }
      if (await row(cx, "SELECT 1 AS x FROM edit_requests WHERE status = 'PENDING' AND entry_id = ?", ent.id)) throw new Error('This entry already has a pending request.');
      change(cx, "INSERT INTO edit_requests (id, entry_id, action, changes, reason, requested_by, requested_by_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)", uid(), ent.id, action, JSON.stringify(ch), reason.slice(0, 500), me.id, me.name, nowIso());
      return true;
    });
  },
  async listEditRequests(cx, token) {
    const me = await auth(cx, token), all = me.role === 'OWNER' || await granted(cx, 'requests.approve') ? 1 : 0;
    const list = await rows(cx, "SELECT * FROM edit_requests WHERE ?1 = 1 OR requested_by = ?2 ORDER BY status <> 'PENDING', created_at DESC, n LIMIT 200", all, me.id);
    const ents = {}; (await rows(cx, 'SELECT * FROM entries WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(list.map(r => r.entry_id)))).forEach(e => { ents[e.id] = entryOut(e); });
    return list.map(r => ({ id: r.id, entryId: r.entry_id, action: r.action, changes: parseJson(r.changes, {}), reason: r.reason, requestedByName: r.requested_by_name, status: r.status,
      reviewedByName: r.reviewed_by_name, reviewNote: r.review_note, createdAt: r.created_at, reviewedAt: r.reviewed_at, entry: ents[r.entry_id] || null }));
  },
  reviewEditRequest: (cx, token, requestId, approve, note) => write(cx, async () => {
    const me = await auth(cx, token, true, 'requests.approve'), req = await row(cx, 'SELECT * FROM edit_requests WHERE id = ?', String(requestId));
    if (!req) throw new Error('Request not found.');
    if (req.status !== 'PENDING') throw new Error('This request was already ' + req.status.toLowerCase() + '.');
    if (approve) {
      const ent = await entryById(cx, req.entry_id);
      if (!ent) throw new Error('The entry no longer exists.');
      if (req.action === 'DELETE') removeEntry(cx, ent.id, me.name + ' (request)');
      else updateEntry(cx, ent, parseJson(req.changes, {}), me.name + ' (request by ' + req.requested_by_name + ')');
    }
    change(cx, 'UPDATE edit_requests SET status = ?, reviewed_by_name = ?, review_note = ?, reviewed_at = ? WHERE id = ?', approve ? 'APPROVED' : 'REJECTED', me.name, String(note || '').slice(0, 300), nowIso(), req.id);
    return true;
  }),

  async listUsers(cx, token) { await auth(cx, token, true); return allUsers(cx); },
  /** u = { id?, name, role: 'STAFF' | 'OWNER', pin?, active } */
  async saveUser(cx, token, u) {
    await write(cx, async () => {
      const me = await auth(cx, token, true), name = String((u = u || {}).name || '').trim(), role = u.role === 'OWNER' ? 'OWNER' : 'STAFF';
      if (!name) throw new Error('Enter a name.');
      if (!u.id) return addUser(cx, name, role, checkPin(u.pin));
      const r = await row(cx, 'SELECT * FROM users WHERE id = ?', String(u.id)), active = u.active !== false;
      if (!r) throw new Error('User not found.');
      if (r.id === me.id && (role !== 'OWNER' || !active)) throw new Error('You cannot remove your own owner access.');
      const salt = u.pin ? uid() : r.salt, hash = u.pin ? hashPin(checkPin(u.pin), salt) : r.pin_hash;
      change(cx, 'UPDATE users SET name = ?, role = ?, active = ?, salt = ?, pin_hash = ? WHERE id = ?', name, role, active ? 1 : 0, salt, hash, r.id);
      if (u.pin) change(cx, 'DELETE FROM kv WHERE key = ?', 'pinfail_' + r.id);
    });
    return allUsers(cx);
  },
  changeMyPin: (cx, token, oldPin, newPin) => write(cx, async () => {
    const me = await auth(cx, token);
    if (hashPin(String(oldPin || ''), me.salt) !== me.pin_hash) throw new Error('Current PIN is wrong.');
    const salt = uid();
    change(cx, 'UPDATE users SET salt = ?, pin_hash = ? WHERE id = ?', salt, hashPin(checkPin(newPin), salt), me.id);
    return true;
  }),
  async saveBusinessName(cx, token, name) {
    await auth(cx, token, true);
    name = String(name || '').trim();
    if (!name) throw new Error('Enter a name.');
    await write(cx, async () => setBusiness(cx, name.slice(0, 80)));
    return name;
  },
};
/** A bill photo or PDF, for anyone logged in to the Cash Book. */
async function findFile(cx, token, id) {
  await auth(cx, token);
  const f = await row(cx, 'SELECT * FROM files WHERE id = ?', String(id || ''));
  if (!f) throw new Error('Not a Cash Book attachment.');
  return { fileId: f.id, name: f.name, mime: f.mime };
}

const app = {
  /** Signing in from portals.travalate.workers.dev (shared/portal.js). */
  portal: {
    list: async cx => (await allUsers(cx)).filter(u => u.active).map(u => ({ id: u.id, name: u.name, role: u.role === 'OWNER' ? 'Owner' : 'Staff' })),
    async login(cx, id, token) {
      await cx.db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(token, id, nowIso(), new Date(Date.now() + SESSION_MS).toISOString()).run();
      return { local: { cashbook_token: token, cb_last: null } }; // cb_last: whose name the page shows before the server answers
    },
  },
  rights: { cat, id: 's.user_id', get: async (cx, id) => { const u = await row(cx, 'SELECT role FROM users WHERE id = ?', id); return u && { role: u.role, perms: [] }; }, set: (cx, id, n) => change(cx, 'UPDATE users SET role = ? WHERE id = ?', n.role, id) }, // set in Portals: People → Permissions
  name: 'Cash Book', user: auth, file: (cx, token, q) => findFile(cx, token, q('id')),
  api: pick(actions, 'maintStatus maintImage getBootstrap setupOwner login logout resume getBook saveEntry deleteEntry uploadAttachment createEditRequest listEditRequests reviewEditRequest listUsers saveUser changeMyPin saveBusinessName'),
  reads: 'maintStatus maintImage getBootstrap resume getBook uploadAttachment listEditRequests listUsers login logout',
  sheets: {
    Users: { table: 'users', key: 'ID', secret: ['PinHash', 'Salt'], cols: { ID: 'id', Name: 'name', Role: 'role', PinHash: 'pin_hash', Salt: 'salt', Active: ['active', 'bool'], CreatedAt: 'created_at' } },
    Sessions: { table: 'sessions', key: 'Token', private: true, pages: 'offset', cols: { Token: 'token', UserId: 'user_id', CreatedAt: 'created_at', ExpiresAt: 'expires_at' } },
    Entries: { table: 'entries', key: 'ID', files: ['Attachments'], cols: { ID: 'id', Date: ['date', 'date'], Time: ['time', 'clock'], Type: 'type', Amount: ['amount', 'num'], PartyName: 'party_name', PartyPhone: 'party_phone', Mode: 'mode', Category: 'category', Notes: 'notes', Attachments: ['attachments', 'json', '[]'],
      CreatedBy: 'created_by', CreatedByName: 'created_by_name', CreatedAt: 'created_at', UpdatedAt: 'updated_at', UpdatedByName: 'updated_by_name', Deleted: ['deleted', 'bool'], CashPart: 'cash_part', BankPart: 'bank_part' } },
    EditRequests: { table: 'edit_requests', key: 'ID', files: ['Changes'], cols: { ID: 'id', EntryId: 'entry_id', Action: 'action', Changes: ['changes', 'json', '{}'], Reason: 'reason', RequestedBy: 'requested_by', RequestedByName: 'requested_by_name', Status: 'status', ReviewedByName: 'reviewed_by_name', ReviewNote: 'review_note', CreatedAt: 'created_at', ReviewedAt: 'reviewed_at' } },
    Settings: { table: 'settings', key: 'Key', cols: { Key: 'key', Value: 'value' } },
  },
};
export default server(app);
export const PortalLink = portalLink(app);
