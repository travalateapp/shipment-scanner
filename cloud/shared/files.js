// Photos, voice notes and documents: kept in R2 (was a Drive folder), only opened through the app.
import { change, rows, unb64, uuid } from './lib.js';

export const MAX_FILE = 8 * 1024 * 1024;
const cleanName = (name, kind) => String(name || (kind === 'voice' ? 'voice-note' : 'file')).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);

/** Stores one file. Until a message or task uses it, it is removed again after a day. */
export async function storeFile(cx, emp, body, size, name, mime) {
  if (!size) throw new Error('A file was empty: ' + name);
  if (size > MAX_FILE) throw new Error(name + ' is too big (8 MB at most).');
  const f = { id: uuid(), name: cleanName(name), mime: String(mime || 'application/octet-stream').slice(0, 100), size };
  await cx.env.FILES.put(f.id, body, { httpMetadata: { contentType: f.mime } });
  await cx.db.prepare('INSERT INTO files (id, employee_id, name, mime, size, at) VALUES (?, ?, ?, ?, ?, ?)').bind(f.id, emp.id, f.name, f.mime, size, Date.now()).run();
  return f;
}
/** att = [{ kind, name, mime, upload (id from /upload) or data (base64), thumb, dur }] → what is saved with the message. */
export async function takeFiles(cx, emp, att) {
  att = (Array.isArray(att) ? att : []).slice(0, 10);
  if (!att.length) return [];
  const ids = att.map(a => a.upload).filter(Boolean).map(String);
  const found = ids.length ? await rows(cx, 'SELECT * FROM files WHERE used = 0 AND employee_id = ? AND id IN (SELECT value FROM json_each(?))', emp.id, JSON.stringify(ids)) : [];
  const out = [];
  for (const a of att) {
    const kind = ['image', 'voice', 'file'].includes(a.kind) ? a.kind : 'file';
    const name = cleanName(a.name, kind), mime = String(a.mime || 'application/octet-stream').slice(0, 100);
    let f;
    if (a.upload) {
      f = found.find(x => x.id === String(a.upload));
      if (!f) throw new Error('The upload of ' + name + ' was lost. Add the file again.');
    } else {
      const bytes = unb64(String(a.data || '').replace(/^data:[^,]*,/, ''));
      f = await storeFile(cx, emp, bytes, bytes.length, name, mime);
    }
    const thumb = /^data:image\/(jpeg|png|webp);base64,/.test(String(a.thumb || '')) && String(a.thumb).length < 40000 ? String(a.thumb) : '';
    out.push({ kind, name, mime, size: f.size, fileId: f.id, thumb, dur: Math.min(3600, Number(a.dur) || 0) });
  }
  return out;
}
/** Inside write(): these files now belong to a message or task. */
export const keepFiles = (cx, att) => { if (att.length) change(cx, 'UPDATE files SET used = 1 WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(att.map(a => a.fileId))); };
/** Inside write(): removed for good 30 days from now (like Drive's bin). */
export const dropFiles = (cx, att) => { if (att.length) change(cx, 'UPDATE files SET delete_at = ? WHERE id IN (SELECT value FROM json_each(?))', Date.now() + 30 * 864e5, JSON.stringify(att.map(a => a.fileId))); };
export async function openStored(cx, a) {
  const o = await cx.env.FILES.get(a.fileId);
  if (!o) throw new Error('That file is no longer there.');
  return o;
}
export async function cleanFiles(cx) {
  const old = await rows(cx, 'SELECT id FROM files WHERE delete_at < ?1 UNION SELECT id FROM files WHERE used = 0 AND at < ?2 LIMIT 100', Date.now(), Date.now() - 864e5);
  if (!old.length) return;
  const ids = old.map(r => r.id);
  await cx.env.FILES.delete(ids);
  await cx.db.prepare('DELETE FROM files WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).run();
}
