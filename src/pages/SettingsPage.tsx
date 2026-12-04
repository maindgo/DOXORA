import React, { useState } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { formatAppError } from '../lib/appErrors';
import { formatBytes, PLAN_CONFIGS, type PlanTierId } from '../types/doxora';

export function SettingsPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const {
    firebaseUser,
    isGuest,
    profile,
    documents,
    signInWithGoogle,
    logout,
    updateUserProfileSettings,
    deleteAccountCompletely,
  } = useAuth();
  const { theme, setTheme } = useTheme();

  const [displayName, setDisplayName] = useState(
    profile?.displayName || firebaseUser?.displayName || '',
  );
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTyped, setDeleteTyped] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);
    try {
      await updateUserProfileSettings({
        displayName,
        themePreference: theme,
      });
      setSavedMsg('Profile and appearance settings updated.');
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Unable to save settings.'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmAccountDelete = async () => {
    setDeleting(true);
    setErrorMsg(null);
    try {
      await deleteAccountCompletely();
      setDeleteOpen(false);
      onNavigate('/');
    } catch (err) {
      const msg = formatAppError(err, 'Account deletion failed.');
      if (msg.includes('requires-recent-login')) {
        setErrorMsg(
          'For security, deleting your account requires a recent login. Please sign out, sign back in, and retry deletion.',
        );
      } else {
        setErrorMsg(msg);
      }
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const handlePlanChange = async (nextPlan: PlanTierId) => {
    setErrorMsg(null);
    setSavedMsg(null);
    try {
      await updateUserProfileSettings({ plan: nextPlan });
      setSavedMsg(`Updated workspace tier to ${PLAN_CONFIGS[nextPlan].name}.`);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Unable to update workspace tier.'));
    }
  };

  const currentPlan = PLAN_CONFIGS[profile?.plan ?? 'free'];
  const storageUsed = profile?.storageUsedBytes ?? 0;
  const storageLimit = profile?.storageLimitBytes ?? currentPlan.storageLimitBytes;

  return (
    <div className="max-w-3xl space-y-6">
      {savedMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {savedMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Profile & Theme */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5"
      >
        <h1 className="font-display text-lg font-bold text-[#111827] dark:text-white">
          User Profile &amp; Preferences
        </h1>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
              Display Name
            </label>
            <input
              type="text"
              maxLength={120}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
              {isGuest ? 'Account Status' : 'Verified Email'}
            </label>
            <input
              type="text"
              disabled
              value={isGuest ? 'Temporary Guest Session' : profile?.email || firebaseUser?.email || ''}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
            Appearance Mode
          </label>
          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`px-4 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-slate-500 hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              Light Mode
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`px-4 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-[#111827] text-white shadow-xs'
                  : 'text-slate-500 hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              Dark Mode
            </button>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Storage & Configurable Plan Quotas */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
              Storage &amp; Plan Quotas
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Active Tier: {currentPlan.name} · {documents.length} files stored
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/app/plans')}
            className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
          >
            Compare / Switch Tier
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs text-[#64748B] dark:text-slate-400">Storage Usage</p>
            <p className="font-mono text-lg font-bold tabular-nums">
              {formatBytes(storageUsed)} / {formatBytes(storageLimit)}
            </p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
            <p className="text-xs text-[#64748B] dark:text-slate-400">AI Requests Used</p>
            <p className="font-mono text-lg font-bold tabular-nums">
              {profile?.aiRequestsUsed ?? 0} / {(profile?.aiRequestsLimit ?? 100).toLocaleString()}
            </p>
          </div>
        </div>

        <div className="pt-2">
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
            Active Quota Preset
          </label>
          <select
            value={profile?.plan ?? 'free'}
            onChange={(e) => void handlePlanChange(e.target.value as PlanTierId)}
            className="w-full sm:w-64 px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            {Object.values(PLAN_CONFIGS).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.storageLabel} · {p.aiRequestsLimit.toLocaleString()} AI ops)
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Privacy & Security Status */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
          <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
            Privacy &amp; Security Controls
          </h2>
        </div>
        <ul className="space-y-1.5 text-xs text-[#64748B] dark:text-slate-300">
          <li>
            {isGuest
              ? 'Guest Session: Files and results are stored only in your current browser tab and cleared when you exit.'
              : (
                <>
                  Firebase Authentication &amp; Firestore Rules: Active (data strictly scoped to UID{' '}
                  <code className="font-mono">{firebaseUser?.uid}</code>)
                </>
              )}
          </li>
          <li>
            AI Processing: Handled securely through server-side workspace endpoints.
          </li>
          <li>
            Uploaded documents are isolated inside untrusted data tags during AI processing.
          </li>
        </ul>
      </section>

      {isGuest ? (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
            Save Your Workspace Permanently
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
            You are currently exploring DOXORA in Guest Mode. Sign in with Google to save your
            library, folders, and history across sessions, or exit to clear this guest session.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => signInWithGoogle()}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
            >
              Sign in with Google
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                onNavigate('/login');
              }}
              className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Exit Guest Session
            </button>
          </div>
        </section>
      ) : (
        <section className="bg-white dark:bg-[#111827] border border-red-200 dark:border-red-900/60 rounded-2xl p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-red-700 dark:text-red-400">
            Delete Account &amp; Data
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
            Permanently remove your profile, uploaded files, folders, saved drafts, and activity
            history. This action cannot be undone.
          </p>
          <button
            type="button"
            onClick={() => {
              setDeleteTyped('');
              setDeleteOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 text-white hover:bg-red-700 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete My Account</span>
          </button>
        </section>
      )}

      <ConfirmModal
        open={deleteOpen}
        title="Permanently delete your DOXORA account?"
        description="All documents, storage objects, folders, saved drafts, and activity logs owned by your account will be erased permanently."
        confirmLabel="Delete Account Permanently"
        danger
        loading={deleting}
        requireText="DELETE"
        typedText={deleteTyped}
        onTypedTextChange={setDeleteTyped}
        onConfirm={handleConfirmAccountDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
