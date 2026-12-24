// Admin → Maintenance: the switch and the picture for all the apps. Only Pramil.
import { isPramil, maintOn, PICTURE, savePicture, switchMaintenance } from '../../../shared/maintenance.js';
import { metas } from '../../../shared/lib.js';
import { requireSession } from './people.js';

export const maintStatus = maintOn;
/** The uploaded picture (a data: link), or '' for the built-in drawing. Shown before anyone logs in. */
export const maintImage = async cx => (await metas(cx, 'maint_pic')).maint_pic || '';
async function onlyPramil(cx, token) {
  if (!isPramil(cx, (await requireSession(cx, token)).id)) throw new Error('Only Pramil can do this.');
  // The test copy must never close the real apps.
  if ((await metas(cx, 'live')).live !== '1') throw new Error('This is still the test copy. Use the switch in the TravalBook your team uses now.');
}
export async function setMaintenance(cx, token, on) {
  await onlyPramil(cx, token);
  return switchMaintenance(cx, !!on);
}
export async function setMaintenanceImage(cx, token, dataUrl) {
  await onlyPramil(cx, token);
  const v = String(dataUrl || '');
  if (v && !PICTURE.test(v)) throw new Error('Choose a PNG or JPG picture.');
  if (v.length > 95000) throw new Error('This picture is too big. Choose a smaller one.');
  return savePicture(cx, v);
}
