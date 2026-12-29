// Talks to the Control Room, with the key that its page gave to this browser.
export const CONTROL = 'https://control.travalate.workers.dev';
export const key = async () => (await chrome.storage.local.get('control')).control?.key || '';
export async function control(body) {
  const k = await key(); if (!k) throw new Error('This browser is not connected to the Control Room.');
  const r = await fetch(CONTROL + '/collect', { method: 'POST', credentials: 'omit', headers: { Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) }), j = await r.json();
  if (j.gone) await chrome.storage.local.remove('control'); // the computer was removed on the page
  if (!j.ok) throw new Error(j.error); return j;
}
