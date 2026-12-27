import { useCallback, useEffect, useState } from 'react';
import { BottomNav } from './BottomNav';
import { NotificationsSheet } from './NotificationsSheet';
import { SideNav } from './SideNav';
import {
  enableNotificationsForUser,
  fetchNotifications,
  isBrowserNotificationSupported,
  markAllNotificationsRead,
  markNotificationRead,
  registerOpsServiceWorker,
  showLocalBrowserNotification,
  subscribeNotificationsRealtime,
} from '../lib/notifications';
import { ToastProvider, useToast } from '../lib/toast';
import {
  useKeyboardOpen,
  useMainPageKeyboardAlignment,
} from '../lib/viewport';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { AvailabilityPage } from '../pages/AvailabilityPage';
import { BookingsPage } from '../pages/BookingsPage';
import { OwnerAmountsPage } from '../pages/OwnerAmountsPage';
import { ProfilePage } from '../pages/ProfilePage';
import { PropertiesPage } from '../pages/PropertiesPage';
import type { AppTab, UserProfile } from '../types/auth';
import type { OpsNotificationRecord } from '../types/bookings';

interface AppShellProps {
  profile: UserProfile;
}

function readInitialOpenBookingFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const id = params.get('openBooking')?.trim();
  if (id) {
    params.delete('openBooking');
    const clean = params.toString();
    const nextUrl = `${window.location.pathname}${clean ? `?${clean}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
    return id;
  }
  return null;
}

function AppShellInner({ profile }: AppShellProps) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<AppTab>('bookings');
  const isKeyboardOpen = useKeyboardOpen(true);
  useMainPageKeyboardAlignment();

  const [notifications, setNotifications] = useState<OpsNotificationRecord[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState(true);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [enablingAlerts, setEnablingAlerts] = useState(false);
  const [permissionState, setPermissionState] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    isBrowserNotificationSupported() ? Notification.permission : 'unsupported'
  );
  const [pendingOpenBookingId, setPendingOpenBookingId] = useState<string | null>(
    () => readInitialOpenBookingFromUrl()
  );

  const unreadCount = notifications.filter((n) => !n.read_at).length;

  // Register PWA service worker for Web Push & click routing
  useEffect(() => {
    void registerOpsServiceWorker();
  }, []);

  // Listen for service worker notification clicks
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_BOOKING' && typeof event.data.bookingId === 'string') {
        setActiveTab('bookings');
        setPendingOpenBookingId(event.data.bookingId);
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, []);

  // Load initial notifications & subscribe to Realtime inserts
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const rows = await fetchNotifications();
        if (active) setNotifications(rows);
      } catch {
        // Non-blocking
      } finally {
        if (active) setLoadingNotifications(false);
      }
    })();

    const unsubscribe = subscribeNotificationsRealtime(profile.id, (incoming) => {
      setNotifications((prev) =>
        prev.some((n) => n.id === incoming.id) ? prev : [incoming, ...prev]
      );
      toast.success(incoming.title);
      showLocalBrowserNotification(
        incoming.title,
        incoming.body,
        incoming.booking_id,
        incoming.booking_id
          ? () => {
              setActiveTab('bookings');
              setPendingOpenBookingId(incoming.booking_id);
            }
          : undefined
      );
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [profile.id, toast]);

  // Strictly block owner_amounts and insights if user is not CEO
  useEffect(() => {
    if (
      profile.role !== 'ceo' &&
      (activeTab === 'owner_amounts' || activeTab === 'insights')
    ) {
      setActiveTab('bookings');
    }
  }, [profile.role, activeTab]);

  function handleSelectTab(nextTab: AppTab) {
    if (
      (nextTab === 'owner_amounts' || nextTab === 'insights') &&
      profile.role !== 'ceo'
    ) {
      return;
    }
    setActiveTab(nextTab);
  }

  const handleOpenBookingHandled = useCallback(() => {
    setPendingOpenBookingId(null);
  }, []);

  async function handleEnableAlerts() {
    setEnablingAlerts(true);
    try {
      const res = await enableNotificationsForUser(profile.id);
      setPermissionState(res.permission);
      if (res.permission === 'granted') {
        toast.success(
          res.pushSubscribed
            ? 'Push notifications enabled'
            : 'Browser alerts enabled'
        );
      } else {
        toast.warning('Notifications permission was declined.');
      }
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Unable to enable alerts.');
    } finally {
      setEnablingAlerts(false);
    }
  }

  async function handleMarkAllRead() {
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => (n.read_at ? n : { ...n, read_at: nowIso }))
    );
    try {
      await markAllNotificationsRead(profile.id);
    } catch {
      toast.warning('Unable to mark all as read.');
    }
  }

  async function handleSelectNotification(item: OpsNotificationRecord) {
    if (!item.read_at) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read_at: nowIso } : n))
      );
      void markNotificationRead(item.id).catch(() => {});
    }
    setNotificationsOpen(false);
    if (item.booking_id) {
      setActiveTab('bookings');
      setPendingOpenBookingId(item.booking_id);
    }
  }

  return (
    <div
      id="ops-app-shell"
      className="min-h-dvh md:h-dvh md:overflow-hidden"
      style={{ backgroundColor: 'var(--color-bone)' }}
    >
      <div
        className="md:mx-auto md:flex md:h-full md:w-full md:gap-3 md:p-3 lg:gap-4 lg:p-4"
        style={{ maxWidth: 'var(--desktop-max-width)' }}
      >
        <SideNav
          profile={profile}
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          unreadCount={unreadCount}
          onOpenNotifications={() => setNotificationsOpen(true)}
        />

        <div
          className="md:flex-1 md:min-w-0 md:h-full md:overflow-y-auto md:overscroll-contain md:rounded-[24px] md:border md:bg-white"
          style={{ borderColor: 'var(--color-moss)' }}
        >
          <main
            className="ops-app-main"
            style={
              isKeyboardOpen
                ? { paddingBottom: 'max(20px, var(--safe-bottom))' }
                : undefined
            }
          >
            <div key={activeTab} className="ops-animate-page-in">
              {activeTab === 'bookings' && (
                <BookingsPage
                  role={profile.role}
                  unreadCount={unreadCount}
                  onOpenNotifications={() => setNotificationsOpen(true)}
                  openBookingId={pendingOpenBookingId}
                  onOpenBookingHandled={handleOpenBookingHandled}
                />
              )}
              {activeTab === 'availability' && <AvailabilityPage />}
              {activeTab === 'properties' && <PropertiesPage />}
              {activeTab === 'owner_amounts' && (
                <OwnerAmountsPage role={profile.role} />
              )}
              {activeTab === 'insights' && (
                <AnalyticsPage role={profile.role} />
              )}
              {activeTab === 'profile' && <ProfilePage />}
            </div>
          </main>
        </div>
      </div>

      <BottomNav
        role={profile.role}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        hidden={isKeyboardOpen}
      />

      {notificationsOpen && (
        <NotificationsSheet
          notifications={notifications}
          loading={loadingNotifications}
          permissionState={permissionState}
          onEnableAlerts={() => void handleEnableAlerts()}
          enablingAlerts={enablingAlerts}
          onMarkAllRead={() => void handleMarkAllRead()}
          onSelectNotification={(n) => void handleSelectNotification(n)}
          onClose={() => setNotificationsOpen(false)}
        />
      )}
    </div>
  );
}

export function AppShell({ profile }: AppShellProps) {
  return (
    <ToastProvider>
      <AppShellInner profile={profile} />
    </ToastProvider>
  );
}
