import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { useAuth } from '../lib/auth';

export function LoginPage() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Enter your email and password to sign in.');
      return;
    }

    setSubmitting(true);
    const errMessage = await signIn(email, password);
    setSubmitting(false);

    if (errMessage) {
      setError(errMessage);
    }
  }

  return (
    <div
      className="min-h-dvh flex flex-col justify-center px-4 py-8"
      style={{
        backgroundColor: 'var(--color-bone)',
        paddingTop: 'max(32px, var(--safe-top))',
        paddingBottom: 'max(32px, var(--safe-bottom))',
      }}
    >
      <div className="w-full max-w-[400px] mx-auto">
        <div className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-4 flex h-12 w-12 items-center justify-center rounded-full"
            style={{
              backgroundColor: 'var(--color-forest-ink)',
              color: 'var(--color-vivid-lime)',
            }}
          >
            <Lock size={20} strokeWidth={1.75} aria-hidden="true" />
          </div>
          <h1 className="ops-screen-title">Farmstay Operations</h1>
          <p
            className="mt-1 text-[13px] font-medium"
            style={{ color: 'var(--color-graphite)' }}
          >
            Internal Nauf Farmstays workspace
          </p>
        </div>

        <form onSubmit={handleSubmit} className="ops-card space-y-4" noValidate>
          {error && (
            <div
              role="alert"
              className="rounded-[16px] px-4 py-3 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--color-terracotta)',
                color: 'var(--color-deep-rust)',
              }}
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="login-email"
              className="mb-1.5 block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Email
            </label>
            <input
              id="login-email"
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@naufresorts.com"
              className="ops-input"
              disabled={submitting}
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-[12px] font-semibold"
              style={{ color: 'var(--color-graphite)' }}
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="ops-input"
              disabled={submitting}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="ops-btn-primary w-full mt-2"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
