/* ══ Connection to the server (Cloudflare) ══
   Every google.script.run call in this page is sent as {fn, args, rid} to the app's Worker. A bad connection is retried
   with the same rid, so nothing is saved twice. Photos and files travel as plain files, not inside the text. Lists named
   in APP.keep are shown again at once and refreshed quietly: the page is only redrawn when something really changed. */
(function () {
  /*APP*/
  const base = /github\.io$|appassets\.androidplatform\.net$/.test(location.hostname) ? APP.server : location.origin;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function send(path, opts) {
    for (let n = 0; ; n++) {
      let r = null;
      try { r = await fetch(base + path, Object.assign({ credentials: 'omit' }, opts)); } catch (e) { /* no connection */ }
      if (r && r.ok) return r;
      if (n >= 3) throw new Error(r ? 'The server is busy (' + r.status + '). Try again.' : 'No internet connection, or the server could not be reached.');
      await wait([300, 1000, 2500][n]);
    }
  }
  const answer = async r => { const j = await r.json(); if (!j.ok) throw new Error(j.error || 'Something went wrong.'); return j.result; };
  const base64Of = blob => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1] || ''); f.onerror = rej; f.readAsDataURL(blob); });
  /** {data: base64} becomes {upload: id}: the file itself is sent on its own first. */
  async function upload(token, a) {
    if (!a || !a.data) return a;
    const mime = a.mime || 'application/octet-stream', data = String(a.data);
    const blob = await (await fetch(data.startsWith('data:') ? data : 'data:' + mime + ';base64,' + data)).blob();
    const f = await answer(await send('/upload?name=' + encodeURIComponent(a.name || 'file') + '&mime=' + encodeURIComponent(mime), { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: blob }));
    const out = Object.assign({}, a, { upload: f.id }); delete out.data; return out;
  }
  async function download(token, query) {
    const r = await send('/file?' + new URLSearchParams(query), { headers: { Authorization: 'Bearer ' + token } });
    if (!r.headers.get('X-File-Name')) await answer(r);
    const blob = await r.blob();
    return { name: decodeURIComponent(r.headers.get('X-File-Name') || 'file'), mime: blob.type, data: await base64Of(blob) };
  }
  async function call(fn, args) {
    if (APP.files[fn]) return download(args[0], APP.files[fn](args));
    if (APP.uploads[fn]) args = await APP.uploads[fn](args, list => Promise.all(list.map(a => upload(args[0], a))));
    const rid = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    return answer(await send('/api', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn, args, rid }) }));
  }

  /* ── Lists that open at once ── */
  const kept = {}, running = {};
  let version = 0, touched = false;
  ['input', 'change'].forEach(ev => document.addEventListener(ev, e => { if (APP.editing && e.target.closest && e.target.closest(APP.editing)) touched = true; }, true));
  const copy = x => JSON.parse(JSON.stringify(x === undefined ? null : x));
  const forget = () => { version++; Object.keys(kept).forEach(k => delete kept[k]); };
  function load(fn, args) {
    const key = JSON.stringify([fn, args]), v = version;
    if (running[key] && running[key].v === v) return running[key].p;
    const p = call(fn, args).then(r => { if (v === version) kept[key] = { text: JSON.stringify(r), at: Date.now() }; return r; }).finally(() => { if (running[key] && running[key].p === p) delete running[key]; });
    running[key] = { p, v };
    return p;
  }
  function show(fn, args, ok, fail) {
    const old = kept[JSON.stringify([fn, args])];
    if (!old) return load(fn, args).then(r => { touched = false; if (ok) ok(copy(r)); }, fail);
    touched = false;
    if (ok) ok(JSON.parse(old.text));
    if (Date.now() - old.at < 2000) return Promise.resolve();
    const v = version;
    return load(fn, args).then(r => { if (ok && v === version && !touched && JSON.stringify(r) !== old.text) ok(copy(r)); }, fail);
  }
  function run(name, args, ok, fail) {
    const bad = e => { if (fail) fail(e); else console.error(e); };
    if (APP.keep.includes(name)) return show(name, args, ok, bad);
    const changes = APP.changes.includes(name);
    if (changes) forget();
    return call(name, args).then(r => {
      if (changes) forget();
      const first = APP.prefetch && APP.prefetch(name, args, r);
      if (first) setTimeout(() => first.forEach(([fn, a]) => load(fn, a).catch(() => {})), 1200);
      if (ok) ok(r);
    }, e => { if (changes) forget(); bad(e); });
  }
  function runner(ok, fail) {
    return new Proxy({}, { get(_, name) {
      if (name === 'withSuccessHandler') return h => runner(h, fail);
      if (name === 'withFailureHandler') return h => runner(ok, h);
      if (name === 'withUserObject') return () => runner(ok, fail);
      return (...args) => { Promise.resolve(run(String(name), args, ok, fail)).catch(e => console.error(e)); };
    } });
  }
  window.google = { script: { run: runner(null, null) } };
})();
