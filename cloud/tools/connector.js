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
    return { name: decodeURIComponent(r.headers.get('X-File-Name') || 'file'), mime: blob.type, mimeType: blob.type, data: await base64Of(blob) };
  }
  async function call(fn, args) {
    if (APP.files[fn]) return download(args[0], APP.files[fn](args));
    if (APP.uploads[fn]) args = await APP.uploads[fn](args, list => Promise.all(list.map(a => upload(args[0], a))));
    const rid = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    const body = JSON.stringify({ fn, args, rid });
    // keepalive: a small change still reaches the server when the app is closed right after the tap.
    return answer(await send('/api', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, ...(APP.changes[fn] && body.length < 15000 ? { keepalive: true } : {}) }));
  }

  /* ── Lists that open at once ──
     APP.keep names the lists and their group. The last answer is shown at once, then refreshed quietly: the page is only
     redrawn when something really changed. Groups in APP.onPhone also stay on this phone for the next time the app opens. */
  const kept = {}, running = {}, newest = {}, version = {}, busy = {}, STORE = 'tb_keep';
  let asked = 0, touched = false, owner = '', saveTimer = null;
  const keyOf = (fn, args) => JSON.stringify([fn, args]), copy = x => JSON.parse(JSON.stringify(x === undefined ? null : x));
  ['input', 'change'].forEach(ev => document.addEventListener(ev, e => { if (APP.editing && e.target.closest && e.target.closest(APP.editing)) touched = true; }, true));
  function save() {
    clearTimeout(saveTimer); saveTimer = null;
    try {
      const list = Object.entries(kept).filter(([, x]) => APP.onPhone.includes(x.group) && x.text.length < 700000).sort((a, b) => b[1].at - a[1].at).slice(0, 12), out = {};
      let size = 0; list.forEach(([k, x]) => { if ((size += x.text.length) < 1200000) out[k] = [x.group, x.text]; });
      if (owner) localStorage.setItem(STORE, JSON.stringify({ owner, out }));
    } catch (e) { try { localStorage.removeItem(STORE); } catch (x) { /* no storage: everything still works, only not at once */ } }
  }
  const saveSoon = () => { if (!saveTimer) saveTimer = setTimeout(save, 1500); };
  addEventListener('pagehide', () => { if (saveTimer) save(); });
  /** Whose lists these are (the login). Another login never sees them. */
  function own(t) {
    t = String(t || ''); if (t === owner) return;
    owner = t; Object.keys(kept).forEach(k => delete kept[k]);
    try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && s.owner === t && t) Object.entries(s.out).forEach(([k, [group, text]]) => { kept[k] = { group, text, at: 0 }; }); else localStorage.removeItem(STORE); } catch (e) { /* no storage */ }
  }
  const remember = (fn, args, group, r) => { kept[keyOf(fn, args)] = { group, text: JSON.stringify(r === undefined ? null : r), at: Date.now() }; if (APP.onPhone.includes(group)) saveSoon(); };
  const forget = group => { Object.keys(kept).forEach(k => { if (kept[k].group === group) delete kept[k]; }); saveSoon(); };
  /** A change starts or ends: answers asked for before it are not used any more. */
  function mark(group, step) {
    version[group] = (version[group] || 0) + 1; busy[group] = (busy[group] || 0) + step;
    Object.values(kept).forEach(x => { if (x.group === group) x.at = 0; });
  }
  /** Changes the kept lists the same way as the screen. f gets each list and returns the new one. */
  function patch(group, f) {
    Object.values(kept).forEach(x => { if (x.group === group) { const v = JSON.parse(x.text); if (Array.isArray(v)) x.text = JSON.stringify(f(v)); } });
    saveSoon();
  }
  function load(fn, args) {
    const key = keyOf(fn, args), g = APP.keep[fn], v = version[g] || 0;
    // Lists for typing in are asked for once at a time; others always anew, as something may have changed a moment ago.
    if (APP.edited.includes(g) && running[key] && running[key].v === v) return running[key].p;
    const n = ++asked;
    const p = call(fn, args).then(r => { if (v === (version[g] || 0) && !busy[g] && n > (newest[key] || 0)) { newest[key] = n; remember(fn, args, g, r); } return r; }).finally(() => { if (running[key] && running[key].p === p) delete running[key]; });
    running[key] = { p, v };
    return p;
  }
  function show(fn, args, ok, fail) {
    const old = kept[keyOf(fn, args)], g = APP.keep[fn], now = r => { if (ok) ok(copy(r)); };
    const edited = APP.edited.includes(g); // lists with boxes to type in: never redrawn after somebody started typing
    touched = false;
    if (old) {
      now(JSON.parse(old.text));
      if (edited && Date.now() - old.at < 2000) return Promise.resolve();
    }
    return (async () => {
      for (let n = 0; n < 6; n++) {
        while (busy[g] && !edited) await wait(120);
        const v = version[g] || 0, r = await load(fn, args), same = v === (version[g] || 0) && !busy[g];
        if (!old && (same || edited || n === 5)) { touched = false; return now(r); }
        if (edited) { if (same && !touched && JSON.stringify(r) !== old.text) now(r); return; }
        if (same) { if (JSON.stringify(r) !== old.text) now(r); return; }
      }
    })().catch(fail);
  }
  function first(name, args, r) {
    const list = APP.prefetch && APP.prefetch(name, args, r);
    if (list) setTimeout(() => list.forEach(([fn, a]) => { const k = kept[keyOf(fn, a)]; if (!k || Date.now() - k.at > 60000) load(fn, a).catch(() => {}); }), 1200);
  }
  function run(name, args, ok, fail) {
    const bad = e => { if (fail) fail(e); else console.error(e); };
    if (args[0] && (APP.keep[name] || name === APP.start)) own(args[0]);
    if (APP.keep[name]) return show(name, args, r => { if (ok) ok(r); first(name, args, r); }, bad);
    if (name === APP.start && args[0]) {
      const old = kept[keyOf(name, args)], open = r => { if (r && r.employee) remember(name, args, 'start', r); first(name, args, r); };
      if (!old) return call(name, args).then(r => { open(r); if (ok) ok(r); }, bad);
      const was = JSON.parse(old.text); // the app opens with what it knew; the server's answer follows
      return Promise.resolve().then(() => { if (ok) ok(copy(was)); return call(name, args); }).then(r => { open(r); APP.started(args[0], was, r); }, e => { if (APP.stop.test(e.message)) bad(e); });
    }
    if (name === 'logout') own('');
    const g = APP.changes[name];
    if (g) { mark(g, 1); if (g === 'people') forget(g); const f = APP.patch(name, args); if (f) patch(g, f); }
    return call(name, args).then(r => {
      if (g) { mark(g, -1); if (g === 'people') forget(g); const f = APP.patch(name, args, r); if (f) patch(g, f); }
      if (APP.store[name]) remember(name, args, APP.store[name], r);
      first(name, args, r);
      if (ok) ok(r);
    }, e => { if (g) { mark(g, -1); forget(g); } bad(e); });
  }
  /** For the page's own instant steps (page-extra.js). */
  window.tbKeep = { patch: f => patch('tasks', f), last: (fn, args) => { const x = kept[keyOf(fn, args)]; return x ? JSON.parse(x.text) : null; } };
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
