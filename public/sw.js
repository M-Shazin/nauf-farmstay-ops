// Farmstay Operations PWA Service Worker — Web Push & Notification Click Handling

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { title: 'Nauf Farmstays Ops', body: event.data.text() };
  }

  const title = data.title || 'Nauf Farmstays Ops';
  const options = {
    body: data.body || 'New guest update received.',
    icon: '/images/icon-192.png',
    badge: '/images/icon-192.png',
    tag: data.bookingId ? `booking-${data.bookingId}` : 'ops-notification',
    renotify: true,
    data: {
      bookingId: data.bookingId || null,
      url: data.url || (data.bookingId ? `/?openBooking=${encodeURIComponent(data.bookingId)}` : '/'),
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const payload = event.notification.data || {};
  const targetUrl = payload.url || '/';
  const bookingId = payload.bookingId || null;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          if (bookingId) {
            client.postMessage({ type: 'OPEN_BOOKING', bookingId });
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
