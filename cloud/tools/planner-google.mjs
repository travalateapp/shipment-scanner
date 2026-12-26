// After the Planner's move its old Apps Script project keeps three jobs: the Blinkit Sheet follows the app (google-follow/Follow.gs), RO cells
// stay locked (guardRoEdits), and the Production App's questions are passed on. Everything else says that the Planner has moved.
//   node cloud/tools/planner-google.mjs <folder>   used by deploy-blinkit-planner.yml: exit 0 = the project had moved and is up to date again,
//                                                  exit 3 = not moved (the workflow goes on as before)
// The key itself is only in Cloudflare; the project holds its fingerprint (whoever may edit the Sheet can read the script).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wrap } from './build-gas.mjs';
const at = f => new URL(f, import.meta.url), text = f => readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n'), PLANNER = '../../blinkit-planner-app/Planner.gs';
export const NEW = 'https://planner.travalate.workers.dev', EXTRA = ['PlannerFollower', 'PlannerRules'], MAIN = 'Planner', original = () => text(PLANNER), print = key => createHash('sha256').update(key).digest('hex');
/** { file name without ending: content }. closed: during the switch, when the new server does not answer yet. */
export function files({ fingerprint, closed }) {
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('No fingerprint of the key.');
  const names = [...text(PLANNER).match(/API_FUNCTIONS = \{([^}]*)\}/)[1].replace(/\/\/.*$/gm, '').matchAll(/\w+/g)].map(m => m[0]);
  const post = text('../google-follow/PlannerPost.gs.txt').replace('__KEY__', fingerprint).replace('__CLOSED__', String(closed === true)).replaceAll('__NEW__', NEW);
  const main = text('../google-mover/moved.gs.txt').replace('__POST__', () => post).replace('__RELOAD__', 'null').replace('__AT__', '0').replace('__HOW__', 'Please open the app again. On a computer open __NEW__').replaceAll('__NAME__', 'Planner').replaceAll('__NEW__', NEW).replace('__FOLDER__/Code.gs', 'blinkit-planner-app/Planner.gs')
    .replace(/nothing here can read or change the Sheet\./, 'here the Sheet only follows the app.').replace('__STUBS__', () => names.map(n => `function ${n}() { throw new Error(MOVED); }`).concat(['cleanupDeliveredROs', 'dailyTidy', 'syncFromShipmentManager'].map(n => `function ${n}() {} // now done by the app itself`)).join('\n'));
  const none = s => s.replace(/, (DriveApp|ScriptApp|MailApp)(?=[,\s])/g, ''); // the project has no permission for these and needs none
  return { Planner: main, PlannerFollower: `// Made by tools/planner-google.mjs from cloud/google-follow/Follow.gs. Do not edit here.\nvar FOLLOWER_ = (function () {\n${text('../google-follow/Follow.gs')}\nreturn follow_;\n})();\n`,
    PlannerRules: '// Made by tools/planner-google.mjs from blinkit-planner-app/Planner.gs. Do not edit here.\n' + none(wrap('planner', at(PLANNER).pathname, 'function plannerRules_')) + '\n' };
}
export const nameIn = (dir, n) => join(dir, n + (existsSync(join(dir, n + '.gs')) ? '.gs' : '.js'));
export function put(dir, what) { for (const [n, t] of Object.entries(what)) writeFileSync(nameIn(dir, n), t); }
export function takeOut(dir) { for (const n of EXTRA) rmSync(nameIn(dir, n), { force: true }); }
export const keyIn = dir => (existsSync(nameIn(dir, 'Planner')) && (readFileSync(nameIn(dir, 'Planner'), 'utf8').match(/FOLLOW_KEY = '([0-9a-f]{64})'/) || [])[1]) || '';
if (process.argv[1] && import.meta.url.endsWith('/' + process.argv[1].split('/').pop())) {
  const dir = process.argv[2], k = keyIn(dir); if (!k) { console.log('The Planner is still on Google.'); process.exit(3); }
  if (/FOLLOW_CLOSED = true/.test(readFileSync(nameIn(dir, 'Planner'), 'utf8'))) { console.log('::error::The Planner is just being moved. Try again later.'); process.exit(1); }
  put(dir, files({ fingerprint: k })); console.log('The Planner has moved: only the part that follows it is updated.');
}
