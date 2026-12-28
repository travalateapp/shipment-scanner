// The Shipment Manager's button starts a reader (reader.html) in a tab beside it; the reader reports back to that page and closes itself.
const HOME = 'https://shipment.travalate.workers.dev/', PORTALS = /^https:\/\/(partner\.instamart\.in|seller\.blinkit\.com|brands\.zepto\.co\.in)\//;
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: HOME }));
chrome.runtime.onMessage.addListener((m, from, answer) => {
  if (!m || m.to !== 'bg' || !from.tab || from.frameId !== 0 || from.origin !== new URL(HOME).origin) return;
  act(m.msg || {}, from.tab).then(() => answer(true), e => { console.error(e); answer(false); }); return true;
});
async function act(m, tab) {
  if (m.do === 'show') { const t = await chrome.tabs.get(Number(m.tab)); if (!PORTALS.test(t.url || '')) return; await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); }
  if (m.do === 'start') {
    const url = chrome.runtime.getURL('reader.html'), open = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
    if (open.length) await chrome.tabs.remove(open.map(c => c.tabId)).catch(() => {});
    await chrome.storage.session.set({ job: { tab: tab.id, run: m.run, only: m.only, reuse: m.reuse || {}, tracker: m.tracker } });
    await chrome.tabs.create({ url, active: false, index: tab.index + 1, windowId: tab.windowId });
  }
}
