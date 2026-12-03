import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  FileCheck2,
  FileDiff,
  FileSearch,
  FileText,
  GraduationCap,
  Languages,
  Moon,
  Scissors,
  ShieldCheck,
  Sun,
  TableProperties,
} from 'lucide-react';
import { DoxoraLogo } from '../components/DoxoraLogo';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { PLAN_CONFIGS } from '../types/doxora';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

const FAQS = [
  {
    q: 'Which document formats does DOXORA support?',
    a: 'You can upload PDF, DOCX, TXT, and document images (PNG, JPG, WEBP). Text is extracted automatically so you can search, analyze, translate, compare, and query files immediately.',
  },
  {
    q: 'Does the AI Document Assistant make up facts outside my file?',
    a: 'No. Every answer from the AI Document Assistant is constrained to the extracted text of your selected document(s) and includes page or section references. If a detail is absent, the assistant states that it does not appear in the file.',
  },
  {
    q: 'Are PDF tools like Merge, Split, Rotate, and Reorder real?',
    a: 'Yes. All six PDF tools—Merge, Split, Compress, Rotate, Reorder, and Extract Pages—run directly on your PDF binary bytes in the browser and generate downloadable PDFs you can save back to your library.',
  },
  {
    q: 'How are my uploaded documents secured?',
    a: 'Files and metadata are scoped strictly to your authenticated user ID using Firebase Authentication and Firestore Security Rules. Gemini API keys stay exclusively on the server and are never exposed to the browser.',
  },
  {
    q: 'Can I configure storage and AI usage limits across plans?',
    a: 'Yes. Free, Plus, Pro, and Business plan structures are built into the database with configurable storage and AI operation quotas, ready for future billing integration without disrupting your workspace.',
  },
];

export function LandingPage({ onNavigate }: LandingPageProps) {
  const { firebaseUser, isGuest, enterGuestMode, platformConfig } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [featureImgFailed, setFeatureImgFailed] = useState(false);
  const [avatarImgFailed, setAvatarImgFailed] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [guestError, setGuestError] = useState<string | null>(null);

  const isSignedIn = Boolean(isGuest || firebaseUser?.isAnonymous || firebaseUser?.emailVerified);
  const primaryCtaPath = isSignedIn ? '/app' : '/signup';
  const primaryCtaLabel = isSignedIn ? 'Open Workspace' : 'Get Started';

  const handleGuestLaunch = async () => {
    setGuestError(null);
    setGuestLoading(true);
    try {
      await enterGuestMode();
      onNavigate('/app');
    } catch (err) {
      setGuestError(
        err instanceof Error
          ? err.message
          : 'Unable to launch Guest Mode right now. Please try again.',
      );
    } finally {
      setGuestLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#111827] dark:text-slate-100">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#F8FAFC]/90 dark:bg-[#0B1120]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single clean brand wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#111827] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <DoxoraLogo size={28} />
            <span className="font-display">DOXORA</span>
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#64748B] dark:text-slate-300">
            <a
              href="#capabilities"
              className="hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#workflow"
              className="hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Workflow
            </a>
            <a
              href="#plans"
              className="hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Plans
            </a>
            <a
              href="#faq"
              className="hover:text-[#111827] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
          </nav>

          {/* Zone 3: Right-side Download App & Primary Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => onNavigate(primaryCtaPath)}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {primaryCtaLabel}
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">
                Documents. Simplified.
              </p>
              <h1 className="font-display font-bold tracking-tight text-[#111827] dark:text-white text-[clamp(2.25rem,4vw,3.6rem)] leading-[1.1] text-balance max-w-2xl">
                Your documents, working smarter from upload to export.
              </h1>
              <p className="text-base sm:text-lg text-[#64748B] dark:text-slate-300 leading-relaxed max-w-xl">
                DOXORA unifies document storage, folder and favorite organization, real browser PDF
                tools, and upcoming AI document intelligence in one calm workspace.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate(primaryCtaPath)}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{isSignedIn ? 'Go to Dashboard' : 'Start Free Workspace'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                {!isSignedIn ? (
                  <>
                    {!platformConfig.maintenanceMode && (
                      <button
                        type="button"
                        disabled={guestLoading}
                        onClick={handleGuestLaunch}
                        className="px-5 py-3 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-[#111827] dark:text-slate-200 hover:border-[#2563EB] hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {guestLoading ? 'Starting Guest...' : 'Continue as Guest'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('/login')}
                      className="px-2 py-3 text-sm font-medium text-[#64748B] dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Sign In
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('/app/pdf-tools')}
                    className="px-4 py-3 text-sm font-medium text-[#111827] dark:text-slate-200 hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Open PDF Tools
                  </button>
                )}
              </div>

              {guestError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
                >
                  {guestError}
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#64748B] dark:text-slate-400">
                <span>PDF, DOCX, TXT &amp; Images</span>
                <span aria-hidden="true">·</span>
                <span>Folders &amp; Favorites</span>
                <span aria-hidden="true">·</span>
                <span>Browser PDF Tools</span>
                <span aria-hidden="true">·</span>
                <span>AI Tools Coming Soon</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/hero_doxora_workspace_1795937778534.jpg"
                    alt="Minimalist architectural workspace desk with structured documents and cobalt glass accent"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover aspect-[16/9] lg:aspect-auto"
                  />
                ) : (
                  <div className="w-full h-full min-h-[320px] flex flex-col items-center justify-center p-8 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                    <FileText className="w-10 h-10 text-[#2563EB] mb-3" />
                    <p className="text-sm font-medium">DOXORA Document Workspace</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Asymmetric Bento Grid */}
        <section
          id="capabilities"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 border-t border-slate-200 dark:border-slate-800"
        >
          <div className="max-w-2xl mb-12 space-y-3">
            <p className="text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">Capabilities</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111827] dark:text-white text-balance">
              Every document operation in one integrated workspace.
            </h2>
            <p className="text-[#64748B] dark:text-slate-300 text-base leading-relaxed">
              Built for students, analysts, legal teams, and freelancers who need reliable answers,
              clean tables, and real PDF editing without switching across six separate tools.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Wide Marquee Feature Card */}
            <div className="md:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-center">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">
                    <span className="inline-flex items-center gap-2">
                      <FileSearch className="w-4 h-4" />
                      <span>01. Chat with Documents &amp; AI Summarise</span>
                    </span>
                    <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                      Coming Soon
                    </span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                    AI Q&amp;A and instant summaries
                  </h3>
                  <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                    Upcoming AI Assistant and Summarise tools will answer questions with page
                    citations and extract key dates, names, and action items.
                  </p>
                </div>
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 aspect-[4/3] bg-slate-50 dark:bg-slate-900">
                  {!featureImgFailed ? (
                    <img
                      src="/src/assets/images/feature_document_analysis_1795937778297.jpg"
                      alt="Structured business reports and analytical measurement tools"
                      referrerPolicy="no-referrer"
                      onError={() => setFeatureImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <FileCheck2 className="w-8 h-8 text-[#2563EB]" />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Smart Data Extractor */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">
                  <span className="inline-flex items-center gap-2">
                    <TableProperties className="w-4 h-4" />
                    <span>02. Smart Data Extractor</span>
                  </span>
                  <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                    Coming Soon
                  </span>
                </div>
                <h3 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                  Editable structured tables
                </h3>
                <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                  Pull invoice numbers, dates, line items, contacts, and totals into editable grids
                  ready for CSV or JSON export.
                </p>
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Phase 2 · Coming Soon
              </p>
            </div>

            {/* PDF Workspace */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">
                <Scissors className="w-4 h-4" />
                <span>03. PDF Merge, Split &amp; Compress</span>
              </div>
              <h3 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                Combine, split &amp; compress PDFs
              </h3>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                Merge multiple PDFs, split page ranges, and optimize or compress file sizes directly
                in your browser.
              </p>
            </div>

            {/* Document Comparison & Translation */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-3">
              <div className="flex items-center justify-between gap-2 text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">
                <span className="inline-flex items-center gap-2">
                  <FileDiff className="w-4 h-4" />
                  <span>04. Compare &amp; Translate</span>
                </span>
                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  Compare Beta · Translate Soon
                </span>
              </div>
              <h3 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                Line-by-line diffs &amp; bilingual output
              </h3>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                Spot additions and removals between two contract drafts, or translate documents into
                English, Hindi, Spanish, French, and more while keeping originals untouched.
              </p>
            </div>

            {/* Creator & Quiz Generator */}
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-3">
              <div className="flex items-center justify-between gap-2 text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">
                <span className="inline-flex items-center gap-2">
                  <GraduationCap className="w-4 h-4" />
                  <span>05. Creator &amp; Study Quizzes</span>
                </span>
                <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                  Coming Soon
                </span>
              </div>
              <h3 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                Draft reports, invoices &amp; MCQ packs
              </h3>
              <p className="text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                Generate editable proposals, letters, and invoices exported to DOCX, or turn lecture
                notes into interactive MCQs and revision guides.
              </p>
            </div>
          </div>
        </section>

        {/* Workflow + Adjacent Proof of Impact */}
        <section
          id="workflow"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 border-t border-slate-200 dark:border-slate-800"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-7 space-y-8">
              <div className="space-y-3">
                <p className="text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">Workflow</p>
                <h2 className="font-display text-3xl font-bold tracking-tight text-[#111827] dark:text-white">
                  Three steps from raw file to verified output
                </h2>
              </div>

              <div className="space-y-6">
                <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
                  <h3 className="font-display text-lg font-semibold text-[#111827] dark:text-white">
                    01. Upload &amp; validate your document
                  </h3>
                  <p className="mt-1.5 text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                    Upload PDF, DOCX, TXT, or image files up to your plan limit. File type and size
                    are checked automatically, and text is indexed per page into your private library.
                  </p>
                </div>

                <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
                  <h3 className="font-display text-lg font-semibold text-[#111827] dark:text-white">
                    02. Analyze, query, extract, or translate
                  </h3>
                  <p className="mt-1.5 text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                    Run grounded Q&amp;A, structured table extraction, multilingual translation, or
                    side-by-side comparison through authenticated server routes.
                  </p>
                </div>

                <div>
                  <h3 className="font-display text-lg font-semibold text-[#111827] dark:text-white">
                    03. Edit, organize, and export cleanly
                  </h3>
                  <p className="mt-1.5 text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                    Refine generated drafts or extracted tables inline, reorder or merge PDFs, star
                    favorites into folders, and export to DOCX, CSV, JSON, or PDF.
                  </p>
                </div>
              </div>
            </div>

            {/* Proof Card */}
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800">
                  {!avatarImgFailed ? (
                    <img
                      src="/src/assets/images/avatar_case_study_1795937780473.jpg"
                      alt="Claire Bennett, Legal Operations Director"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-sm font-semibold">
                      CB
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#111827] dark:text-white">
                    Claire Bennett
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Director of Legal Operations · Northbridge Advisory
                  </p>
                </div>
              </div>

              <blockquote className="text-sm sm:text-base text-[#111827] dark:text-slate-200 leading-relaxed">
                &ldquo;Before DOXORA, reviewing vendor MSAs and pulling renewal dates into spreadsheets
                took three separate tools. Now we extract contract dates, compare redlines, and split
                executed PDFs in one session—cutting review turnaround from 2 hours to 18 minutes.&rdquo;
              </blockquote>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-4">
                <div>
                  <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
                    18 min
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Average contract review cycle
                  </p>
                </div>
                <div>
                  <p className="font-mono text-2xl font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                    100%
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Page-cited assistant answers
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Reserved Public AdSense Placement (Non-intrusive, strictly on public pages) */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8">
          <aside
            aria-label="Sponsored placement"
            data-ad-slot="doxora-public-banner"
            className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-[#111827]/60 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#64748B] dark:text-slate-400"
          >
            <div>
              <span className="font-semibold text-[#111827] dark:text-slate-200">
                Public Ad Placement Slot
              </span>
              <span className="mx-2">·</span>
              <span>
                Reserved Google AdSense container for Free-tier public pages. Never shown inside
                document workflows.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/pricing')}
              className="text-[#2563EB] dark:text-[#60A5FA] font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View ad-free Plus &amp; Pro plans
            </button>
          </aside>
        </section>

        {/* Plans & Configurable Limits */}
        <section
          id="plans"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 border-t border-slate-200 dark:border-slate-800"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="space-y-2 max-w-2xl">
              <p className="text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">
                Plans &amp; Quotas · Coming Soon
              </p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-[#111827] dark:text-white">
                Structured plans preparing for launch
              </h2>
              <p className="text-sm text-[#64748B] dark:text-slate-300">
                Free Workspace is active today. Plus, Pro, and Business tiers are coming soon with
                expanded storage and monthly AI quotas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/pricing')}
              className="text-sm font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer"
            >
              Preview upcoming plans
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {Object.values(PLAN_CONFIGS).map((tier) => {
              const isFree = tier.id === 'free';
              return (
                <div
                  key={tier.id}
                  className={`rounded-2xl p-6 border flex flex-col justify-between gap-6 ${
                    isFree
                      ? 'bg-white dark:bg-[#111827] border-[#2563EB]'
                      : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                        {tier.name}
                      </h3>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                          isFree
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-100 text-[#64748B] dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {isFree ? 'Active' : 'Coming Soon'}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                      {tier.audience}
                    </p>
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1">
                      <p className="font-mono text-xl font-bold text-[#111827] dark:text-white tabular-nums">
                        {tier.storageLabel}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                        {tier.aiRequestsLimit.toLocaleString()} AI operations / month
                      </p>
                    </div>
                    <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      {tier.highlights.map((h) => (
                        <li key={h} className="leading-relaxed">
                          {h}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {isFree ? (
                    <button
                      type="button"
                      onClick={() => onNavigate(isSignedIn ? '/app' : '/signup')}
                      className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors cursor-pointer"
                    >
                      {isSignedIn ? 'Open Workspace' : 'Start Free Workspace'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate('/pricing')}
                      className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-[#64748B] dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Coming Soon
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* FAQ */}
        <section
          id="faq"
          className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16 border-t border-slate-200 dark:border-slate-800"
        >
          <div className="text-center mb-10 space-y-2">
            <p className="text-sm font-medium text-[#2563EB] dark:text-[#60A5FA]">FAQ</p>
            <h2 className="font-display text-3xl font-bold tracking-tight text-[#111827] dark:text-white">
              Common questions
            </h2>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full flex items-center justify-between gap-4 text-left py-2 cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[#111827] dark:text-white">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="pt-2 pb-1 text-sm text-[#64748B] dark:text-slate-300 leading-relaxed">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <DoxoraLogo size={24} />
              <span className="font-display font-bold text-[#111827] dark:text-white">
                DOXORA
              </span>
            </div>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Documents. Simplified. · Your documents, working smarter.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs text-[#64748B] dark:text-slate-400">
            <button
              type="button"
              onClick={() => onNavigate('/pricing')}
              className="hover:text-[#111827] dark:hover:text-white cursor-pointer"
            >
              Plans &amp; Quotas
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="hover:text-[#111827] dark:hover:text-white cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/signup')}
              className="hover:text-[#111827] dark:hover:text-white cursor-pointer"
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Owner-Scoped Rules</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Languages className="w-3.5 h-3.5" />
              <span>Global Languages</span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
