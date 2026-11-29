import React from 'react';
import {
  ArrowLeft,
  Bell,
  Clock,
  FileDiff,
  FilePenLine,
  GraduationCap,
  Languages,
  SpellCheck2,
  TableProperties,
} from 'lucide-react';

interface PhaseTwoPageProps {
  onNavigate: (path: string) => void;
  highlightedFeature?: string;
}

const PHASE_TWO_FEATURES = [
  {
    id: 'creator',
    name: 'AI Document Creator',
    description: 'An upcoming feature for creating documents more conveniently.',
    icon: FilePenLine,
    badge: 'Coming Soon',
  },
  {
    id: 'extractor',
    name: 'Smart Data Extractor',
    description: 'Extract useful information and data from uploaded documents.',
    icon: TableProperties,
    badge: 'Coming Soon',
  },
  {
    id: 'compare',
    name: 'Document Comparison',
    description: 'Compare two documents and identify their differences.',
    icon: FileDiff,
    badge: 'Coming Soon',
  },
  {
    id: 'translate',
    name: 'AI Document Translator',
    description: 'Translate documents into different languages.',
    icon: Languages,
    badge: 'Coming Soon',
  },
  {
    id: 'grammar',
    name: 'Grammar Checker',
    description: 'Identify grammatical mistakes and improve writing quality.',
    icon: SpellCheck2,
    badge: 'Coming Soon',
  },
  {
    id: 'quiz',
    name: 'AI Quiz Generator',
    description: 'Generate quizzes based on document content.',
    icon: GraduationCap,
    badge: 'Optional · Coming Soon',
  },
];

export function PhaseTwoPage({ onNavigate, highlightedFeature }: PhaseTwoPageProps) {
  return (
    <div className="space-y-8 py-2">
      {/* Hero Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
            <Clock className="w-3.5 h-3.5" />
            <span>Phase 2 Roadmap Preview</span>
          </span>

          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#64748B] dark:text-slate-300">
            <Bell className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
            <span>Stay connected for upcoming updates.</span>
          </span>
        </div>

        <div className="space-y-3 max-w-3xl">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111827] dark:text-white">
            PHASE 2 IS COMING
          </h1>
          <p className="text-base sm:text-lg text-[#64748B] dark:text-slate-300 leading-relaxed">
            We&apos;re building something bigger. Get ready for a new generation of document
            productivity.
          </p>
        </div>

        {/* Non-percentage development progress indicator */}
        <div className="max-w-xl space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#111827] dark:text-white">
              Development Status: In Active Planning &amp; Engineering
            </span>
            <span className="text-[#64748B] dark:text-slate-400">Preview Only</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
            <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-[#2563EB] via-[#60A5FA] to-[#2563EB] animate-pulse" />
          </div>
          <p className="text-[11px] text-[#64748B] dark:text-slate-400">
            All Phase 2 modules shown below are upcoming placeholders and are not active tools yet.
          </p>
        </div>
      </div>

      {/* 6 Handwritten Phase 2 Feature Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {PHASE_TWO_FEATURES.map((feature, idx) => {
          const Icon = feature.icon;
          const isHighlighted =
            highlightedFeature &&
            feature.name.toLowerCase().includes(highlightedFeature.toLowerCase());

          return (
            <div
              key={feature.id}
              style={{ animationDelay: `${idx * 60}ms` }}
              className={`group rounded-2xl border bg-white dark:bg-[#111827] p-6 flex flex-col justify-between gap-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md ${
                isHighlighted
                  ? 'border-[#2563EB] ring-1 ring-[#2563EB]'
                  : 'border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-105">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                    {feature.badge}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                    {feature.name}
                  </h2>
                  <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                    {feature.description}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-[#64748B] dark:text-slate-400">
                <span>Phase 2 Release</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse" />
                  <span>Scheduled</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <button
          type="button"
          onClick={() => onNavigate('/app')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Active Phase 1 Dashboard</span>
        </button>
      </div>
    </div>
  );
}
