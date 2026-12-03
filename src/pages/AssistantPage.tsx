import React, { useEffect, useState } from 'react';
import { BookOpen, Send, ShieldCheck } from 'lucide-react';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { apiPostJson } from '../lib/apiClient';

interface Citation {
  documentName: string;
  location: string;
  quote: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  groundedOnly?: boolean;
}

const QUICK_PROMPTS = [
  'Summarize this document.',
  'Explain this in simple English.',
  'Find important dates and amounts.',
  'Identify key points.',
  'Compare the two selected documents.',
  'Find the main obligations or deadlines.',
];

export function AssistantPage({
  initialDocId,
  onNavigate,
}: {
  initialDocId?: string;
  onNavigate: (path: string) => void;
}) {
  const { documents, logActivity, incrementAiUsage } = useAuth();
  const [primaryDocId, setPrimaryDocId] = useState(initialDocId || documents[0]?.id || '');
  const [secondaryDocId, setSecondaryDocId] = useState('');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialDocId) {
      setPrimaryDocId(initialDocId);
    } else if (!primaryDocId && documents.length > 0) {
      setPrimaryDocId(documents[0].id);
    }
  }, [initialDocId, documents, primaryDocId]);

  const selectedDocs = [
    documents.find((d) => d.id === primaryDocId),
    documents.find((d) => d.id === secondaryDocId && d.id !== primaryDocId),
  ].filter((d): d is NonNullable<typeof d> => Boolean(d));

  const askQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed) return;
    if (selectedDocs.length === 0) {
      setError('Select at least one uploaded document first.');
      return;
    }
    setError(null);
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const result = await apiPostJson<{
        answer: string;
        citations: Citation[];
        groundedOnly: boolean;
      }>('/api/ai/assistant', {
        question: trimmed,
        documents: selectedDocs.map((d) => ({
          name: d.name,
          extractedText: d.extractedText,
        })),
        history: nextMessages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
      });

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: result.answer || 'No response returned.',
          citations: Array.isArray(result.citations) ? result.citations : [],
          groundedOnly: Boolean(result.groundedOnly),
        },
      ]);

      void incrementAiUsage().catch(() => undefined);
      void logActivity(
        'assistant',
        `Asked AI Assistant: ${trimmed.slice(0, 80)}`,
        selectedDocs[0].id,
        selectedDocs.map((d) => d.name).join(' & '),
      ).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setLoading(false);
    }
  };

  if (documents.length === 0) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
        <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
        <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
          Upload a document to start chatting
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400 max-w-md mx-auto">
          Chat with Documents answers strictly from your uploaded files with page and section
          citations.
        </p>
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
            onUploaded={(docId) => setPrimaryDocId(docId)}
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
    <div className="space-y-5">
      {/* Document Selectors */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-5">
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
            Primary Document
          </label>
          <select
            value={primaryDocId}
            onChange={(e) => setPrimaryDocId(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.pageCount} pages)
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-5">
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
            Optional Second Document (for cross-document questions)
          </label>
          <select
            value={secondaryDocId}
            onChange={(e) => setSecondaryDocId(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
          >
            <option value="">None</option>
            {documents
              .filter((d) => d.id !== primaryDocId)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
          </select>
        </div>

        <div className="md:col-span-2 flex justify-end">
          <QuickUploadButton
            label="Upload"
            uploadingLabel="Uploading..."
            onError={(msg) => setError(msg)}
            onUploaded={(docId) => setPrimaryDocId(docId)}
          />
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap items-center gap-2">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => askQuestion(q)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:border-[#2563EB] hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Conversation Area */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col min-h-[420px] max-h-[62vh]">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Answers grounded strictly in selected document text</span>
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="hover:text-[#111827] dark:hover:text-white cursor-pointer"
            >
              Clear chat
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-[#111827] dark:text-white">
                Chat with {selectedDocs.map((d) => d.name).join(' and ')}
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Select a quick prompt above or ask your own question below.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                } space-y-2`}
              >
                <div
                  className={`max-w-3xl rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[#111827] dark:text-slate-100'
                  }`}
                >
                  {msg.content}
                </div>

                {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                  <div className="max-w-3xl w-full space-y-1.5 pl-1">
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                      Source References
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {msg.citations.map((c, cIdx) => (
                        <div
                          key={cIdx}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-2.5 text-xs space-y-1"
                        >
                          <p className="font-medium text-[#2563EB] dark:text-[#60A5FA] truncate">
                            {c.documentName} · {c.location}
                          </p>
                          <p className="text-[#64748B] dark:text-slate-400 line-clamp-2">
                            &ldquo;{c.quote}&rdquo;
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
          {loading && (
            <div className="text-xs text-[#64748B] dark:text-slate-400">
              Analyzing document context...
            </div>
          )}
        </div>

        {error && (
          <div className="mx-5 mb-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion(input);
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question grounded in the selected file(s)..."
            className="flex-1 px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send question"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </form>
      </div>
    </div>
  );
}
