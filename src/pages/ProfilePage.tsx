import { useEffect, useState } from 'react';
import { Bell, FileText, LogOut, UserRound } from 'lucide-react';
import { EditTermsSheet } from '../components/EditTermsSheet';
import { useAuth } from '../lib/auth';
import {
  disablePushNotifications,
  enableNotificationsForUser,
  getPushStatus,
  sendTestPush,
  type PushStatusInfo,
} from '../lib/notifications';
import { useToast } from '../lib/toast';

export function ProfilePage() {
  const { user, profile, signOut } = useAuth();
  const toast = useToast();
  const [signingOut, setSigningOut] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);

  const [pushStatus, setPushStatus] = useState<PushStatusInfo | null>(null);
  const [updatingPush, setUpdatingPush] = useState(false);
  const [testingPush, setTestingPush] = useState(false);

  useEffect(() => {
    let active = true;
    void getPushStatus().then((status) => {
      if (active) setPushStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSignOut() {
    setSigningOut(true);
    await signOut();
  }

  async function handleEnableAlerts() {
    if (!profile?.id) return;
    setUpdatingPush(true);
    try {
      const res = await enableNotificationsForUser(profile.id);
      const next = await getPushStatus();
      setPushStatus(next);
      if (res.permission === 'granted') {
        toast.success(
          res.pushSubscribed
            ? 'Push alerts enabled for this device'
            : 'Browser alerts enabled (add VAPID keys for background push)'
        );
      } else {
        toast.warning('Notification permission denied in browser settings.');
      }
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Unable to enable alerts.');
    } finally {
      setUpdatingPush(false);
    }
  }

  async function handleDisableAlerts() {
    setUpdatingPush(true);
    try {
      await disablePushNotifications();
      setPushStatus(await getPushStatus());
      toast.success('Background push disabled on this device');
    } catch {
      toast.warning('Unable to disable push notifications.');
    } finally {
      setUpdatingPush(false);
    }
  }

  async function handleTestPush() {
    setTestingPush(true);
    try {
      const res = await sendTestPush();
      if (!res.configured) {
        toast.warning('VAPID push keys are not configured on Supabase yet.');
      } else if (res.sent > 0) {
        toast.success(`Test push sent to ${res.sent} device(s)`);
      } else {
        toast.warning('No active push subscriptions found for your account.');
      }
    } catch (err) {
      toast.warning(err instanceof Error ? err.message : 'Test push failed.');
    } finally {
      setTestingPush(false);
    }
  }

  const isCeo = profile?.role === 'ceo';
  const roleLabel = isCeo ? 'CEO' : 'Booking Manager';
  const rolePillClass = isCeo ? 'ops-pill ops-pill--sky' : 'ops-pill ops-pill--sage';

  return (
    <section className="px-4 md:px-6 lg:px-8 pt-5 md:pt-6 pb-4 space-y-4 md:space-y-5">
      <header>
        <h1 className="ops-screen-title">Profile</h1>
        <p
          className="mt-0.5 text-[13px] font-medium"
          style={{ color: 'var(--color-graphite)' }}
        >
          Account, alerts &amp; access level
        </p>
      </header>

      {/* Account Card */}
      <div className="ops-card md:max-w-[640px] md:p-6 space-y-4 md:space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="flex h-11 w-11 md:h-12 md:w-12 shrink-0 items-center justify-center rounded-full"
              style={{
                backgroundColor: 'var(--color-forest-ink)',
                color: 'var(--color-vivid-lime)',
              }}
            >
              <UserRound size={20} strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p
                className="truncate text-[16px] md:text-[17px] font-semibold"
                style={{ color: 'var(--color-charcoal)' }}
              >
                {profile?.full_name || 'Operations Team'}
              </p>
              <p
                className="truncate text-[13px]"
                style={{ color: 'var(--color-graphite)' }}
              >
                {user?.email ?? '—'}
              </p>
            </div>
          </div>

          <span className={rolePillClass}>{roleLabel}</span>
        </div>

        <hr
          className="border-0 h-px m-0"
          style={{ backgroundColor: 'var(--color-moss)' }}
        />

        <div
          className={
            isCeo
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
              : 'space-y-1'
          }
        >
          <div className="space-y-1">
            <span
              className="block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Role Identifier
            </span>
            <p
              className="ops-tabular text-[14px] font-medium"
              style={{ color: 'var(--color-charcoal)' }}
            >
              {profile?.role ?? '—'}
            </p>
          </div>

          {isCeo && (
            <div className="space-y-1">
              <span
                className="block text-[12px] font-semibold"
                style={{ color: 'var(--color-graphite)' }}
              >
                Workspace Access
              </span>
              <p
                className="text-[14px] font-medium"
                style={{ color: 'var(--color-charcoal)' }}
              >
                Full Operations + Financial Insights
              </p>
            </div>
          )}
        </div>

        <div className="pt-1 md:flex md:justify-end">
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="ops-btn-secondary w-full md:w-auto md:min-w-[180px]"
          >
            <LogOut size={18} strokeWidth={1.75} aria-hidden="true" />
            {signingOut ? 'Signing out...' : 'Sign Out'}
          </button>
        </div>
      </div>

      {/* Notifications Card */}
      <div className="ops-card md:max-w-[640px] md:p-6 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--color-sage)', color: 'var(--color-forest-ink)' }}
            >
              <Bell size={17} strokeWidth={2} aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                Guest Submission Alerts
              </h2>
              <p className="text-[12px]" style={{ color: 'var(--color-graphite)' }}>
                Instant alerts when a guest signs the entry form or uploads an ID
              </p>
            </div>
          </div>

          {pushStatus && (
            <span
              className={
                pushStatus.permission === 'granted'
                  ? 'ops-pill ops-pill--sage shrink-0'
                  : pushStatus.permission === 'denied'
                    ? 'ops-pill ops-pill--terracotta shrink-0'
                    : 'ops-pill ops-pill--peach shrink-0'
              }
            >
              {pushStatus.permission === 'granted'
                ? pushStatus.subscribed
                  ? 'Push Active'
                  : 'Browser Active'
                : pushStatus.permission === 'denied'
                  ? 'Blocked'
                  : pushStatus.permission === 'unsupported'
                    ? 'In-App Only'
                    : 'Off'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {pushStatus?.permission !== 'granted' &&
            pushStatus?.permission !== 'unsupported' && (
              <button
                type="button"
                disabled={updatingPush}
                onClick={() => void handleEnableAlerts()}
                className="ops-btn-primary !min-h-[42px] !px-4 !text-[13.5px]"
              >
                {updatingPush ? 'Enabling...' : 'Enable Alerts'}
              </button>
            )}

          {pushStatus?.permission === 'granted' && !pushStatus.subscribed && pushStatus.vapidConfigured && (
            <button
              type="button"
              disabled={updatingPush}
              onClick={() => void handleEnableAlerts()}
              className="ops-btn-primary !min-h-[42px] !px-4 !text-[13.5px]"
            >
              {updatingPush ? 'Subscribing...' : 'Enable Background Push'}
            </button>
          )}

          {pushStatus?.subscribed && (
            <>
              <button
                type="button"
                disabled={testingPush}
                onClick={() => void handleTestPush()}
                className="ops-btn-secondary !min-h-[42px] !px-4 !text-[13px]"
              >
                {testingPush ? 'Sending...' : 'Send Test Push'}
              </button>
              <button
                type="button"
                disabled={updatingPush}
                onClick={() => void handleDisableAlerts()}
                className="ops-btn-secondary !min-h-[42px] !px-4 !text-[13px]"
              >
                Disable Push
              </button>
            </>
          )}
        </div>

        <p className="text-[11.5px] leading-snug" style={{ color: 'var(--color-graphite)' }}>
          In-app Realtime alerts always work while the app is open. On iPhone/iPad, add this app to your Home Screen (iOS 16.4+) to receive background Web Push alerts once VAPID keys are configured.
        </p>
      </div>

      {/* CEO-Only Booking Agreement Terms Editor */}
      {isCeo && (
        <div className="ops-card md:max-w-[640px] md:p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                style={{ backgroundColor: 'var(--color-sky)', color: 'var(--color-charcoal)' }}
              >
                <FileText size={17} strokeWidth={2} aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold" style={{ color: 'var(--color-charcoal)' }}>
                  Booking Agreement Terms
                </h2>
                <p className="text-[12px]" style={{ color: 'var(--color-graphite)' }}>
                  Edit the standard English clauses guests sign before confirmation
                </p>
              </div>
            </div>
            <span className="ops-pill ops-pill--sky shrink-0">CEO Only</span>
          </div>

          <button
            type="button"
            onClick={() => setTermsOpen(true)}
            className="ops-btn-secondary w-full md:w-auto !min-h-[42px] !px-4 !text-[13.5px]"
          >
            Edit Terms &amp; Undertakings
          </button>
        </div>
      )}

      {termsOpen && <EditTermsSheet onClose={() => setTermsOpen(false)} />}
    </section>
  );
}
