import React, { useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  Check,
  Clock,
  Crown,
  Gem,
  GraduationCap,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { PLAN_BUILT_FOR, PLAN_CONFIGS, type PlanTierId } from '../types/doxora';

export type BillingCyclePreview = 'monthly' | 'quarterly' | 'annual';

interface VipPlansShowcaseProps {
  isSignedIn: boolean;
  activePlanId?: PlanTierId;
  onSelectFree: () => void;
}

const CYCLE_PRICES: Record<
  PlanTierId,
  Record<BillingCyclePreview, { amount: string; period: string; sublines: string[] }>
> = {
  free: {
    monthly: { amount: 'Rs. 0', period: 'forever', sublines: [] },
    quarterly: { amount: 'Rs. 0', period: 'forever', sublines: [] },
    annual: { amount: 'Rs. 0', period: 'forever', sublines: [] },
  },
  plus: {
    monthly: {
      amount: 'Rs. 99',
      period: 'per month',
      sublines: ['Rs. 199 / quarter', 'Rs. 299 / year'],
    },
    quarterly: {
      amount: 'Rs. 199',
      period: 'per quarter',
      sublines: ['Rs. 99 / month', 'Rs. 299 / year'],
    },
    annual: {
      amount: 'Rs. 299',
      period: 'per year',
      sublines: ['Rs. 99 / month', 'Rs. 199 / quarter'],
    },
  },
  pro: {
    monthly: {
      amount: 'Rs. 199',
      period: 'per month',
      sublines: ['Rs. 299 / quarter', 'Rs. 399 / year'],
    },
    quarterly: {
      amount: 'Rs. 299',
      period: 'per quarter',
      sublines: ['Rs. 199 / month', 'Rs. 399 / year'],
    },
    annual: {
      amount: 'Rs. 399',
      period: 'per year',
      sublines: ['Rs. 199 / month', 'Rs. 299 / quarter'],
    },
  },
  business: {
    monthly: {
      amount: 'Rs. 299',
      period: 'per month',
      sublines: ['Rs. 399 / quarter', 'Rs. 499 / year'],
    },
    quarterly: {
      amount: 'Rs. 399',
      period: 'per quarter',
      sublines: ['Rs. 299 / month', 'Rs. 499 / year'],
    },
    annual: {
      amount: 'Rs. 499',
      period: 'per year',
      sublines: ['Rs. 299 / month', 'Rs. 399 / quarter'],
    },
  },
};

const BUILT_FOR_ICONS = [
  GraduationCap,
  Briefcase,
  BookOpen,
  Crown,
  Building2,
] as const;

export function VipPlansShowcase({
  isSignedIn,
  activePlanId = 'free',
  onSelectFree,
}: VipPlansShowcaseProps) {
  const [cycle, setCycle] = useState<BillingCyclePreview>('monthly');

  return (
    <div className="space-y-8">
      {/* Preview Toolbar: Active Status Notice & Billing Preview Toggle */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-slate-400">
          <Clock className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
          <span>Preview mode only</span>
          <span aria-hidden="true">·</span>
          <span>Free tier is active now</span>
          <span aria-hidden="true">·</span>
          <span>Paid VIP checkout is under progress</span>
        </div>

        {/* Interactive Billing Cycle Preview Switcher */}
        <div
          role="group"
          aria-label="Preview VIP billing interval"
          className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start md:self-auto"
        >
          {(
            [
              { id: 'monthly', label: 'Monthly' },
              { id: 'quarterly', label: 'Quarterly' },
              { id: 'annual', label: 'Yearly' },
            ] as const
          ).map((item) => {
            const active = cycle === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCycle(item.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#1E293B] text-[#111827] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 Progressive Tier Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
        {Object.values(PLAN_CONFIGS).map((tier) => {
          const isFree = tier.id === 'free';
          const isPlus = tier.id === 'plus';
          const isPro = tier.id === 'pro';
          const isBusiness = tier.id === 'business';
          const isCurrent = isSignedIn && activePlanId === tier.id;
          const pricing = CYCLE_PRICES[tier.id][cycle];

          const TierIcon = isFree
            ? ShieldCheck
            : isPlus
              ? Sparkles
              : isPro
                ? Crown
                : Gem;

          // Progressive card container aesthetics per tier
          const cardClass = isFree
            ? `bg-white dark:bg-[#111827] text-[#111827] dark:text-slate-100 ${
                isCurrent
                  ? 'border-[#2563EB] ring-1 ring-[#2563EB]'
                  : 'border-slate-200 dark:border-slate-800'
              }`
            : isPlus
              ? 'bg-gradient-to-b from-[#EFF6FF] via-white to-white dark:from-[#0F1E3A] dark:via-[#111827] dark:to-[#111827] text-[#111827] dark:text-slate-100 border-blue-200 dark:border-blue-800/70'
              : isPro
                ? 'bg-gradient-to-b from-[#0F172A] via-[#111827] to-[#0B1120] text-white border-[#3B82F6]/60 shadow-lg shadow-blue-950/15'
                : 'bg-gradient-to-b from-[#1C1917] via-[#141210] to-[#0C0A09] text-white border-amber-500/45 shadow-lg shadow-amber-950/15';

          const topBandClass = isFree
            ? 'bg-slate-50 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-[#111827] dark:text-white'
            : isPlus
              ? 'bg-gradient-to-r from-[#1D4ED8] to-[#2563EB] border-blue-600/40 text-white'
              : isPro
                ? 'bg-gradient-to-r from-[#1E3A8A] via-[#2563EB]/90 to-[#1D4ED8] border-blue-400/30 text-white'
                : 'bg-gradient-to-r from-[#78350F] via-[#B45309] to-[#92400E] border-amber-400/30 text-amber-50';

          const tierSubtitle = isFree
            ? 'Essential Workspace'
            : isPlus
              ? 'Creator & Translation'
              : isPro
                ? 'Flagship Intelligence'
                : 'Executive Enterprise';

          const dividerClass =
            isPro || isBusiness
              ? 'border-white/10'
              : 'border-slate-200/80 dark:border-slate-800';

          const checkWrapClass = isFree
            ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
            : isPlus
              ? 'bg-blue-600/15 text-[#2563EB] dark:bg-blue-500/25 dark:text-[#60A5FA]'
              : isPro
                ? 'bg-blue-400/20 text-[#93C5FD]'
                : 'bg-amber-400/20 text-amber-300';

          return (
            <div
              key={tier.id}
              className={`rounded-2xl border overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5 ${cardClass}`}
            >
              <div>
                {/* Tier Prestige Header */}
                <div className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${topBandClass}`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TierIcon
                      className={`w-4 h-4 shrink-0 ${
                        isFree
                          ? 'text-[#2563EB] dark:text-[#60A5FA]'
                          : isBusiness
                            ? 'text-amber-200'
                            : 'text-white'
                      }`}
                    />
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold tracking-wider uppercase truncate">
                        {tier.name}
                      </h3>
                      <p
                        className={`text-[11px] truncate ${
                          isFree
                            ? 'text-[#64748B] dark:text-slate-400'
                            : isBusiness
                              ? 'text-amber-100/80'
                              : 'text-blue-100/90'
                        }`}
                      >
                        {tierSubtitle}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      isFree
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : isBusiness
                          ? 'text-amber-200'
                          : 'text-blue-100'
                    }`}
                  >
                    {isFree ? (isCurrent ? 'Active' : 'Free') : 'VIP'}
                  </span>
                </div>

                {/* Price & Billing Breakdown */}
                <div className={`px-5 pt-6 pb-5 border-b space-y-2 ${dividerClass}`}>
                  <div className="flex items-baseline gap-2">
                    <p
                      className={`font-display text-3xl font-extrabold tabular-nums tracking-tight ${
                        isBusiness
                          ? 'text-amber-200'
                          : isPro
                            ? 'text-white'
                            : 'text-[#111827] dark:text-white'
                      }`}
                    >
                      {pricing.amount}
                    </p>
                    <span
                      className={`text-xs font-medium ${
                        isPro || isBusiness
                          ? 'text-slate-300'
                          : 'text-[#64748B] dark:text-slate-400'
                      }`}
                    >
                      {pricing.period}
                    </span>
                  </div>

                  {pricing.sublines.length > 0 ? (
                    <div
                      className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium tabular-nums ${
                        isBusiness
                          ? 'text-amber-200/80'
                          : isPro
                            ? 'text-blue-200/85'
                            : 'text-[#475569] dark:text-slate-300'
                      }`}
                    >
                      <span>{pricing.sublines[0]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{pricing.sublines[1]}</span>
                    </div>
                  ) : (
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      No card required · Always free
                    </p>
                  )}

                  <p
                    className={`pt-1 text-xs leading-relaxed ${
                      isPro || isBusiness
                        ? 'text-slate-300/90'
                        : 'text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    {tier.audience}
                  </p>
                </div>

                {/* Features List */}
                <ul
                  className={`px-5 py-5 space-y-3 text-xs ${
                    isPro || isBusiness ? 'text-slate-100' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {tier.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 leading-snug">
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${checkWrapClass}`}
                      >
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Action Footer (Strict Preview-Only for Paid VIP Plans) */}
              <div className="px-5 pb-5 pt-1">
                {isFree ? (
                  <button
                    type="button"
                    onClick={onSelectFree}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-bold tracking-wider uppercase bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors cursor-pointer"
                  >
                    {tier.badgeText}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    title="VIP paid plan under progress — preview only"
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold tracking-wider uppercase border cursor-not-allowed transition-colors ${
                      isPlus
                        ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-[#1D4ED8] dark:text-blue-200'
                        : isPro
                          ? 'bg-white/10 border-blue-400/40 text-blue-100'
                          : 'bg-amber-400/15 border-amber-400/45 text-amber-200'
                    }`}
                  >
                    {tier.badgeText}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* BUILT FOR Audience Strip */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs font-bold tracking-wider uppercase text-[#111827] dark:text-white">
            Built For
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Designed to scale cleanly across individual and team document workflows
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {PLAN_BUILT_FOR.map((role, idx) => {
            const Icon = BUILT_FOR_ICONS[idx] ?? Briefcase;
            return (
              <div
                key={role}
                className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-xs font-medium text-[#1E293B] dark:text-slate-200"
              >
                <Icon className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                <span className="truncate">{role}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
