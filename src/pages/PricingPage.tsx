import React from 'react';
import { ArrowLeft, Bell, Clock } from 'lucide-react';
import { AnnouncementBanner } from '../components/AnnouncementBanner';
import { DoxoraLogo } from '../components/DoxoraLogo';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../context/AuthContext';
import { PLAN_CONFIGS } from '../types/doxora';

interface PricingPageProps {
  embedded?: boolean;
  onNavigate: (path: string) => void;
}

export function PricingPage({ embedded = false, onNavigate }: PricingPageProps) {
  const { firebaseUser, isGuest, profile } = useAuth();
  const isSignedIn = Boolean(isGuest || firebaseUser?.isAnonymous || firebaseUser?.emailVerified);

  const content = (
    <div className="space-y-8">
      {/* Coming Soon Hero Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
            <Clock className="w-3.5 h-3.5" />
            <span>Plans &amp; Subscriptions · Coming Soon</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#64748B] dark:text-slate-300">
            <Bell className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
            <span>Free Workspace Active Today</span>
          </span>
        </div>

        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-white">
            PLANS &amp; UPGRADES ARE COMING SOON
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
            Subscription billing and expanded storage tiers (Plus, Pro, and Business) are currently
            under development. All active accounts continue using the Free Workspace tier with zero
            interruptions while we finalize our upcoming plans.
          </p>
        </div>

        {/* Non-percentage development progress indicator */}
        <div className="max-w-lg space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#111827] dark:text-white">
              Plan &amp; Billing Release Status: In Preparation
            </span>
            <span className="text-[#64748B] dark:text-slate-400">Preview Only</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-[#2563EB] via-[#60A5FA] to-[#2563EB] animate-pulse" />
          </div>
        </div>
      </div>

      {/* Upcoming Plans Preview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {Object.values(PLAN_CONFIGS).map((tier) => {
          const isFree = tier.id === 'free';
          const isCurrent = isSignedIn && (profile?.plan === tier.id || (isFree && !profile?.plan));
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
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      isFree
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-100 text-[#64748B] dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {isFree ? (isCurrent ? 'Active Tier' : 'Available Free') : 'Coming Soon'}
                  </span>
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

              {isFree ? (
                <button
                  type="button"
                  onClick={() => onNavigate(isSignedIn ? '/app' : '/signup')}
                  className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors cursor-pointer"
                >
                  {isSignedIn ? 'Active in Workspace' : 'Start Free Workspace'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed"
                >
                  Coming Soon
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Quota Comparison Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-[#111827] dark:text-white">
            Planned Tier Limits Comparison
          </h3>
          <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
            Paid Tiers Coming Soon
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-[#64748B] dark:text-slate-400">
              <tr>
                <th className="py-3 px-6 font-medium">Resource Limit</th>
                <th className="py-3 px-4 font-medium text-right">Free</th>
                <th className="py-3 px-4 font-medium text-right">Plus (Soon)</th>
                <th className="py-3 px-4 font-medium text-right">Pro (Soon)</th>
                <th className="py-3 px-6 font-medium text-right">Business (Soon)</th>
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
      <AnnouncementBanner />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">{content}</main>
    </div>
  );
}
