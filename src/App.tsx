import { AuthProvider, useAuth } from './lib/auth';
import { AppShell } from './components/AppShell';
import { LoginPage } from './pages/LoginPage';

function AuthGate() {
  const { user, profile, loading, profileError, signOut, refreshProfile } =
    useAuth();

  if (loading) {
    return (
      <div
        className="min-h-dvh flex items-center justify-center px-4"
        style={{ backgroundColor: 'var(--color-bone)' }}
      >
        <div
          className="ops-animate-fade-in ops-card w-full max-w-[300px] space-y-3 text-center"
          role="status"
          aria-live="polite"
        >
          <div className="mx-auto flex items-center justify-center gap-1.5">
            <span
              className="ops-skeleton inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: 'var(--color-forest-ink)' }}
            />
            <span
              className="ops-skeleton inline-block h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: 'var(--color-forest-ink)',
                animationDelay: '150ms',
              }}
            />
            <span
              className="ops-skeleton inline-block h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: 'var(--color-forest-ink)',
                animationDelay: '300ms',
              }}
            />
          </div>
          <p
            className="text-[13px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            Loading workspace...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (profileError || !profile) {
    return (
      <div
        className="min-h-dvh flex items-center justify-center px-4"
        style={{ backgroundColor: 'var(--color-bone)' }}
      >
        <div className="ops-card w-full max-w-[400px] space-y-4">
          <div
            role="alert"
            className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--color-terracotta)',
              color: 'var(--color-deep-rust)',
            }}
          >
            {profileError || 'Unable to verify your operations role.'}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="ops-btn-primary flex-1"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="ops-btn-secondary flex-1"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <AppShell profile={profile} />;
}

export function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}

export default App;
