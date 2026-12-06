import React from 'react';
import { ArrowLeft, Crown } from 'lucide-react';
import { AnnouncementBanner } from '../components/AnnouncementBanner';
import { DoxoraLogo } from '../components/DoxoraLogo';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { VipPlansShowcase } from '../components/VipPlansShowcase';
import { useAuth } from '../context/AuthContext';

interface PricingPageProps {
  embedded?: boolean;
  onNavigate: (path: string) => void;
}

export function PricingPage({ embedded = false, onNavigate }: PricingPageProps) {
  const { firebaseUser, isGuest, profile } = useAuth();
  const isSignedIn = Boolean(isGuest || firebaseUser?.isAnonymous || firebaseUser?.emailVerified);

  const content = (
    <div className="space-y-8">
      {/* Editorial VIP Header */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2.5 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
            <Crown className="w-4 h-4 shrink-0" />
            <span>VIP Membership</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#64748B] dark:text-slate-400 font-medium">
              Preview Only · Paid Plans Coming Soon
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827] dark:text-white text-balance">
            Plans &amp; Pricing
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
            Start free. Upgrade when you need more. Paid plans coming soon—explore each upcoming VIP
            tier below while purchasing remains disabled during development.
          </p>
        </div>

        <div className="lg:text-right space-y-1 shrink-0">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
            Current Workspace Plan
          </p>
          <p className="font-display text-xl font-bold text-[#111827] dark:text-white">
            FREE · Active Now
          </p>
          <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            500 MB storage · 100 AI actions / month
          </p>
        </div>
      </div>

      {/* Progressive Tier Cards + Built For Strip */}
      <VipPlansShowcase
        isSignedIn={isSignedIn}
        activePlanId={profile?.plan ?? 'free'}
        onSelectFree={() => onNavigate(isSignedIn ? '/app' : '/signup')}
      />

      {/* Planned VIP Limits Comparison Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-[#111827] dark:text-white">
            Planned VIP Limits Comparison
          </h2>
          <span className="text-xs text-[#64748B] dark:text-slate-400">
            Preview Only · Paid Tiers Coming Soon
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-[#64748B] dark:text-slate-400">
              <tr>
                <th className="py-3.5 px-6 font-semibold">Resource / Feature</th>
                <th className="py-3.5 px-4 font-semibold text-right text-[#111827] dark:text-white">
                  Free (Active)
                </th>
                <th className="py-3.5 px-4 font-semibold text-right text-[#2563EB] dark:text-[#60A5FA]">
                  Plus (Soon)
                </th>
                <th className="py-3.5 px-4 font-semibold text-right text-[#1E3A8A] dark:text-blue-300">
                  Pro (Soon)
                </th>
                <th className="py-3.5 px-6 font-semibold text-right text-amber-700 dark:text-amber-300">
                  Business (Soon)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
              <tr>
                <td className="py-3.5 px-6 font-medium text-[#111827] dark:text-white">
                  Monthly Price
                </td>
                <td className="py-3.5 px-4 text-right font-semibold">Rs. 0 forever</td>
                <td className="py-3.5 px-4 text-right">Rs. 99 / mo</td>
                <td className="py-3.5 px-4 text-right font-medium">Rs. 199 / mo</td>
                <td className="py-3.5 px-6 text-right font-medium">Rs. 299 / mo</td>
              </tr>
              <tr>
                <td className="py-3.5 px-6 font-medium text-[#111827] dark:text-white">
                  Quarterly / Annual
                </td>
                <td className="py-3.5 px-4 text-right text-[#64748B]">Free</td>
                <td className="py-3.5 px-4 text-right">Rs. 199 / qtr · Rs. 299 / yr</td>
                <td className="py-3.5 px-4 text-right">Rs. 299 / qtr · Rs. 399 / yr</td>
                <td className="py-3.5 px-6 text-right">Rs. 399 / qtr · Rs. 499 / yr</td>
              </tr>
              <tr>
                <td className="py-3.5 px-6 font-medium text-[#111827] dark:text-white">
                  Document Storage
                </td>
                <td className="py-3.5 px-4 text-right">500 MB</td>
                <td className="py-3.5 px-4 text-right">5 GB</td>
                <td className="py-3.5 px-4 text-right font-medium">25 GB</td>
                <td className="py-3.5 px-6 text-right font-medium">100 GB</td>
              </tr>
              <tr>
                <td className="py-3.5 px-6 font-medium text-[#111827] dark:text-white">
                  Monthly AI Actions
                </td>
                <td className="py-3.5 px-4 text-right">100</td>
                <td className="py-3.5 px-4 text-right">1,000</td>
                <td className="py-3.5 px-4 text-right font-medium">5,000</td>
                <td className="py-3.5 px-6 text-right font-medium">25,000</td>
              </tr>
              <tr>
                <td className="py-3.5 px-6 font-medium text-[#111827] dark:text-white">
                  Max File Upload Size
                </td>
                <td className="py-3.5 px-4 text-right">15 MB</td>
                <td className="py-3.5 px-4 text-right">25 MB</td>
                <td className="py-3.5 px-4 text-right">25 MB</td>
                <td className="py-3.5 px-6 text-right">25 MB</td>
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
