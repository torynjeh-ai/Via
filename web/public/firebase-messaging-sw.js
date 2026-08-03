// Firebase Cloud Messaging Service Worker
// This file must be at the root of the web app (served from /firebase-messaging-sw.js)

importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

// These will be replaced by the actual config when the app initializes
// The SW reads config from the client via postMessage
let messaging;

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'FIREBASE_CONFIG') {
    const app = firebase.initializeApp(event.data.config);
    messaging = firebase.messaging(app);

    messaging.onBackgroundMessage((payload) => {
      const { title, body } = payload.notification || {};
      self.registration.showNotification(title || 'Via', {
        body: body || 'You have a new notification',
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        data: payload.data,
      });
    });
  }
});
