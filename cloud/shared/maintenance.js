// Maintenance Mode: one switch for all the apps, turned on and off by Pramil in TravalBook → Admin → Maintenance.
// The apps still on Google read it from the "Travalate Maintenance" Sheet, so that Sheet stays the master: a change is
// first written there (through google/Bridge.gs) and then kept in this database, where every request checks it.
import { metas, parseJson, setMeta, write } from './lib.js';

export const MAINT_MSG = 'Maintenance Mode On – Mark 8 in Production'; // the pages look for this text
export const PICTURE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
/** Added to the login check, so the lock costs no extra trip to the database. */
export const maintSql = "(SELECT value FROM meta WHERE key = 'maint_on') AS s_maint";
// Other apps read TravalBook's database (binding MAINT_DB), so the switch reaches them at once.
const where = cx => (cx.env.MAINT_DB ? { db: cx.env.MAINT_DB } : cx);
export const maintOn = async cx => (await metas(where(cx), 'maint_on')).maint_on === '1';
export const maintPicture = async cx => (await metas(where(cx), 'maint_pic')).maint_pic || '';
/** Stops everyone but Pramil while Maintenance Mode is on. */
export async function maintStop(cx, employeeId) {
  if (!isPramil(cx, employeeId) && await maintOn(cx)) throw new Error(MAINT_MSG);
}
export const isPramil = (cx, employeeId) => !!cx.env.MAINT_USER && employeeId === cx.env.MAINT_USER;

/** Calls google/Bridge.gs (reset emails and the maintenance Sheet: things only a Google account can do). */
export async function bridge(cx, what) {
  if (!cx.env.BRIDGE_URL || !cx.env.BRIDGE_SECRET) throw new Error('The Google bridge is not set up yet (see README).');
  const r = await fetch(cx.env.BRIDGE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: cx.env.BRIDGE_SECRET, ...what }), signal: AbortSignal.timeout(25000) });
  const out = parseJson(await r.text(), null);
  if (!out || !out.ok) throw new Error('The Google bridge did not answer.');
  return out;
}
const keep = (cx, on) => write(cx, async () => { setMeta(cx, 'maint_on', on ? '1' : '0'); setMeta(cx, 'maint_at', Date.now()); });

export async function switchMaintenance(cx, on) {
  let now;
  try { now = (await bridge(cx, { do: 'setMaintenance', on })).on; } catch {
    // The answer may have been lost on the way back: look at what the Sheet says now.
    try { now = (await bridge(cx, { do: 'maintenance' })).on; } catch { throw new Error('The switch for the other apps could not be reached. Try again in a minute.'); }
    if (now !== on) throw new Error('The switch for the other apps did not change. Try again.');
  }
  await keep(cx, now);
  return now;
}
export async function savePicture(cx, dataUrl) {
  await bridge(cx, { do: 'setPicture', picture: dataUrl });
  await write(cx, async () => { setMeta(cx, 'maint_pic', dataUrl); });
  return dataUrl;
}
/** Every 5 minutes: follows the Sheet, so typing ON or OFF there by hand still works. Not reachable = stays as it was. */
export async function syncMaintenance(cx) {
  if (!cx.env.BRIDGE_URL || new Date().getUTCMinutes() % 5) return;
  const m = await metas(cx, 'maint_on', 'maint_at', 'maint_pic'), first = m.maint_pic === undefined;
  const got = await bridge(cx, { do: 'maintenance', picture: first });
  if (!first && (m.maint_on === '1') === got.on) return;
  await write(cx, async () => {
    if ((await metas(cx, 'maint_at')).maint_at !== m.maint_at) return; // Pramil changed it while we were asking
    setMeta(cx, 'maint_on', got.on ? '1' : '0');
    if (first) setMeta(cx, 'maint_pic', PICTURE.test(got.picture || '') ? got.picture : '');
  });
}
