// Runs in the Control Room's page: takes the key for this browser from it, and passes on "Read now".
const ver = chrome.runtime.getManifest().version, back = m => window.postMessage({ to: 'control-page', ...m }, location.origin);
document.documentElement.dataset.portals = ver;
window.addEventListener('message', e => {
  if (e.source !== window || e.origin !== location.origin || !e.data || e.data.to !== 'control-ext') return;
  const { what, id, key } = e.data;
  try { chrome.runtime.sendMessage({ to: 'bg', msg: { do: 'control', what, id, key } }).then(r => back({ what, id: r && r.id || '' }), () => back({ what: 'gone' })); } catch { back({ what: 'gone' }); }
});
