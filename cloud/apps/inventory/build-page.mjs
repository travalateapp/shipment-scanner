// The page for Cloudflare: inventory-app/InventoryForm.html with two things changed: where it finds its server, and the pass of
// this phone or computer (shared/gas/gate.js).   node apps/inventory/build-page.mjs   →  apps/inventory/public/
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL(f, import.meta.url); let html = readFileSync(at('../../../inventory-app/InventoryForm.html'), 'utf8').replace(/\r\n/g, '\n');
const swap = (what, from, to) => { const n = html.split(from).length - 1; if (n !== 1) throw new Error(`${what}: found ${n} times in the page`); html = html.replace(from, () => to); };
const a = html.indexOf('  const apiUrl = () => {'), end = '    return "https://script.google.com/macros/s/" + id + "/exec";\n  };\n', b = html.indexOf(end, a); if (a < 0 || b < 0) throw new Error('apiUrl was not found in the page');
swap('apiUrl', html.slice(a, b + end.length), `  const apiUrl = () => (location.hostname === "appassets.androidplatform.net" ? "https://inventory.travalate.workers.dev" : location.origin) + "/exec";
  // Whoever signs in once with a PIN gets a pass for this phone or computer; the server answers nobody else.
  let pass_ = "";
  const readPass = () => { try { return localStorage.getItem("ti_pass") || pass_; } catch (e) { return pass_; } };
  const keepPass = p => { pass_ = p; try { if (p) localStorage.setItem("ti_pass", p); else localStorage.removeItem("ti_pass"); } catch (e) { /* no storage: until the page is closed */ } };
`);
swap('request', 'JSON.stringify({ fn, args, rid:', 'JSON.stringify({ fn, args, pass: readPass() || undefined, rid:');
swap('answer', '      if (!res || !res.ok) throw new Error((res && res.error) || "Something went wrong.");\n', `      if (res && res.pass) keepPass(res.pass);
      if (res && !res.ok && /^Please sign in with your PIN first/.test(res.error)) { keepPass(""); if (currentUser) doLogout(); }
      if (!res || !res.ok) throw new Error((res && res.error) || "Something went wrong.");\n`);
// The same as tools/build-page.mjs: the page says whether it opened properly; screens.json and screens.txt are for the Android app.
const first = html.search(/<script/i); html = html.slice(0, first) + '<script>\n' + readFileSync(at('../../tools/screens-state.js'), 'utf8').trim() + '\n</script>\n' + html.slice(first);
const v = Number(process.env.SCREENS_V) || Number(execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: at('.').pathname, encoding: 'utf8' }));
mkdirSync(at('public'), { recursive: true }); writeFileSync(at('public/index.html'), html); writeFileSync(at('public/screens.txt'), html);
writeFileSync(at('public/screens.json'), JSON.stringify({ v, sha256: createHash('sha256').update(html).digest('hex'), needsApp: 0, ...(process.env.URGENT === 'true' ? { urgent: true } : {}) }) + '\n');
console.log('apps/inventory/public/index.html written');
