import { initializeApp } from 'firebase/app';
import { getMessaging, getToken, onMessage } from 'firebase/messaging';

// Replace these with your actual Firebase web app config
// Firebase Console → Project Settings → General → Your apps → Web app
const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY;

let app, messaging;

const initFirebase = () => {
  if (!firebaseConfig.apiKey) return null;
  if (!app) {
    app = initializeApp(firebaseConfig);
    messaging = getMessaging(app);

    // Send config to service worker
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(reg => {
        reg.active?.postMessage({ type: 'FIREBASE_CONFIG', config: firebaseConfig });
      });
    }
  }
  return messaging;
};

/**
 * Request notification permission and get FCM token.
 * Returns the token string, or null if permission denied or not configured.
 */
export const requestFCMToken = async () => {
  try {
    const msg = initFirebase();
    if (!msg) return null;

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return null;

    // Register service worker
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');

    const token = await getToken(msg, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
    return token || null;
  } catch (err) {
    console.warn('[FCM] Token request failed:', err.message);
    return null;
  }
};

/**
 * Listen for foreground messages (when app is open).
 * Pass a callback that receives { title, body, data }.
 */
export const onForegroundMessage = (callback) => {
  const msg = initFirebase();
  if (!msg) return () => {};
  return onMessage(msg, (payload) => {
    callback({
      title: payload.notification?.title || 'Via',
      body:  payload.notification?.body  || '',
      data:  payload.data || {},
    });
  });
};
