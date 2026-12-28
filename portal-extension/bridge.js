// Runs in the Shipment Manager's page: tells it that the extension is here and passes messages between the two.
document.documentElement.dataset.portals = chrome.runtime.getManifest().version;
window.addEventListener('message', e => {
  if (e.source !== window || e.origin !== location.origin || !e.data || e.data.to !== 'tvl-ext') return;
  const gone = () => window.postMessage({ to: 'tvl-page', what: 'gone' }, location.origin);
  try { chrome.runtime.sendMessage({ to: 'bg', msg: e.data.msg }).catch(gone); } catch { gone(); } // the extension was replaced since the page was opened
});
chrome.runtime.onMessage.addListener(m => { if (m && m.to === 'tsm') window.postMessage({ ...m, to: 'tvl-page' }, location.origin); });
