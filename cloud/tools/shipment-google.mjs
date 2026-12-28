// After the Shipment Manager's move its old Apps Script project keeps these jobs: its Sheet follows the app (google-follow/Follow.gs), and the
// Planner's Dummy RO Invoice and the daily portal scrape are passed on. Everything else says that the app has moved.
//   node cloud/tools/shipment-google.mjs <folder>   used by the deploy: exit 0 = moved and up to date again, 3 = not moved (the deploy goes on as before)
// The key itself is only in Cloudflare; the project holds its fingerprint.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const at = f => new URL(f, import.meta.url), text = f => readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n'), CODE = '../../shipment-app/Code.gs';
export const NEW = 'https://shipment.travalate.workers.dev', MAIN = 'Code', EXTRA = ['ShipmentFollower'];
export function files({ fingerprint, closed }) {
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('No fingerprint of the key.');
  const code = text(CODE), names = [...code.match(/PAGE_API_ = \{([^}]*)\}/)[1].replace(/\/\/.*$/gm, '').matchAll(/\w+/g)].map(m => m[0]), qc = /QC_TRACKER_SS_ID = "([^"]+)"/.exec(code)[1], check2 = text('../apps/shipment/check.js').split('/*CHECK2*/')[1].split('/*END*/')[0];
  const post = text('../google-follow/ShipmentPost.gs.txt').replace('__KEY__', fingerprint).replace('__CLOSED__', String(closed === true)).replaceAll('__SECOND__', qc).replaceAll('__NEW__', NEW);
  const main = text('../google-mover/moved.gs.txt').replace('function doGet()', 'function movedPage_()').replace('__POST__', () => post).replace('__RELOAD__', 'null').replace('__AT__', '0').replace('__HOW__', 'Please open the app again. On a computer open __NEW__').replaceAll('__NAME__', 'Shipment Manager').replaceAll('__NEW__', NEW).replace('__FOLDER__', 'shipment-app')
    .replace(/nothing here can read or change the Sheet\./, 'here the Sheet only follows the app.')
    // Also the names that the other files of this project use (reorder sidebar, clean-up): they must not write into tabs that belong to the app now.
    .replace('__STUBS__', () => [...new Set([...names, 'ensurePoSheet_', 'fullyCancelPo_'])].filter(n => n !== 'getBlinkitWarehouses').map(n => `function ${n}() { throw new Error(MOVED); }`).concat(warehouses(code), 'function archiveQcDnPdfs() {} // now done by the app itself').join('\n'));
  return { [MAIN]: main, ShipmentFollower: `// Made by tools/shipment-google.mjs from cloud/google-follow/Follow.gs and PortalSave.gs. Do not edit here.\nvar FOLLOWER_ = (function () {\n${text('../google-follow/Follow.gs')}\nreturn follow_;\n})();\nvar PORTAL_SAVE_ = (function () {\n${text('../google-follow/PortalSave.gs')}\nreturn portalSave_;\n})();\n${check2}` };
}
/** The reorder sidebar in the Sheet still looks up the warehouses (only reading). */
const warehouses = code => { const f = /^function getBlinkitWarehouses\(\) \{[^]*?\n\}/m.exec(code)[0], g = f.replace('  maint_();\n', '').replace('ensureWarehousesSheet_()', "SpreadsheetApp.getActiveSpreadsheet().getSheetByName('BLINKIT_WAREHOUSES')"); if (/maint_|ensureWare/.test(g)) throw new Error('getBlinkitWarehouses has changed.'); return g; };
export const nameIn = (dir, n) => join(dir, n + (existsSync(join(dir, n + '.gs')) ? '.gs' : '.js'));
export function put(dir, what) { for (const [n, t] of Object.entries(what)) writeFileSync(nameIn(dir, n), t); }
export function takeOut(dir) { for (const n of EXTRA) rmSync(nameIn(dir, n), { force: true }); }
export const keyIn = dir => (existsSync(nameIn(dir, MAIN)) && (readFileSync(nameIn(dir, MAIN), 'utf8').match(/FOLLOW_KEY = '([0-9a-f]{64})'/) || [])[1]) || '';
/** What lies in Google before the switch, and again after the way back: Code.gs with the shared secret filled in, as the deploy does it. */
export const original = secret => text(CODE).split('"XXXX"').join(JSON.stringify(secret));
if (process.argv[1] && import.meta.url.endsWith('/' + process.argv[1].split('/').pop())) {
  const dir = process.argv[2], k = keyIn(dir); if (!k) { console.log('The Shipment Manager is still on Google.'); process.exit(3); }
  if (/FOLLOW_CLOSED = true/.test(readFileSync(nameIn(dir, MAIN), 'utf8'))) { console.log('::error::The Shipment Manager is just being moved. Try again later.'); process.exit(1); }
  put(dir, files({ fingerprint: k })); console.log('The Shipment Manager has moved: only the part that follows it is updated.');
}
