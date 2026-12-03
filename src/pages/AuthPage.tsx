import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Mail, UserCheck } from 'lucide-react';
import { UPLOADED_LOGO_PATH } from '../components/SplashScreen';
import { useAuth } from '../context/AuthContext';

interface AuthPageProps {
  mode: 'login' | 'signup';
  onNavigate: (path: string) => void;
}

export function AuthPage({ mode, onNavigate }: AuthPageProps) {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    enterGuestMode,
    configStatus,
    platformConfig,
  } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [showEmailForm, setShowEmailForm] = useState(false);

  const handleGoogle = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      onNavigate('/app');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Sign-in popup was closed before completing authentication.');
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGuest = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await enterGuestMode();
      onNavigate('/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch Guest Mode.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!email.trim() || password.length < 6) {
      setError('Enter a valid email address and a password of at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail(name, email, password);
      } else {
        await signInWithEmail(email, password);
        onNavigate('/app');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not enabled in this Firebase project. Use Google Sign-In or Guest Mode, or enable Email/Password under Firebase Console > Authentication > Sign-in method.',
        );
      } else if (msg.includes('Verification email sent') || msg.includes('Account created.')) {
        setInfo(msg);
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to DOXORA</span>
        </button>
      </div>

      <div className="max-w-md w-full mx-auto my-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="space-y-3 text-center">
          <div className="inline-flex bg-white rounded-2xl p-3 border border-slate-100 mx-auto">
            <img
              src={UPLOADED_LOGO_PATH}
              alt="DOXORA — Documents. Simplified."
              referrerPolicy="no-referrer"
              className="w-36 h-auto object-contain"
            />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#111827] dark:text-white">
            {mode === 'signup' ? 'Create your workspace' : 'Sign in to your workspace'}
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Sign in with Google to save files to your cloud account, or explore immediately in Guest
            Mode.
          </p>
        </div>

        {platformConfig.maintenanceMode && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1">
            <p className="font-semibold">Scheduled Maintenance Active</p>
            <p>
              Standard user and guest access is temporarily paused. Only verified platform
              administrators can access the console during maintenance.
            </p>
          </div>
        )}

        {!configStatus.firebaseConfigured && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1">
            <p className="font-semibold">Firebase setup pending</p>
            <p>
              Provide valid project settings in <code className="font-mono">firebase-applet-config.json</code> for cloud accounts. Guest Mode remains available below.
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-700 dark:text-red-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 text-xs text-emerald-700 dark:text-emerald-300"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{info}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy || !configStatus.firebaseConfigured}
            className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
              />
            </svg>
            <span>{busy ? 'Connecting...' : 'Continue with Google'}</span>
          </button>

          {!platformConfig.maintenanceMode && (
            <>
              <button
                type="button"
                onClick={handleGuest}
                disabled={busy}
                className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[#111827] dark:text-white text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <UserCheck className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Continue as Guest</span>
              </button>
              <p className="text-[11px] text-center text-[#64748B] dark:text-slate-400">
                Guest Mode lets you upload, preview, organize into folders, and use PDF tools right
                away in this browser session.
              </p>
            </>
          )}
        </div>

        <div className="relative flex items-center justify-center">
          <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
          <button
            type="button"
            onClick={() => setShowEmailForm((v) => !v)}
            className="px-3 bg-white dark:bg-[#111827] text-xs text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white whitespace-nowrap cursor-pointer"
          >
            {showEmailForm ? 'Hide email option' : 'Or use Email & Password'}
          </button>
          <div className="border-t border-slate-200 dark:border-slate-800 w-full" />
        </div>

        {showEmailForm && (
          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Morgan"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Work or Student Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-[#111827] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              <span>{mode === 'signup' ? 'Create Account with Email' : 'Sign In with Email'}</span>
            </button>
          </form>
        )}

        <p className="text-center text-xs text-[#64748B] dark:text-slate-400">
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                Sign in
              </button>
            </>
          ) : (
            <>
              New to DOXORA?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/signup')}
                className="font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                Create free workspace
              </button>
            </>
          )}
        </p>
      </div>

      <p className="text-center text-xs text-[#64748B] dark:text-slate-500">
        DOXORA · Documents. Simplified.
      </p>
    </div>
  );
}
