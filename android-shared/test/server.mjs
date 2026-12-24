// The app's server for the emulator test: offers the page that the test asks for.  node server.mjs <page.html> <port>
//   POST /offer?name=…&kind=good|broken|damaged|needs-login   POST /off, /on
import { createHash } from 'node:crypto';
import http from 'node:http';
import { readFileSync } from 'node:fs';
const [page, port] = process.argv.slice(2), base = readFileSync(page, 'utf8'); let now = null, off = false, v = Math.floor(Date.now() / 1000) + 1000;
http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/offer') {
    const kind = u.searchParams.get('kind') || 'good', mark = u.searchParams.get('name');
    const add = { good: `localStorage.setItem('kept','yes')`, broken: `throw new Error('broken on purpose')`, damaged: '', 'needs-login': `if(localStorage.getItem('kept')!=='yes')throw new Error('storage was lost')` }[kind];
    const end = base.lastIndexOf('</body>'), text = base.slice(0, end) + `<script>/* ${mark} */${add}</script>` + base.slice(end); now = { text: kind === 'damaged' ? text.slice(0, 50000) : text, about: { v: ++v, sha256: createHash('sha256').update(text).digest('hex'), needsApp: 0 } };
    return s.end(now.about.sha256.slice(0, 8));
  }
  if (u.pathname === '/off' || u.pathname === '/on') { off = u.pathname === '/off'; return s.end('ok'); }
  if (off || !now) { s.statusCode = 503; return s.end(); }
  if (u.pathname === '/screens.json') return s.end(JSON.stringify(now.about));
  if (u.pathname === '/screens.txt') { s.setHeader('Content-Type', 'text/plain'); return s.end(now.text); }
  s.statusCode = 404; s.end();
}).listen(port, () => console.log('ready'));
