// Makes the hosted page from Index.html: the same page, but shrunk (comments, spaces and long names out). Computers, iPhones and the
// Android app all open it, so a new page needs no update anywhere.   cd cloud && npm ci && node ../production-app/build-page.mjs
//   production/index.html    the page (GitHub Pages; also put on production.travalate.workers.dev). "check" only says whether it is up to date.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL(f, import.meta.url), { transformSync } = createRequire(at('../cloud/package.json'))('esbuild');
const src = readFileSync(at('Index.html'), 'utf8').replace(/\r\n/g, '\n');
const small = (code, loader) => transformSync(code, { loader, minify: true, charset: 'utf8', target: ['chrome70', 'safari13'], legalComments: 'none' }).code.trim();
let n = 0;
let out = src.replace(/<style>([^]*?)<\/style>/g, (m, c, i) => (inScript(i) ? m : (n++, '<style>' + small(c, 'css') + '</style>')));
function inScript(i) { return src.lastIndexOf('<script>', i) > src.lastIndexOf('</script>', i); }
out = out.replace(/<script>([^]*?)<\/script>/g, (m, c) => { const s = small(c, 'js'); if (/<\/script/i.test(s)) throw new Error('</script> inside the code'); n++; return '<script>' + s + '</script>'; });
if (n < 4) throw new Error('Scripts or styles were not found in Index.html');
const first = out.indexOf('<script>'); out = out.slice(0, first) + '<script>' + small(readFileSync(at('../cloud/tools/screens-state.js'), 'utf8'), 'js') + '</script>\n' + out.slice(first);
const to = at('../production/index.html'), say = `production/: ${Math.round(Buffer.byteLength(src) / 1024)} KB → ${Math.round(Buffer.byteLength(out) / 1024)} KB`;
if (process.argv[2] === 'check') {
  if (readFileSync(to, 'utf8') !== out) { console.log('::error::production/ is not made from this Index.html. Run: node production-app/build-page.mjs'); process.exit(1); }
  console.log(say + ', up to date'); process.exit(0);
}
writeFileSync(to, out); console.log(say);
