import React from 'react';
import {
  ArrowLeft,
  Bell,
  Clock,
  FileDiff,
  FilePenLine,
  FileSearch,
  Files,
  FolderHeart,
  GraduationCap,
  Languages,
  MessageSquareText,
  Scissors,
  SpellCheck2,
  TableProperties,
} from 'lucide-react';

interface PhaseTwoPageProps {
  onNavigate: (path: string) => void;
  highlightedFeature?: string;
}

const UPCOMING_AI_FEATURES = [
  {
    id: 'assistant',
    name: 'Chat with Documents',
    description:
      'Ask questions directly against your uploaded PDFs, DOCX files, and documents with cited page references.',
    icon: MessageSquareText,
    badge: 'Coming Soon',
  },
  {
    id: 'analyzer',
    name: 'AI Summarise',
    description:
      'Generate short and detailed summaries, key points, important dates, and action items automatically.',
    icon: FileSearch,
    badge: 'Coming Soon',
  },
  {
    id: 'extractor',
    name: 'Smart Data Extractor',
    description: 'Extract useful structured information and tables from uploaded documents.',
    icon: TableProperties,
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
    description: 'Generate interactive quizzes and study packs based on document content.',
    icon: GraduationCap,
    badge: 'Coming Soon',
  },
];

export function PhaseTwoPage({ onNavigate, highlightedFeature }: PhaseTwoPageProps) {
  const activeFeature = highlightedFeature
    ? UPCOMING_AI_FEATURES.find((f) =>
        f.name.toLowerCase().includes(highlightedFeature.toLowerCase()),
      )
    : undefined;

  return (
    <div className="space-y-8 py-2">
      {/* Hero Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
            <Clock className="w-3.5 h-3.5" />
            <span>AI Features · Coming Soon</span>
          </span>

          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#64748B] dark:text-slate-300">
            <Bell className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
            <span>In Active Development</span>
          </span>
        </div>

        <div className="space-y-3 max-w-3xl">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#111827] dark:text-white">
            {activeFeature ? `${activeFeature.name} is Coming Soon` : 'AI FEATURES ARE COMING SOON'}
          </h1>
          <p className="text-base sm:text-lg text-[#64748B] dark:text-slate-300 leading-relaxed">
            {activeFeature
              ? `${activeFeature.description} These AI tools are currently being upgraded and will launch in an upcoming release.`
              : 'All upcoming DOXORA AI tools—including Chat with Documents, AI Summarise, Smart Extractor, and Quiz Generator—are coming soon.'}
          </p>
        </div>

        <div className="max-w-xl space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#111827] dark:text-white">
              Feature Status: Coming Soon
            </span>
            <span className="text-[#64748B] dark:text-slate-400">Preview Only</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
            <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-[#2563EB] via-[#60A5FA] to-[#2563EB] animate-pulse" />
          </div>
          <p className="text-[11px] text-[#64748B] dark:text-slate-400">
            Your Document Library, Document Editor &amp; Creator (Beta), Document Translator (Beta · All Languages &amp; Hinglish), Favorites &amp; Folders, PDF Tools, and Document Comparison (Beta) are active right now.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('/app/documents')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors cursor-pointer"
          >
            <Files className="w-3.5 h-3.5" />
            <span>Open Document Library</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/creator')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#111827] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FilePenLine className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Document Editor &amp; Creator (Beta)</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/translate')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#111827] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Document Translator (Beta)</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/compare')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#111827] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FileDiff className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Document Comparison (Beta)</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/folders')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#111827] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FolderHeart className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Favorites &amp; Folders</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/pdf-tools')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#111827] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>PDF Tools</span>
          </button>
        </div>
      </div>

      {/* Upcoming AI Feature Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {UPCOMING_AI_FEATURES.map((feature, idx) => {
          const Icon = feature.icon;
          const isHighlighted =
            highlightedFeature &&
            feature.name.toLowerCase().includes(highlightedFeature.toLowerCase());

          return (
            <div
              key={feature.id}
              style={{ animationDelay: `${idx * 60}ms` }}
              className={`group rounded-2xl border bg-white dark:bg-[#111827] p-6 flex flex-col justify-between gap-5 transition-all duration-300 ${
                isHighlighted
                  ? 'border-[#2563EB] ring-1 ring-[#2563EB]'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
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
                <span>AI Feature</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse" />
                  <span>Coming Soon</span>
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
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[#111827] dark:text-white text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Dashboard</span>
        </button>
      </div>
    </div>
  );
}
