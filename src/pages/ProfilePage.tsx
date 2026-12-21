import { useState } from 'react';
import { LogOut, UserRound } from 'lucide-react';
import { useAuth } from '../lib/auth';

export function ProfilePage() {
  const { user, profile, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    await signOut();
  }

  const roleLabel =
    profile?.role === 'ceo' ? 'CEO' : 'Booking Manager';
  const rolePillClass =
    profile?.role === 'ceo' ? 'ops-pill ops-pill--sky' : 'ops-pill ops-pill--sage';

  return (
    <section className="px-4 md:px-6 lg:px-8 pt-5 md:pt-6 pb-4 space-y-4 md:space-y-5">
      <header>
        <h1 className="ops-screen-title">Profile</h1>
        <p
          className="mt-0.5 text-[13px] font-medium"
          style={{ color: 'var(--color-graphite)' }}
        >
          Account &amp; access level
        </p>
      </header>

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
            profile?.role === 'ceo'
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

          {profile?.role === 'ceo' && (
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
    </section>
  );
}
