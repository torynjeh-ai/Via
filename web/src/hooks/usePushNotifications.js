import { useEffect } from 'react';
import { requestFCMToken, onForegroundMessage } from '../config/firebase';
import api from '../api/client';

/**
 * Call this once after the user is authenticated.
 * Requests notification permission, gets the FCM token,
 * and saves it to the backend so the server can send push notifications.
 */
export function usePushNotifications(user) {
  useEffect(() => {
    if (!user) return;

    const register = async () => {
      const token = await requestFCMToken();
      if (!token) return;

      try {
        await api.post('/users/me/fcm-token', { token });
      } catch {
        // Silently ignore — push notifications are a nice-to-have
      }
    };

    register();

    // Show foreground notifications as browser notifications
    const unsubscribe = onForegroundMessage(({ title, body }) => {
      if (Notification.permission === 'granted') {
        new Notification(title, { body, icon: '/favicon.ico' });
      }
    });

    return unsubscribe;
  }, [user?.id]);
}
