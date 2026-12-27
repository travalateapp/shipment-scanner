// Makes the hosted page from Index.html: the same page, but shrunk (comments, spaces and long names out), with what the Android app
// needs to fetch newer screens by itself (android-shared/).   cd cloud && npm ci && node ../shipment-app/build-page.mjs
//   shipment/index.html    the page (GitHub Pages)      shipment/screens.txt   the same page, fetched by the app
//   shipment/screens.json  its number and fingerprint. "check" only says whether shipment/ is up to date.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL(f, import.meta.url), { transformSync } = createRequire(at('../cloud/package.json'))('esbuild');
const page = readFileSync(at('Index.html'), 'utf8').replace(/\r\n/g, '\n');
// new/New.css and new/New.js: the screens since 28 Dec 2026, over the same page. OLD=1 leaves them out (the quick way back).
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600&display=swap">\n', MARK = '<!-- ═══ Maintenance Mode screen';
if (page.split(MARK).length !== 2) throw new Error('The place for the new screens was not found in Index.html');
const src = process.env.OLD ? page : page.replace('</title>', () => '</title>\n' + FONTS).replace(MARK, () => '<style>\n' + readFileSync(at('new/New.css'), 'utf8') + '</style>\n<script>\n' + readFileSync(at('new/New.js'), 'utf8') + '</script>\n' + MARK);
const small = (code, loader) => transformSync(code, { loader, minify: true, charset: 'utf8', target: ['chrome70', 'safari13'], legalComments: 'none' }).code.trim();
let n = 0;
let out = src.replace(/<style>([^]*?)<\/style>/g, (m, c, i) => (inScript(i) ? m : (n++, '<style>' + small(c, 'css') + '</style>')));
function inScript(i) { return src.lastIndexOf('<script>', i) > src.lastIndexOf('</script>', i); }
out = out.replace(/<script>([^]*?)<\/script>/g, (m, c) => { const s = small(c, 'js'); if (/<\/script/i.test(s)) throw new Error('</script> inside the code'); n++; return '<script>' + s + '</script>'; });
// The logos are in the page twice: the second time only a note where the first one is.
const seen = [], again = []; out = out.replace(/<img\b[^>]*?src="(data:image\/png;base64,[^"]{2000,})"[^>]*>/g, (m, d, i) => { const at = out.lastIndexOf('<script', i) > out.lastIndexOf('</script>', i); if (at) return m; const k = seen.indexOf(d); if (k < 0) { seen.push(d); return m.replace('<img', `<img data-pic="${seen.length - 1}"`); } again.push(k); return m.replace(`src="${d}"`, `data-as="${k}"`); });
if (again.length) { const s = '<script>document.querySelectorAll("img[data-as]").forEach(function(i){i.src=document.querySelector(\'img[data-pic="\'+i.dataset.as+\'"]\').src})</script>\n', p = out.lastIndexOf('<img', out.length), q = out.indexOf('<script>', p); out = out.slice(0, q) + s + out.slice(q); }
if (n < 4) throw new Error('Scripts or styles were not found in Index.html');
const first = out.indexOf('<script>'); out = out.slice(0, first) + '<script>' + small(readFileSync(at('../cloud/tools/screens-state.js'), 'utf8'), 'js') + '</script>\n' + out.slice(first);
const sha256 = createHash('sha256').update(out).digest('hex'), info = at('../shipment/screens.json'), was = existsSync(info) ? JSON.parse(readFileSync(info, 'utf8')) : {};
const say = `shipment/: ${Math.round(Buffer.byteLength(src) / 1024)} KB → ${Math.round(Buffer.byteLength(out) / 1024)} KB`;
if (process.argv[2] === 'check') {
  if (was.sha256 !== sha256 || readFileSync(at('../shipment/index.html'), 'utf8') !== out || readFileSync(at('../shipment/screens.txt'), 'utf8') !== out) { console.log('::error::shipment/ is not made from this Index.html. Run: node shipment-app/build-page.mjs'); process.exit(1); }
  console.log(say + ', up to date'); process.exit(0);
}
writeFileSync(at('../shipment/index.html'), out); writeFileSync(at('../shipment/screens.txt'), out);
if (was.sha256 !== sha256) writeFileSync(info, JSON.stringify({ v: Math.floor(Date.now() / 1000), sha256, needsApp: 0 }) + '\n');
console.log(say);
