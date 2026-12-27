// Makes the hosted page from Index.html + new/New.css + new/New.js: the same page, but shrunk (comments, spaces and long names out), with what the Android app
// needs to fetch newer screens by itself (android-shared/).   cd cloud && npm ci && node ../blinkit-planner-app/build-page.mjs
//   planner/index.html    the page (GitHub Pages)      planner/screens.txt   the same page, fetched by the app
//   planner/screens.json  its number and fingerprint. "check" only says whether planner/ is up to date.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { page } from './new/build.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL(f, import.meta.url), { transformSync } = createRequire(at('../cloud/package.json'))('esbuild');
// OLD=1 makes the page as it was before the simpler Planner (Index.html alone): the quick way back.
const src = process.env.OLD ? readFileSync(at('Index.html'), 'utf8').replace(/\r\n/g, '\n') : page();
const small = (code, loader) => transformSync(code, { loader, minify: true, charset: 'utf8', target: ['chrome70', 'safari13'], legalComments: 'none' }).code.trim();
let n = 0;
let out = src.replace(/<style>([^]*?)<\/style>/g, (m, c, i) => (inScript(i) ? m : (n++, '<style>' + small(c, 'css') + '</style>')));
function inScript(i) { return src.lastIndexOf('<script>', i) > src.lastIndexOf('</script>', i); }
out = out.replace(/<script>([^]*?)<\/script>/g, (m, c) => { const s = small(c, 'js'); if (/<\/script/i.test(s)) throw new Error('</script> inside the code'); n++; return '<script>' + s + '</script>'; });
if (n < 4) throw new Error('Scripts or styles were not found in Index.html');
const first = out.indexOf('<script>'); out = out.slice(0, first) + '<script>' + small(readFileSync(at('../cloud/tools/screens-state.js'), 'utf8'), 'js') + '</script>\n' + out.slice(first);
const sha256 = createHash('sha256').update(out).digest('hex'), info = at('../planner/screens.json'), was = existsSync(info) ? JSON.parse(readFileSync(info, 'utf8')) : {};
const say = `planner/: ${Math.round(Buffer.byteLength(src) / 1024)} KB → ${Math.round(Buffer.byteLength(out) / 1024)} KB`;
if (process.argv[2] === 'check') {
  if (was.sha256 !== sha256 || readFileSync(at('../planner/index.html'), 'utf8') !== out || readFileSync(at('../planner/screens.txt'), 'utf8') !== out) { console.log('::error::planner/ is not made from this Index.html. Run: node blinkit-planner-app/build-page.mjs'); process.exit(1); }
  console.log(say + ', up to date'); process.exit(0);
}
writeFileSync(at('../planner/index.html'), out); writeFileSync(at('../planner/screens.txt'), out);
if (was.sha256 !== sha256) writeFileSync(info, JSON.stringify({ v: Math.floor(Date.now() / 1000), sha256, needsApp: 0 }) + '\n');
console.log(say);
