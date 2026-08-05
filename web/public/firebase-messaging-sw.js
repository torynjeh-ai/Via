// Firebase Cloud Messaging Service Worker
// Config values are public and safe to hardcode here.
// See: https://firebase.google.com/docs/web/setup#available-libraries

importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

// Hardcoded Firebase config — these are public values, not secrets.
const firebaseConfig = {
  apiKey:            "AIzaSyDCuQoz8dbQak53GpBOS8Tr-M-NtPQ9o8U",
  authDomain:        "via-savings.firebaseapp.com",
  projectId:         "via-savings",
  storageBucket:     "via-savings.firebasestorage.app",
  messagingSenderId: "229161432426",
  appId:             "1:229161432426:web:253e7959599daeea246113",
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || 'Via';
  const body  = payload.notification?.body  || 'You have a new notification';

  self.registration.showNotification(title, {
    body,
    icon:  '/favicon.ico',
    badge: '/favicon.ico',
    data:  payload.data || {},
    vibrate: [200, 100, 200],
  });
});

// Handle notification click — open the app
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url === url && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
