import React, { useEffect, useState } from 'react';
import { Download, FileSearch, Save } from 'lucide-react';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { apiPostJson, getAuthHeaders, triggerBlobDownload } from '../lib/apiClient';
import { fetchUrlAsImagePayload, uploadDocumentFast } from '../lib/fastUpload';

interface AnalysisResult {
  shortSummary: string;
  detailedSummary: string;
  keyPoints: string[];
  importantDates: { date: string; context: string; reference: string }[];
  namesAndAmounts: { entity: string; amountOrRole: string; reference: string }[];
  actionItems: { task: string; owner: string; due: string }[];
  mainTopics: string[];
}

export function AnalyzerPage({
  initialDocId,
  onNavigate,
}: {
  initialDocId?: string;
  onNavigate: (path: string) => void;
}) {
  const {
    firebaseUser,
    isGuest,
    profile,
    documents,
    addDocumentRecord,
    logActivity,
    incrementAiUsage,
    saveDraftRecord,
  } = useAuth();
  const [selectedId, setSelectedId] = useState(initialDocId || documents[0]?.id || '');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialDocId) setSelectedId(initialDocId);
    else if (!selectedId && documents.length > 0) setSelectedId(documents[0].id);
  }, [initialDocId, documents, selectedId]);

  const selectedDoc = documents.find((d) => d.id === selectedId);

  const runAnalysisForDoc = async (docMeta: {
    id: string;
    name: string;
    extractedText: string;
    downloadUrl?: string;
    fileExt?: string;
  }) => {
    setLoading(true);
    setError(null);
    setSavedNotice(null);
    try {
      let imagePayload: { base64: string; mimeType: string } | null = null;
      if (!docMeta.extractedText?.trim() && docMeta.downloadUrl) {
        const headers = await getAuthHeaders().catch(() => undefined);
        imagePayload = await fetchUrlAsImagePayload(docMeta.downloadUrl, headers);
      }

      if (!docMeta.extractedText?.trim() && !imagePayload) {
        setError(
          'No readable text or image preview was found for this file. Re-upload the PDF, DOCX, TXT, or screenshot to summarise.',
        );
        return;
      }

      const data = await apiPostJson<AnalysisResult>('/api/ai/analyze', {
        documentName: docMeta.name,
        extractedText: docMeta.extractedText,
        imageBase64: imagePayload?.base64,
        imageMimeType: imagePayload?.mimeType,
      });
      setResult({
        shortSummary: data.shortSummary || '',
        detailedSummary: data.detailedSummary || '',
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
        importantDates: Array.isArray(data.importantDates) ? data.importantDates : [],
        namesAndAmounts: Array.isArray(data.namesAndAmounts) ? data.namesAndAmounts : [],
        actionItems: Array.isArray(data.actionItems) ? data.actionItems : [],
        mainTopics: Array.isArray(data.mainTopics) ? data.mainTopics : [],
      });
      void incrementAiUsage().catch(() => undefined);
      void logActivity('analyze', `Summarised ${docMeta.name}`, docMeta.id, docMeta.name).catch(
        () => undefined,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document summary failed.');
    } finally {
      setLoading(false);
    }
  };

  const runAnalysis = async () => {
    if (!selectedDoc) return;
    await runAnalysisForDoc(selectedDoc);
  };

  const handleDroppedFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setSavedNotice(null);
    setUploading(true);
    let analysisPromise: Promise<void> | null = null;
    try {
      const res = await uploadDocumentFast({
        file: files[0],
        firebaseUser,
        isGuest,
        profile,
        addDocumentRecord,
        logActivity,
        onExtracted: (rec) => {
          setSelectedId(rec.id);
          setUploading(false);
          analysisPromise = runAnalysisForDoc({
            id: rec.id,
            name: rec.name,
            extractedText: rec.extractedText,
            downloadUrl: rec.downloadUrl,
            fileExt: rec.fileExt,
          });
        },
      });
      setSelectedId(res.record.id);
      if (analysisPromise) {
        await analysisPromise;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const buildMarkdownReport = (): string => {
    if (!result || !selectedDoc) return '';
    return [
      `# AI Summary: ${selectedDoc.name}`,
      '',
      '## AI-Generated Interpretations',
      `### Short Summary\n${result.shortSummary}`,
      `### Detailed Summary\n${result.detailedSummary}`,
      `### Key Points\n${result.keyPoints.map((k) => `- ${k}`).join('\n')}`,
      `### Main Topics\n${result.mainTopics.join(', ')}`,
      '',
      '## Directly Extracted Information',
      `### Important Dates\n${result.importantDates.map((d) => `- ${d.date}: ${d.context} (${d.reference})`).join('\n') || '- None found'}`,
      `### Names & Amounts\n${result.namesAndAmounts.map((n) => `- ${n.entity}: ${n.amountOrRole} (${n.reference})`).join('\n') || '- None found'}`,
      `### Action Items\n${result.actionItems.map((a) => `- ${a.task} (Owner: ${a.owner}, Due: ${a.due})`).join('\n') || '- None found'}`,
    ].join('\n\n');
  };

  const saveReport = async () => {
    if (!selectedDoc || !result) return;
    await saveDraftRecord({
      kind: 'analysis',
      title: `Summary: ${selectedDoc.name}`.slice(0, 200),
      category: 'AI Summarise',
      sourceDocumentId: selectedDoc.id,
      content: buildMarkdownReport().slice(0, 380000),
    });
    setSavedNotice('Summary report saved to Favorites & Folders.');
  };

  if (documents.length === 0) {
    return (
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleDroppedFiles(e.dataTransfer.files);
        }}
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4"
      >
        <FileSearch className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
            Upload a document to summarise instantly
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Drop a PDF, DOCX, TXT, or image here or click below to upload and summarise in seconds.
          </p>
        </div>
        {error && (
          <div className="max-w-md mx-auto rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <QuickUploadButton
            label="Upload & AI Summarise"
            uploadingLabel="Uploading..."
            disabled={loading || uploading}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer"
            onError={(msg) => setError(msg)}
            onExtracted={(docId, meta) => {
              setSelectedId(docId);
              void runAnalysisForDoc({
                id: docId,
                name: meta.name,
                extractedText: meta.extractedText,
                downloadUrl: meta.downloadUrl,
                fileExt: meta.fileExt,
              });
            }}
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
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void handleDroppedFiles(e.dataTransfer.files);
        }}
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
      >
        <div className="flex-1 space-y-1.5">
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
            Select or Upload Document to Summarise
          </label>
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.pageCount} pages)
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <QuickUploadButton
            label="Upload New"
            uploadingLabel="Uploading..."
            disabled={loading || uploading}
            onError={(msg) => setError(msg)}
            onExtracted={(docId, meta) => {
              setSelectedId(docId);
              void runAnalysisForDoc({
                id: docId,
                name: meta.name,
                extractedText: meta.extractedText,
                downloadUrl: meta.downloadUrl,
                fileExt: meta.fileExt,
              });
            }}
          />
          <button
            type="button"
            disabled={loading || uploading || !selectedDoc}
            onClick={runAnalysis}
            className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {uploading ? 'Uploading...' : loading ? 'Summarising...' : 'AI Summarise'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {savedNotice}
        </div>
      )}

      {result && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={saveReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Report</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerBlobDownload(
                  new Blob([buildMarkdownReport()], { type: 'text/markdown;charset=utf-8' }),
                  `${selectedDoc?.name || 'analysis'}_report.md`,
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Markdown</span>
            </button>
          </div>

          {/* Section 1: AI-Generated Interpretations */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <p className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                AI-Generated Interpretations
              </p>
              <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                Summaries, Key Points &amp; Topics
              </h2>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                Short Summary
              </h3>
              <p className="text-sm text-[#111827] dark:text-slate-200 leading-relaxed">
                {result.shortSummary}
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                Detailed Summary
              </h3>
              <p className="text-sm text-[#111827] dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                {result.detailedSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                  Key Points
                </h3>
                <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#111827] dark:text-slate-200">
                  {result.keyPoints.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                  Main Topics
                </h3>
                <p className="text-sm text-[#111827] dark:text-slate-200">
                  {result.mainTopics.join(' · ')}
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Directly Extracted Information */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Directly Extracted Information
              </p>
              <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                Dates, Entities, Amounts &amp; Action Items
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400 mb-2">
                  Important Dates
                </h3>
                {result.importantDates.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No explicit dates found.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                    {result.importantDates.map((item, i) => (
                      <div key={i} className="p-3 text-xs space-y-0.5">
                        <p className="font-mono font-semibold text-[#111827] dark:text-white">
                          {item.date}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300">{item.context}</p>
                        {item.reference && (
                          <p className="text-[11px] text-[#64748B]">{item.reference}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400 mb-2">
                  Names &amp; Amounts
                </h3>
                {result.namesAndAmounts.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No named entities or amounts found.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                    {result.namesAndAmounts.map((item, i) => (
                      <div key={i} className="p-3 text-xs flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-[#111827] dark:text-white">
                            {item.entity}
                          </p>
                          <p className="text-[11px] text-[#64748B]">{item.reference}</p>
                        </div>
                        <span className="font-mono font-medium text-[#2563EB] dark:text-[#60A5FA] tabular-nums text-right">
                          {item.amountOrRole}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[#64748B] dark:text-slate-400 mb-2">
                Action Items
              </h3>
              {result.actionItems.length === 0 ? (
                <p className="text-xs text-[#64748B]">No action items detected.</p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-900/60 text-[#64748B]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Action Item</th>
                        <th className="py-2.5 px-4 font-medium">Owner</th>
                        <th className="py-2.5 px-4 font-medium">Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {result.actionItems.map((a, i) => (
                        <tr key={i}>
                          <td className="py-2.5 px-4 text-[#111827] dark:text-white">{a.task}</td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                            {a.owner || '—'}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                            {a.due || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
