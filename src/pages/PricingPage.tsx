import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { DoxoraLogo } from '../components/DoxoraLogo';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../context/AuthContext';
import { PLAN_CONFIGS, type PlanTierId } from '../types/doxora';

interface PricingPageProps {
  embedded?: boolean;
  onNavigate: (path: string) => void;
}

export function PricingPage({ embedded = false, onNavigate }: PricingPageProps) {
  const { firebaseUser, isGuest, profile, updateUserProfileSettings } = useAuth();
  const [updatingTier, setUpdatingTier] = useState<PlanTierId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isSignedIn = Boolean(isGuest || firebaseUser?.isAnonymous || firebaseUser?.emailVerified);

  const handleSelectPlan = async (tierId: PlanTierId) => {
    if (!isSignedIn) {
      onNavigate('/signup');
      return;
    }
    setUpdatingTier(tierId);
    setNotice(null);
    try {
      await updateUserProfileSettings({ plan: tierId });
      setNotice(`Active workspace quota updated to ${PLAN_CONFIGS[tierId].name} tier limits.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update plan.');
    } finally {
      setUpdatingTier(null);
    }
  };

  const content = (
    <div className="space-y-8">
      <div className="space-y-2 max-w-2xl">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-white">
          Plans &amp; Configurable Quota Architecture
        </h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
          DOXORA structures storage capacities and monthly AI operation quotas across Free,
          Plus, Pro, and Business tiers. Subscription checkout is intentionally left unpriced and
          ready to connect to your preferred billing provider.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {Object.values(PLAN_CONFIGS).map((tier) => {
          const isCurrent = profile?.plan === tier.id;
          return (
            <div
              key={tier.id}
              className={`rounded-2xl p-6 border bg-white dark:bg-[#111827] flex flex-col justify-between gap-6 ${
                isCurrent
                  ? 'border-[#2563EB] ring-1 ring-[#2563EB]'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                    {tier.name}
                  </h2>
                  {isCurrent && (
                    <span className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                      Current Tier
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#64748B] dark:text-slate-400">{tier.audience}</p>
                <div className="py-3 border-y border-slate-100 dark:border-slate-800 space-y-1">
                  <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
                    {tier.storageLabel}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                    {tier.aiRequestsLimit.toLocaleString()} AI actions / mo · {tier.maxFileSizeLabel}
                  </p>
                </div>
                <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  {tier.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={isCurrent || updatingTier === tier.id}
                onClick={() => handleSelectPlan(tier.id)}
                className={`w-full py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  isCurrent
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                }`}
              >
                {isCurrent
                  ? 'Active Plan'
                  : updatingTier === tier.id
                    ? 'Applying...'
                    : isSignedIn
                      ? `Apply ${tier.name} Quota`
                      : `Start with ${tier.name}`}
              </button>
            </div>
          );
        })}
      </div>

      {/* Quota Comparison Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold text-[#111827] dark:text-white">
            Tier Limits Comparison
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-[#64748B] dark:text-slate-400">
              <tr>
                <th className="py-3 px-6 font-medium">Resource Limit</th>
                <th className="py-3 px-4 font-medium text-right">Free</th>
                <th className="py-3 px-4 font-medium text-right">Plus</th>
                <th className="py-3 px-4 font-medium text-right">Pro</th>
                <th className="py-3 px-6 font-medium text-right">Business</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
              <tr>
                <td className="py-3 px-6 font-medium text-[#111827] dark:text-white">
                  Document Storage
                </td>
                <td className="py-3 px-4 text-right">500 MB</td>
                <td className="py-3 px-4 text-right">5 GB</td>
                <td className="py-3 px-4 text-right">25 GB</td>
                <td className="py-3 px-6 text-right">100 GB</td>
              </tr>
              <tr>
                <td className="py-3 px-6 font-medium text-[#111827] dark:text-white">
                  Monthly AI Operations
                </td>
                <td className="py-3 px-4 text-right">100</td>
                <td className="py-3 px-4 text-right">1,000</td>
                <td className="py-3 px-4 text-right">5,000</td>
                <td className="py-3 px-6 text-right">25,000</td>
              </tr>
              <tr>
                <td className="py-3 px-6 font-medium text-[#111827] dark:text-white">
                  Max File Upload Size
                </td>
                <td className="py-3 px-4 text-right">15 MB</td>
                <td className="py-3 px-4 text-right">25 MB</td>
                <td className="py-3 px-4 text-right">25 MB</td>
                <td className="py-3 px-6 text-right">25 MB</td>
              </tr>
              <tr>
                <td className="py-3 px-6 font-medium text-[#111827] dark:text-white">
                  Public Page Ads
                </td>
                <td className="py-3 px-4 text-right">Shown</td>
                <td className="py-3 px-4 text-right">Removed</td>
                <td className="py-3 px-4 text-right">Removed</td>
                <td className="py-3 px-6 text-right">Removed</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {!embedded && (
        <aside
          aria-label="Sponsored placement"
          data-ad-slot="doxora-pricing-banner"
          className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-[#111827]/60 px-6 py-4 text-xs text-[#64748B] dark:text-slate-400"
        >
          Public AdSense Placement Slot · Displayed only on public marketing &amp; pricing pages.
        </aside>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#111827] dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#111827]/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5 text-lg font-bold whitespace-nowrap cursor-pointer"
          >
            <DoxoraLogo size={26} />
            <span className="font-display">DOXORA</span>
          </button>
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1.5 text-sm text-[#64748B] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Home</span>
            </button>
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => onNavigate(isSignedIn ? '/app' : '/signup')}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap"
            >
              {isSignedIn ? 'Workspace' : 'Get Started'}
            </button>
          </div>
        </div>
      </header>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">{content}</main>
    </div>
  );
}
