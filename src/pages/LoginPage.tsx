import { useRef, useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  useAutoAlignFocusedInput,
  useVisualViewportFrame,
} from '../lib/viewport';

export function LoginPage() {
  const { signIn } = useAuth();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const { isKeyboardOpen } = useVisualViewportFrame(frameRef, true);
  useAutoAlignFocusedInput(frameRef, true);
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
      className="fixed inset-0"
      style={{ backgroundColor: 'var(--color-bone)' }}
    >
      <div
        ref={frameRef}
        className="absolute inset-x-0 flex flex-col overflow-y-auto overscroll-contain px-4"
        style={{
          top: 0,
          height: '100%',
          paddingTop: isKeyboardOpen
            ? 'max(12px, var(--safe-top))'
            : 'max(32px, var(--safe-top))',
          paddingBottom: isKeyboardOpen
            ? '16px'
            : 'max(32px, var(--safe-bottom))',
        }}
      >
        <div className="my-auto w-full max-w-[400px] md:max-w-[440px] mx-auto">
          <div
            className={`flex flex-col items-center text-center transition-[margin] duration-200 ${
              isKeyboardOpen ? 'mb-3' : 'mb-6'
            }`}
          >
            <div
              className={`flex items-center justify-center rounded-full transition-[width,height,margin] duration-200 ${
                isKeyboardOpen ? 'mb-2 h-10 w-10' : 'mb-4 h-12 w-12'
              }`}
              style={{
                backgroundColor: 'var(--color-forest-ink)',
                color: 'var(--color-vivid-lime)',
              }}
            >
              <Lock
                size={isKeyboardOpen ? 18 : 20}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </div>
            <h1 className="ops-screen-title">Farmstay Operations</h1>
            <p
              className="mt-1 text-[13px] font-medium"
              style={{ color: 'var(--color-graphite)' }}
            >
              Internal Nauf Farmstays workspace
            </p>
          </div>

          <form onSubmit={handleSubmit} className="ops-card md:p-7 space-y-4" noValidate>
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
                enterKeyHint="next"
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
                enterKeyHint="go"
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
    </div>
  );
}
