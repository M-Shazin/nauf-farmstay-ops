import { fetchVapidPublicKey, sendTestPush } from './confirmations';
import { supabase } from './supabase';
import type { OpsNotificationRecord } from '../types/bookings';

export async function fetchNotifications(limit = 40): Promise<OpsNotificationRecord[]> {
  const { data, error } = await supabase
    .from('ops_notifications')
    .select('id, recipient_id, booking_id, type, title, body, metadata, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message || 'Unable to load notifications.');
  }

  return (data ?? []) as OpsNotificationRecord[];
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const { error } = await supabase
    .from('ops_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .is('read_at', null);

  if (error) {
    throw new Error(error.message || 'Unable to mark notification as read.');
  }
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  const { error } = await supabase
    .from('ops_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient_id', userId)
    .is('read_at', null);

  if (error) {
    throw new Error(error.message || 'Unable to mark notifications as read.');
  }
}

export function subscribeNotificationsRealtime(
  userId: string,
  onInsert: (notification: OpsNotificationRecord) => void
): () => void {
  const channel = supabase
    .channel(`ops-notifications-${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'ops_notifications',
        filter: `recipient_id=eq.${userId}`,
      },
      (payload) => {
        if (payload.new) {
          onInsert(payload.new as OpsNotificationRecord);
        }
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

// ---------------------------------------------------------------------------
// Service Worker, Local Notification API Fallback & Web Push Subscriptions
// ---------------------------------------------------------------------------

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function registerOpsServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface PushStatusInfo {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  vapidConfigured: boolean;
}

export async function getPushStatus(): Promise<PushStatusInfo> {
  if (!isBrowserNotificationSupported()) {
    return {
      supported: false,
      permission: 'unsupported',
      subscribed: false,
      vapidConfigured: false,
    };
  }

  let vapidConfigured = false;
  try {
    const key = await fetchVapidPublicKey();
    vapidConfigured = Boolean(key);
  } catch {
    vapidConfigured = false;
  }

  let subscribed = false;
  if (isPushSupported()) {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const existing = reg ? await reg.pushManager.getSubscription() : null;
      subscribed = Boolean(existing);
    } catch {
      subscribed = false;
    }
  }

  return {
    supported: isPushSupported(),
    permission: Notification.permission,
    subscribed,
    vapidConfigured,
  };
}

export async function enableNotificationsForUser(userId: string): Promise<{
  permission: NotificationPermission;
  pushSubscribed: boolean;
  vapidConfigured: boolean;
}> {
  if (!isBrowserNotificationSupported()) {
    throw new Error('This browser does not support notifications.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { permission, pushSubscribed: false, vapidConfigured: false };
  }

  const reg = await registerOpsServiceWorker();
  const vapidPublicKey = await fetchVapidPublicKey();

  if (!vapidPublicKey || !reg || !isPushSupported()) {
    return {
      permission,
      pushSubscribed: false,
      vapidConfigured: Boolean(vapidPublicKey),
    };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const json = sub.toJSON();
  const endpoint = json.endpoint ?? sub.endpoint;
  const p256dh = json.keys?.p256dh ?? '';
  const auth = json.keys?.auth ?? '';

  if (endpoint && p256dh && auth) {
    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: navigator.userAgent.slice(0, 300),
      },
      { onConflict: 'endpoint' }
    );
    if (error) {
      throw new Error(error.message || 'Unable to save notification subscription.');
    }
    return { permission, pushSubscribed: true, vapidConfigured: true };
  }

  return { permission, pushSubscribed: false, vapidConfigured: true };
}

export async function disablePushNotifications(): Promise<void> {
  if (!isPushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return;

  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
}

export function showLocalBrowserNotification(
  title: string,
  body: string,
  bookingId: string | null,
  onClick?: () => void
): void {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') {
    return;
  }
  try {
    const n = new Notification(title, {
      body,
      icon: '/images/icon-192.png',
      tag: bookingId ? `booking-${bookingId}` : undefined,
    });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
  } catch {
    // Some mobile browsers require ServiceWorkerRegistration.showNotification
  }
}

export { sendTestPush };
