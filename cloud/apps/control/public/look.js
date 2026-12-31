// "Read now" inside Portals: extensions do not reach a page that is shown inside another one, so the Control Room opens this small tab beside it.
// It asks the extension which computer this is, waits until the server knows about the reading, tells the extension to look, and closes itself.
(() => {
  const home = window.opener, tell = m => { if (home) home.postMessage({ to: 'control-look', ...m }, location.origin); };
  const ext = what => new Promise(done => { const t = setTimeout(() => done(null), 5000); addEventListener('message', function on(e) { if (e.source !== window || !e.data || e.data.to !== 'control-page' || (e.data.what !== what && e.data.what !== 'gone')) return; clearTimeout(t); removeEventListener('message', on); done(e.data.what === 'gone' ? null : e.data); }); window.postMessage({ to: 'control-ext', what }, location.origin); });
  if (!home) { document.getElementById('t').textContent = 'You can close this tab.'; return; }
  addEventListener('message', async e => { if (e.source !== home || e.origin !== location.origin || !e.data || e.data.to !== 'control-look') return; if (e.data.what === 'go') await ext('look'); window.close(); });
  if (!document.documentElement.dataset.portals) tell({ id: '' }); else ext('who').then(r => tell({ id: (r && r.id) || '' }));
  setTimeout(() => window.close(), 20000); // the Control Room did not answer
})();
