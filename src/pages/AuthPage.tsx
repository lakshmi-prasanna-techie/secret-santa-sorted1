import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { apiFetch, setAuthToken } from '../api.ts';
import type { ExchangeListItem, UserInfo } from '../types.ts';

interface AuthPageProps {
  mode: 'login' | 'signup';
  intentHint?: 'create' | 'join' | null;
  onSwitchMode: (mode: 'login' | 'signup') => void;
  onBackToLanding: () => void;
  onAuthenticated: (user: UserInfo, exchanges: ExchangeListItem[]) => void;
}

export function AuthPage({
  mode,
  intentHint,
  onSwitchMode,
  onBackToLanding,
  onAuthenticated,
}: AuthPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function switchForm(next: 'login' | 'signup') {
    setError(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    onSwitchMode(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError('Enter your username.');
      return;
    }

    if (mode === 'signup') {
      if (trimmedUsername.length < 3 || trimmedUsername.length > 30) {
        setError('Username must be between 3 and 30 characters.');
        return;
      }
      if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUsername)) {
        setError('Username can only use letters, numbers, dots, underscores, or hyphens.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      setAuthToken(null);
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { username: trimmedUsername, password, rememberMe }
          : { username: trimmedUsername, password, confirmPassword };
      const res = await apiFetch<{
        token: string;
        user: UserInfo;
        exchanges: ExchangeListItem[];
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
        skipAuth: true,
      });
      if (!res.token || !res.user?.id) {
        throw new Error('Authentication did not return a valid user session.');
      }
      setAuthToken(res.token);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(res.user, res.exchanges ?? []);
    } catch (err) {
      setAuthToken(null);
      setError(err instanceof Error ? err.message : 'Unable to complete sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-6">
      <div className="relative z-[1] w-full max-w-[460px] mx-auto">
        <header className="flex items-center justify-between gap-4 mb-4">
          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-evergreen transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={onBackToLanding}
            className="font-display text-sm font-medium text-evergreen/75 hover:text-evergreen transition-colors whitespace-nowrap"
          >
            Secret Santa, Sorted
          </button>
        </header>

        <main>
          <div className="relative bg-white/95 backdrop-blur-sm border border-hairline rounded-2xl p-7 sm:p-9 shadow-[0_18px_45px_-28px_rgba(22,55,43,0.3)] overflow-hidden">
          {/* Delicate festive top border accent */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-evergreen via-[#C5A463] to-cranberry"
          />

          <div className="text-center mb-6">
            <div aria-hidden="true" className="inline-flex items-center justify-center gap-2 mb-2 text-[#C5A463]">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="festive-twinkle">
                <path d="M12 2l2.1 7.2L21 12l-6.9 2.8L12 22l-2.1-7.2L3 12l6.9-2.8L12 2z" />
              </svg>
              <span className="font-script text-xl text-cranberry">
                {mode === 'login' ? 'Welcome back' : 'Join the merriment'}
              </span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="currentColor"
                className="festive-twinkle"
                style={{ animationDelay: '1.2s' }}
              >
                <path d="M12 2l2.1 7.2L21 12l-6.9 2.8L12 22l-2.1-7.2L3 12l6.9-2.8L12 2z" />
              </svg>
            </div>

            <h1 className="font-display text-2xl sm:text-[28px] font-semibold text-evergreen leading-tight">
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </h1>
            {mode !== 'login' && (
              <p className="mt-1.5 text-sm text-ink-muted">
                {intentHint === 'create'
                  ? 'Sign in to start your Christmas gift exchange.'
                  : intentHint === 'join'
                    ? 'Sign in to join using your invitation code.'
                    : 'Choose a unique username to keep your match private.'}
              </p>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="auth-username" className="block text-xs font-medium text-ink mb-1.5">
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                minLength={mode === 'signup' ? 3 : 1}
                maxLength={30}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={mode === 'signup' ? 'Choose a unique username' : 'Your username'}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/50 focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
              />
              {mode === 'signup' && (
                <p className="mt-1 text-[11px] text-ink-muted">
                  3–30 characters: letters, numbers, dots, underscores, or hyphens.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-ink mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'signup' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/50 focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-muted hover:text-evergreen transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-confirm-password" className="block text-xs font-medium text-ink mb-1.5">
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-hairline rounded-lg text-ink placeholder:text-ink-muted/50 focus:outline-none focus:ring-2 focus:ring-evergreen/20 focus:border-evergreen"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    aria-pressed={showConfirmPassword}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-muted hover:text-evergreen transition-colors"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'login' && (
              <label className="flex items-center gap-2.5 cursor-pointer select-none pt-0.5">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-hairline accent-evergreen focus:ring-evergreen/30"
                />
                <span className="text-xs text-ink-muted">Remember me</span>
              </label>
            )}

            {error && (
              <p
                role="alert"
                className="text-sm text-cranberry bg-cranberry-mist border border-cranberry/20 rounded-lg px-3.5 py-2.5"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2.5 text-sm font-medium text-white bg-evergreen hover:bg-evergreen-soft rounded-lg transition-colors disabled:opacity-50"
            >
              {loading
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-ink-muted">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => switchForm('signup')}
                className="font-medium text-evergreen hover:underline"
              >
                Don&apos;t have an account? Create one.
              </button>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchForm('login')}
                  className="font-medium text-evergreen hover:underline"
                >
                  Sign in.
                </button>
              </>
            )}
          </p>
        </div>
        </main>

        <footer className="mt-6 pt-3 border-t border-[rgba(0,0,0,0.08)] text-center">
          <p className="text-xs text-ink-muted">
            Secret Santa, Sorted
          </p>
        </footer>
      </div>
    </div>
  );
}
