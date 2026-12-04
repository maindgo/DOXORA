import React from 'react';
import { ArrowLeft, Clock, FileDiff, FilePenLine, Files, FolderHeart, History, Languages, Scissors } from 'lucide-react';

interface PhaseTwoPanelProps {
  title: string;
  description: string;
  onNavigate: (path: string) => void;
}

export function PhaseTwoPanel({ title, description, onNavigate }: PhaseTwoPanelProps) {
  return (
    <div className="max-w-3xl mx-auto py-8">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 space-y-6">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
          <Clock className="w-4 h-4 shrink-0" />
          <span>AI Feature · Coming Soon</span>
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-white">
            {title}
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
            {description}
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400 pt-1">
            This AI feature is currently marked as Coming Soon and is planned for an upcoming release.
          </p>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
            Available right now
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('/app/documents')}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-left text-xs font-medium text-[#111827] dark:text-white cursor-pointer"
            >
              <Files className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Document Library &amp; Upload</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/folders')}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-left text-xs font-medium text-[#111827] dark:text-white cursor-pointer"
            >
              <FolderHeart className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Favorites &amp; Folders</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/pdf-tools')}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-left text-xs font-medium text-[#111827] dark:text-white cursor-pointer"
            >
              <Scissors className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>PDF Merge / Split / Compress</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/translate')}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-left text-xs font-medium text-[#111827] dark:text-white cursor-pointer"
            >
              <Languages className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Document Translator (Beta · All Languages)</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/compare')}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-left text-xs font-medium text-[#111827] dark:text-white cursor-pointer"
            >
              <FileDiff className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Document Comparison (Beta)</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/creator')}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-left text-xs font-medium text-[#111827] dark:text-white cursor-pointer"
            >
              <FilePenLine className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Document Editor &amp; Creator (Beta)</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/history')}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-left text-xs font-medium text-[#111827] dark:text-white cursor-pointer"
            >
              <History className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Activity History</span>
            </button>
          </div>
        </div>

        <div>
          <button
            type="button"
            onClick={() => onNavigate('/app')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Dashboard</span>
          </button>
        </div>
      </div>
    </div>
  );
}
