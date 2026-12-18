/* Travalate Daily Tasks — service worker for the iPhone / browser version (GitHub Pages).
 * Shows the Daily Task Sheet's pushes (sent through Firebase Cloud Messaging) as phone notifications, also on the
 * lock screen, and opens the task when one is tapped. It does not cache the page: the app always loads fresh. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let j = {};
  try { j = e.data ? e.data.json() : {}; } catch (err) { j = { data: { body: e.data ? e.data.text() : '' } }; }
  const d = j.data || j.notification || j;
  const title = d.title || 'Daily Tasks';
  const opts = {
    body: d.body || '',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: 'dt-' + (d.taskId || '') + '-' + Date.now(),
    data: { taskId: d.taskId || '', kind: d.kind || '', conv: d.conv || '' },
  };
  // iPhone needs a visible notification for every push; open windows also refresh.
  e.waitUntil(self.registration.showNotification(title, opts).then(() =>
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => list.forEach(c => c.postMessage({ type: 'push', data: d })))));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {};
  const ref = d.conv ? d.conv : d.taskId ? 'task:' + d.taskId + ':' + (d.kind || '') : 'feed';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      c.postMessage({ type: 'open', ref: ref });
      if ('focus' in c) return c.focus();
    }
    const url = new URL(self.registration.scope);
    url.searchParams.set('open', ref);
    return self.clients.openWindow(url.href);
  }));
});
