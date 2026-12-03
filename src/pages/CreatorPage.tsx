import React, { useState } from 'react';
import { Check, Copy, Download, FilePenLine, Save } from 'lucide-react';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { apiPostJson, exportMarkdownToDocx, triggerBlobDownload } from '../lib/apiClient';

const TEMPLATES = [
  'Business Report',
  'Professional Letter',
  'Project Proposal',
  'Meeting Summary',
  'Study Notes',
  'Invoice / Quotation',
];

const TONES = ['Professional', 'Executive', 'Concise', 'Academic', 'Friendly'];

export function CreatorPage() {
  const { documents, drafts, logActivity, incrementAiUsage, saveDraftRecord } = useAuth();
  const [templateType, setTemplateType] = useState(TEMPLATES[0]);
  const [tone, setTone] = useState(TONES[0]);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [sourceDocId, setSourceDocId] = useState('');

  const [generatedContent, setGeneratedContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const savedDrafts = drafts.filter((d) => d.kind === 'draft');

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      setError('Enter details or instructions for the document you want to generate.');
      return;
    }
    setLoading(true);
    setError(null);
    setStatus(null);
    const refDoc = documents.find((d) => d.id === sourceDocId);
    try {
      const res = await apiPostJson<{ title: string; content: string }>('/api/ai/create', {
        templateType,
        tone,
        title: title.trim() || `${templateType} Draft`,
        prompt: prompt.trim(),
        sourceText: refDoc?.extractedText || '',
      });
      setTitle(res.title);
      setGeneratedContent(res.content);
      void incrementAiUsage().catch(() => undefined);
      void logActivity(
        'create',
        `Generated ${templateType}: ${res.title}`,
        refDoc?.id || '',
        res.title,
      ).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedContent) return;
    await navigator.clipboard.writeText(generatedContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveDraft = async () => {
    if (!generatedContent.trim()) return;
    await saveDraftRecord({
      kind: 'draft',
      title: (title.trim() || `${templateType} Draft`).slice(0, 200),
      category: templateType.slice(0, 80),
      sourceDocumentId: sourceDocId,
      content: generatedContent.slice(0, 380000),
    });
    setStatus('Draft saved to your workspace.');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Configuration Form */}
      <form
        onSubmit={handleGenerate}
        className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 h-fit"
      >
        <div className="flex items-center gap-2">
          <FilePenLine className="w-5 h-5 text-[#2563EB]" />
          <h1 className="font-display text-lg font-bold text-[#111827] dark:text-white">
            AI Document Creator
          </h1>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
            Document Format
          </label>
          <div className="grid grid-cols-2 gap-2">
            {TEMPLATES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTemplateType(t)}
                className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                  templateType === t
                    ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
              Tone
            </label>
            <select
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
            >
              {TONES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
                Reference File (Optional)
              </label>
              <QuickUploadButton
                label="Upload"
                uploadingLabel="Uploading..."
                className="text-xs font-medium text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                onError={(msg) => setError(msg)}
                onUploaded={(docId) => setSourceDocId(docId)}
              />
            </div>
            <select
              value={sourceDocId}
              onChange={(e) => setSourceDocId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
            >
              <option value="">None</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
            Document Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`e.g. Q4 Client ${templateType}`}
            className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
            Key Details &amp; Instructions
          </label>
          <textarea
            rows={5}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe recipients, amounts, deliverables, dates, or topics to include..."
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
          />
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
        >
          {loading ? 'Generating Draft...' : 'Generate Document'}
        </button>

        {savedDrafts.length > 0 && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
              Load Saved Draft
            </p>
            <div className="space-y-1 max-h-36 overflow-y-auto">
              {savedDrafts.slice(0, 6).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setTitle(d.title);
                    setGeneratedContent(d.content);
                  }}
                  className="w-full text-left px-3 py-1.5 text-xs rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-200 truncate cursor-pointer"
                >
                  {d.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </form>

      {/* Live Editor & Exporter */}
      <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[#111827] dark:text-white">
            Editable Document Draft
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!generatedContent}
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              type="button"
              disabled={!generatedContent}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
            <button
              type="button"
              disabled={!generatedContent}
              onClick={() =>
                exportMarkdownToDocx(
                  title || templateType,
                  generatedContent,
                  `${(title || templateType).replace(/\s+/g, '_')}.docx`,
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export DOCX</span>
            </button>
            <button
              type="button"
              disabled={!generatedContent}
              onClick={() =>
                triggerBlobDownload(
                  new Blob([generatedContent], { type: 'text/markdown;charset=utf-8' }),
                  `${(title || templateType).replace(/\s+/g, '_')}.md`,
                )
              }
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Export MD
            </button>
          </div>
        </div>

        {status && (
          <div className="mx-5 mt-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {status}
          </div>
        )}

        <textarea
          value={generatedContent}
          onChange={(e) => setGeneratedContent(e.target.value)}
          placeholder="Your generated document will appear here. You can also write or edit text directly before copying or exporting to DOCX or Markdown."
          className="flex-1 min-h-[460px] p-6 text-sm leading-relaxed bg-transparent text-[#111827] dark:text-slate-100 focus:outline-none resize-none"
        />
      </div>
    </div>
  );
}
