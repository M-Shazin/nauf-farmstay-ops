import { Bell, CheckCheck, FileCheck2, X } from 'lucide-react';
import { formatPaymentTimestamp } from '../lib/format';
import type { OpsNotificationRecord } from '../types/bookings';
import { FullScreenSheet } from './ViewportSheet';

interface NotificationsSheetProps {
  notifications: OpsNotificationRecord[];
  loading: boolean;
  permissionState: NotificationPermission | 'unsupported';
  onEnableAlerts: () => void;
  enablingAlerts: boolean;
  onMarkAllRead: () => void;
  onSelectNotification: (notification: OpsNotificationRecord) => void;
  onClose: () => void;
}

export function NotificationsSheet({
  notifications,
  loading,
  permissionState,
  onEnableAlerts,
  enablingAlerts,
  onMarkAllRead,
  onSelectNotification,
  onClose,
}: NotificationsSheetProps) {
  const unreadCount = notifications.filter((n) => !n.read_at).length;

  return (
    <FullScreenSheet
      zIndex={60}
      ariaLabel="Notifications"
      desktopWidthClass="md:w-[min(460px,92vw)]"
      onBackdropClick={onClose}
    >
      <div
        className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3.5"
        style={{
          backgroundColor: 'var(--color-white)',
          borderColor: 'var(--color-moss)',
          paddingTop: 'max(14px, var(--safe-top))',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: 'var(--color-forest-ink)',
              color: 'var(--color-vivid-lime)',
            }}
          >
            <Bell size={17} strokeWidth={2} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              className="text-[16px] font-semibold leading-tight"
              style={{ color: 'var(--color-charcoal)' }}
            >
              Notifications
            </h2>
            <p
              className="ops-tabular text-[12px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="ops-btn-secondary !min-h-[36px] !px-3 !py-1 !text-[12px]"
            >
              <CheckCheck size={14} strokeWidth={2} aria-hidden="true" />
              Mark all read
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="ops-pressable flex h-9 w-9 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'var(--color-bone)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-charcoal)',
            }}
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3"
        style={{ paddingBottom: 'max(24px, var(--safe-bottom))' }}
      >
        {permissionState === 'default' && (
          <div
            className="rounded-[18px] border p-3.5 space-y-2.5"
            style={{
              backgroundColor: 'var(--color-sage)',
              borderColor: 'var(--color-moss)',
            }}
          >
            <p
              className="text-[13px] font-semibold leading-snug"
              style={{ color: 'var(--color-forest-ink)' }}
            >
              Get instant alerts when guests submit their entry form &amp; ID.
            </p>
            <button
              type="button"
              onClick={onEnableAlerts}
              disabled={enablingAlerts}
              className="ops-btn-primary !min-h-[40px] !px-4 !py-1.5 !text-[13px]"
            >
              <Bell size={14} strokeWidth={2} aria-hidden="true" />
              {enablingAlerts ? 'Enabling...' : 'Enable Alerts'}
            </button>
          </div>
        )}

        {loading && (
          <div className="ops-card py-10 text-center">
            <p className="text-[13px] font-medium" style={{ color: 'var(--color-graphite)' }}>
              Loading notifications...
            </p>
          </div>
        )}

        {!loading && notifications.length === 0 && (
          <div className="ops-card py-12 text-center space-y-2">
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--color-bone)', color: 'var(--color-graphite)' }}
            >
              <Bell size={20} strokeWidth={1.75} aria-hidden="true" />
            </div>
            <p className="text-[14px] font-semibold" style={{ color: 'var(--color-charcoal)' }}>
              No notifications yet
            </p>
            <p className="text-[12.5px]" style={{ color: 'var(--color-graphite)' }}>
              When a guest signs an entry form or uploads an Emirates ID, every team member will be alerted here.
            </p>
          </div>
        )}

        {!loading &&
          notifications.map((item) => {
            const isUnread = !item.read_at;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNotification(item)}
                className="ops-card ops-card--interactive w-full text-left cursor-pointer space-y-1.5"
                style={{
                  backgroundColor: isUnread ? '#f8fbf5' : 'var(--color-white)',
                  borderColor: isUnread ? 'var(--color-forest-ink)' : 'var(--color-moss)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                      style={{
                        backgroundColor: isUnread
                          ? 'var(--color-forest-ink)'
                          : 'var(--color-bone)',
                        color: isUnread
                          ? 'var(--color-vivid-lime)'
                          : 'var(--color-graphite)',
                      }}
                    >
                      <FileCheck2 size={14} strokeWidth={2} aria-hidden="true" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p
                        className="text-[13.5px] font-semibold leading-snug"
                        style={{ color: 'var(--color-charcoal)' }}
                      >
                        {item.title}
                      </p>
                      <p
                        className="text-[12.5px] leading-snug"
                        style={{ color: 'var(--color-graphite)' }}
                      >
                        {item.body}
                      </p>
                    </div>
                  </div>
                  {isUnread && (
                    <span
                      className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: 'var(--color-forest-ink)' }}
                      aria-label="Unread"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pl-9 pt-0.5">
                  <span
                    className="ops-tabular text-[11px] font-medium"
                    style={{ color: 'var(--color-graphite)', opacity: 0.8 }}
                  >
                    {formatPaymentTimestamp(item.created_at)}
                  </span>
                  {item.booking_id && (
                    <span
                      className="text-[11.5px] font-semibold"
                      style={{ color: 'var(--color-forest-ink)' }}
                    >
                      Open &amp; Confirm →
                    </span>
                  )}
                </div>
              </button>
            );
          })}
      </div>
    </FullScreenSheet>
  );
}
