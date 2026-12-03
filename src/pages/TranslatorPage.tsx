import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Languages, Save } from 'lucide-react';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { apiPostJson, exportMarkdownToDocx, triggerBlobDownload } from '../lib/apiClient';

const LANGUAGES = [
  'English',
  'Hindi',
  'Spanish',
  'French',
  'German',
  'Arabic',
  'Japanese',
  'Portuguese',
  'Chinese (Simplified)',
];

export function TranslatorPage({
  initialDocId,
  onNavigate,
}: {
  initialDocId?: string;
  onNavigate: (path: string) => void;
}) {
  const { documents, logActivity, incrementAiUsage, saveDraftRecord } = useAuth();
  const [selectedId, setSelectedId] = useState(initialDocId || documents[0]?.id || '');
  const [targetLanguage, setTargetLanguage] = useState('Hindi');
  const [translatedText, setTranslatedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialDocId) setSelectedId(initialDocId);
    else if (!selectedId && documents.length > 0) setSelectedId(documents[0].id);
  }, [initialDocId, documents, selectedId]);

  const selectedDoc = documents.find((d) => d.id === selectedId);

  const handleTranslate = async () => {
    if (!selectedDoc) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiPostJson<{ targetLanguage: string; translatedText: string }>(
        '/api/ai/translate',
        {
          documentName: selectedDoc.name,
          targetLanguage,
          extractedText: selectedDoc.extractedText,
        },
      );
      setTranslatedText(res.translatedText);
      void incrementAiUsage().catch(() => undefined);
      void logActivity(
        'translate',
        `Translated ${selectedDoc.name} to ${targetLanguage}`,
        selectedDoc.id,
        selectedDoc.name,
      ).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!selectedDoc || !translatedText) return;
    await saveDraftRecord({
      kind: 'translation',
      title: `${selectedDoc.name} (${targetLanguage})`.slice(0, 200),
      category: targetLanguage,
      sourceDocumentId: selectedDoc.id,
      content: translatedText.slice(0, 380000),
    });
    setNotice('Translation saved separately while preserving your original file.');
  };

  if (documents.length === 0) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
        <Languages className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
        <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
          Upload a document to translate
        </h2>
        {error && (
          <div className="max-w-md mx-auto rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <QuickUploadButton
            label="Upload Document"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer"
            onError={(msg) => setError(msg)}
            onUploaded={(docId) => setSelectedId(docId)}
          />
          <button
            type="button"
            onClick={() => onNavigate('/app/documents')}
            className="px-4 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Go to My Documents
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="md:col-span-1">
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
              Source Document (Preserved Untouched)
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
              Target Language
            </label>
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <QuickUploadButton
              label="Upload New"
              onError={(msg) => setError(msg)}
              onUploaded={(docId) => setSelectedId(docId)}
            />
            <button
              type="button"
              disabled={loading || !selectedDoc}
              onClick={handleTranslate}
              className="flex-1 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading ? 'Translating...' : `Translate to ${targetLanguage}`}
            </button>
          </div>
        </div>

        <p className="text-xs text-[#64748B] dark:text-slate-400">
          Note: Your original document remains unchanged in your library. Because translation
          operates on extracted text, visual layout and page formatting in the translated output may
          differ from the original PDF or DOCX file.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-[#111827] dark:text-white truncate">
              Original Text · {selectedDoc?.name}
            </h2>
          </div>
          <pre className="p-5 text-xs sm:text-sm font-sans leading-relaxed whitespace-pre-wrap text-slate-700 dark:text-slate-300 max-h-[500px] overflow-y-auto">
            {selectedDoc?.extractedText || 'No readable text extracted.'}
          </pre>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#111827] dark:text-white">
              Translated Output ({targetLanguage})
            </h2>
            {translatedText && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(translatedText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <Save className="w-3 h-3" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportMarkdownToDocx(
                      `${selectedDoc?.name || 'Document'} (${targetLanguage})`,
                      translatedText,
                      `${(selectedDoc?.name || 'document').replace(/\.[^.]+$/, '')}_${targetLanguage}.docx`,
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#2563EB] text-white cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>DOCX</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerBlobDownload(
                      new Blob([translatedText], { type: 'text/plain;charset=utf-8' }),
                      `${(selectedDoc?.name || 'document').replace(/\.[^.]+$/, '')}_${targetLanguage}.txt`,
                    )
                  }
                  className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  TXT
                </button>
              </div>
            )}
          </div>
          <div className="p-5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap text-[#111827] dark:text-slate-100 max-h-[500px] overflow-y-auto">
            {translatedText || 'Run translation to view output here.'}
          </div>
        </div>
      </div>
    </div>
  );
}
