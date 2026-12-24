// The page for Cloudflare: attendance-app/Index.html with one thing changed, where it finds its server.
//   node apps/attendance/build-page.mjs   →  apps/attendance/public/index.html
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL(f, import.meta.url); let html = readFileSync(at('../../../attendance-app/Index.html'), 'utf8');
const swap = (what, from, to) => { const n = html.split(from).length - 1; if (n !== 1) throw new Error(`${what}: found ${n} times in the page`); html = html.replace(from, () => to); };
const a = html.indexOf('  function serverUrl() {'), b = html.indexOf('\n  }\n', a); if (a < 0 || b < 0) throw new Error('serverUrl was not found in the page');
swap('serverUrl', html.slice(a, b + 5), `  /* On Cloudflare since Dec 2026. The page from GitHub (phones) and from attendance.travalate.workers.dev use the same server. */
  function serverUrl() { return (/github\\.io$/.test(location.hostname) ? 'https://attendance.travalate.workers.dev' : location.origin) + '/exec'; }
`);
const c = html.indexOf("return 'The app server is not set up correctly."), d = html.indexOf(';', html.indexOf("deployment\\'s ID.'", c)); if (c < 0 || d < 0) throw new Error('The server message was not found');
swap('message', html.slice(c, d + 1), "return 'The server is not answering right now. Please try again in a minute.';");
mkdirSync(at('public'), { recursive: true }); writeFileSync(at('public/index.html'), html); for (const f of ['favicon.png', 'apple-touch-icon.png']) cpSync(at('../../../attendance/' + f), at('public/' + f));
console.log('apps/attendance/public/index.html written');
