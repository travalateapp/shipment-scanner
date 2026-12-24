// Admin → More: settings PIN, Production app link, Firebase files.
import { change, countTry, dropMeta, hashPassword, kvDel, kvGet, kvPut, metas, parseJson, row, seal, setMeta, tooMany, unseal, uuid, write } from '../../../shared/lib.js';
import { requireAdmin } from './people.js';
import { accessToken, pushNow } from '../../../shared/firebase.js';
import { productionCall } from './chat.js';

const PUSH_APP_ID = 'com.travalate.dailytask';
const pinKey = token => 'pinok_' + String(token).slice(0, 200), triesKey = emp => 'pintries_' + emp.id;

async function requirePin(cx, token) {
  const emp = await requireAdmin(cx, token);
  if (!(await kvGet(cx, pinKey(token)))) throw new Error('Enter the settings PIN first.');
  return emp;
}
export async function settingsPinStatus(cx, token) {
  await requireAdmin(cx, token);
  return { set: !!(await metas(cx, 'SETTINGS_PIN')).SETTINGS_PIN, unlocked: !!(await kvGet(cx, pinKey(token))) };
}
async function pinMatches(cx, pin) {
  const [salt, hash] = String((await metas(cx, 'SETTINGS_PIN')).SETTINGS_PIN || '').split(':');
  return !!hash && (await hashPassword(String(pin || ''), salt)) === hash;
}
async function checkPin(cx, emp, pin, wrong) {
  if (await tooMany(cx, triesKey(emp), 5)) throw new Error('Too many wrong PINs. Try again in 15 minutes.');
  if (await pinMatches(cx, pin)) return kvDel(cx, triesKey(emp));
  await countTry(cx, triesKey(emp), 900);
  throw new Error(wrong + (await tooMany(cx, triesKey(emp), 5) ? ' Locked for 15 minutes.' : ''));
}
export async function unlockSettings(cx, token, pin) {
  await checkPin(cx, await requireAdmin(cx, token), pin, 'Wrong PIN.');
  await kvPut(cx, pinKey(token), '1', 900);
  return settingsPinStatus(cx, token);
}
export async function setSettingsPin(cx, token, oldPin, newPin) {
  const emp = await requireAdmin(cx, token);
  if ((await metas(cx, 'SETTINGS_PIN')).SETTINGS_PIN) await checkPin(cx, emp, oldPin, 'The current PIN is wrong.');
  if (!/^\d{4,8}$/.test(String(newPin || ''))) throw new Error('The PIN must be 4 to 8 digits.');
  const salt = uuid(), hash = await hashPassword(String(newPin), salt);
  await write(cx, async () => setMeta(cx, 'SETTINGS_PIN', salt + ':' + hash));
  await kvPut(cx, pinKey(token), '1', 900);
  return settingsPinStatus(cx, token);
}
export async function lockSettings(cx, token) { await kvDel(cx, pinKey(token)); return true; }

export async function getProductionLink(cx, token) {
  await requirePin(cx, token);
  const m = await metas(cx, 'PROD_URL', 'PROD_SECRET');
  return { url: m.PROD_URL || '', connected: !!(m.PROD_URL && m.PROD_SECRET) };
}
export async function setProductionLink(cx, token, url, secret) {
  await requirePin(cx, token);
  url = String(url || '').trim(); secret = String(secret || '').trim();
  if (!url) await write(cx, async () => { dropMeta(cx, 'PROD_URL'); dropMeta(cx, 'PROD_SECRET'); });
  else {
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('Paste the Production app\'s web-app link (https://script.google.com/…/exec).');
    const saved = (await metas(cx, 'PROD_SECRET')).PROD_SECRET;
    if (secret ? secret.length < 12 : !saved) throw new Error('Enter the secret (at least 12 characters).');
    const sealed = secret ? await seal(cx, secret) : saved;
    await productionCall(cx, { action: 'skus' }, { url, secret: secret || await unseal(cx, saved) }); // only saved when it answers
    await write(cx, async () => { setMeta(cx, 'PROD_URL', url); setMeta(cx, 'PROD_SECRET', sealed); change(cx, "DELETE FROM kv WHERE key = 'prod_skus'"); });
  }
  return getProductionLink(cx, token);
}

export async function getPushSettings(cx, token) {
  await requirePin(cx, token);
  const m = await metas(cx, 'PUSH_CLIENT', 'PUSH_SA', 'PUSH_WEB', 'PUSH_PROJECT');
  const d = await row(cx, 'SELECT COUNT(*) AS phones, COUNT(DISTINCT employee_id) AS people FROM devices');
  return { client: !!m.PUSH_CLIENT, server: !!m.PUSH_SA, web: !!m.PUSH_WEB, iphoneLink: cx.env.IPHONE_URL || '', project: m.PUSH_CLIENT ? JSON.parse(m.PUSH_CLIENT).projectId : m.PUSH_PROJECT || '', phones: d.phones, people: d.people };
}
/** Checks everything first and saves only when all of it fits together. */
export async function savePushSettings(cx, token, googleServicesText, serviceAccountText, clear, webConfigText, vapidKey) {
  await requirePin(cx, token);
  const names = ['PUSH_CLIENT', 'PUSH_SA', 'PUSH_WEB', 'PUSH_PROJECT'];
  if (clear) { await write(cx, async () => { names.forEach(n => dropMeta(cx, n)); change(cx, "DELETE FROM kv WHERE key = 'push_at'"); }); return getPushSettings(cx, token); }
  const parse = (txt, what) => { try { return JSON.parse(txt); } catch { throw new Error('That is not the ' + what + ' file (it must be a .json file).'); } };
  const m = await metas(cx, ...names), save = {};
  let client = parseJson(m.PUSH_CLIENT, null), project = m.PUSH_PROJECT || '', web = parseJson(m.PUSH_WEB, null);
  if (String(googleServicesText || '').trim()) {
    const g = parse(googleServicesText, 'google-services.json'), pi = g.project_info || {};
    const cl = (g.client || []).find(c => c.client_info && c.client_info.android_client_info && c.client_info.android_client_info.package_name === PUSH_APP_ID);
    if (!pi.project_id || !pi.project_number) throw new Error('That is not a google-services.json file from Firebase.');
    if (!cl) throw new Error('This google-services.json has no Android app "' + PUSH_APP_ID + '". In Firebase, add an Android app with exactly that package name, then download the file again.');
    const key = ((cl.api_key || [])[0] || {}).current_key;
    if (!key || !cl.client_info.mobilesdk_app_id) throw new Error('This google-services.json is missing its keys — download it again from Firebase.');
    client = { apiKey: key, appId: cl.client_info.mobilesdk_app_id, projectId: pi.project_id, senderId: String(pi.project_number) };
    save.PUSH_CLIENT = JSON.stringify(client);
  }
  let sa = null;
  if (String(serviceAccountText || '').trim()) {
    const a = parse(serviceAccountText, 'service-account key');
    if (a.type !== 'service_account' || !a.private_key || !a.client_email || !a.project_id) throw new Error('That is not a service-account key. In Firebase: Project settings → Service accounts → Generate new private key.');
    sa = { project_id: a.project_id, client_email: a.client_email, private_key: a.private_key };
    project = a.project_id; save.PUSH_PROJECT = project; save.PUSH_SA = await seal(cx, JSON.stringify(sa));
  }
  if (String(webConfigText || '').trim() || String(vapidKey || '').trim()) {
    let cfg = (web && web.config) || null;
    if (String(webConfigText || '').trim()) {
      const txt = String(webConfigText), pick = k => { const x = new RegExp('["\']?' + k + '["\']?\\s*:\\s*["\']([^"\']+)["\']').exec(txt); return x ? x[1] : ''; };
      cfg = { apiKey: pick('apiKey'), authDomain: pick('authDomain'), projectId: pick('projectId'), storageBucket: pick('storageBucket'), messagingSenderId: pick('messagingSenderId'), appId: pick('appId') };
      if (!cfg.apiKey || !cfg.projectId || !cfg.messagingSenderId || !/:web:/.test(cfg.appId)) throw new Error('Paste the whole firebaseConfig = { … } of a Firebase *Web* app (its appId contains ":web:").');
    }
    const key = String(vapidKey || '').trim() || (web && web.vapidKey) || '';
    if (key && !/^[A-Za-z0-9_-]{80,100}$/.test(key)) throw new Error('The Web Push key should be the long "Key pair" text from Cloud Messaging → Web Push certificates.');
    web = { config: cfg, vapidKey: key }; save.PUSH_WEB = JSON.stringify(web);
  }
  if (web && web.config && project && web.config.projectId !== project) throw new Error('The web-app settings are from a different Firebase project (' + web.config.projectId + ') than the service-account key (' + project + ').');
  if (client && project && client.projectId !== project) throw new Error('The two files are from different Firebase projects (' + client.projectId + ' and ' + project + '). Use files from the same project.');
  if (sa) await accessToken(cx, sa, true); // fails here, with a clear message, if the key does not work
  if (Object.keys(save).length) await write(cx, async () => { Object.entries(save).forEach(([k, v]) => setMeta(cx, k, v)); });
  return getPushSettings(cx, token);
}
export async function testPush(cx, token) {
  const emp = await requirePin(cx, token);
  const res = await pushNow(cx, [emp.id], '🔔 Test notification', 'Push notifications work on this phone.', { kind: 'test' });
  if (!res.phones) throw new Error('Your account has no phone signed up for pushes yet. Open the TravalBook Android app (newest version), allow notifications, then try again.');
  return res;
}
