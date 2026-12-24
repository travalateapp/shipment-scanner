// The page of the test copy: blinkit-planner-app/Index.html, asking this server, with a banner so that nobody mistakes it for the real Planner.
//   node apps/planner/build-page.mjs   →  apps/planner/public/index.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL(f, import.meta.url); let html = readFileSync(at('../../../blinkit-planner-app/Index.html'), 'utf8').replace(/\r\n/g, '\n');
const swap = (what, from, to) => { const n = html.split(from).length - 1; if (n !== 1) throw new Error(`${what}: found ${n} times in the page`); html = html.replace(from, () => to); };
const a = html.indexOf('  function serverUrl() {'), b = html.indexOf('\n  }\n', a); if (a < 0 || b < 0) throw new Error('serverUrl was not found in the page');
swap('serverUrl', html.slice(a, b + 5), "  function serverUrl() { return location.origin + '/exec'; }\n");
swap('body', '<body>', '<body>\n<div style="background:#b91c1c;color:#fff;font:600 13px/1.4 system-ui,sans-serif;text-align:center;padding:7px 10px">TEST COPY: for trying out only. ROs made here do not reach the Blinkit Sheet.</div>');
const first = html.search(/<script/i); html = html.slice(0, first) + '<script>\n' + readFileSync(at('../../tools/screens-state.js'), 'utf8').trim() + '\n</script>\n' + html.slice(first);
mkdirSync(at('public'), { recursive: true }); writeFileSync(at('public/index.html'), html); console.log('apps/planner/public/index.html written');
