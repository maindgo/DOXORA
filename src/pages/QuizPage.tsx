import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, GraduationCap, Save, XCircle } from 'lucide-react';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { apiPostJson, triggerBlobDownload } from '../lib/apiClient';

interface McqItem {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface ShortAnswerItem {
  question: string;
  modelAnswer: string;
}

interface RevisionSection {
  heading: string;
  bullets: string[];
}

interface QuizPayload {
  mcqs: McqItem[];
  shortAnswers: ShortAnswerItem[];
  revisionNotes: RevisionSection[];
}

export function QuizPage({
  initialDocId,
  onNavigate,
}: {
  initialDocId?: string;
  onNavigate: (path: string) => void;
}) {
  const { documents, logActivity, incrementAiUsage, saveDraftRecord } = useAuth();
  const [selectedId, setSelectedId] = useState(initialDocId || documents[0]?.id || '');
  const [mcqCount, setMcqCount] = useState(5);
  const [shortCount, setShortCount] = useState(3);
  const [difficulty, setDifficulty] = useState('Intermediate');

  const [quiz, setQuiz] = useState<QuizPayload | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [revealedShort, setRevealedShort] = useState<Record<number, boolean>>({});
  const [submitted, setSubmitted] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialDocId) setSelectedId(initialDocId);
    else if (!selectedId && documents.length > 0) setSelectedId(documents[0].id);
  }, [initialDocId, documents, selectedId]);

  const selectedDoc = documents.find((d) => d.id === selectedId);

  const generateQuiz = async () => {
    if (!selectedDoc) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    setAnswers({});
    setRevealedShort({});
    setSubmitted(false);
    try {
      const data = await apiPostJson<QuizPayload>('/api/ai/quiz', {
        documentName: selectedDoc.name,
        extractedText: selectedDoc.extractedText,
        mcqCount,
        shortCount,
        difficulty,
      });
      setQuiz(data);
      void incrementAiUsage().catch(() => undefined);
      void logActivity(
        'quiz',
        `Generated ${difficulty} quiz from ${selectedDoc.name}`,
        selectedDoc.id,
        selectedDoc.name,
      ).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const buildStudyGuideMarkdown = () => {
    if (!quiz || !selectedDoc) return '';
    return [
      `# Study Kit: ${selectedDoc.name} (${difficulty})`,
      '',
      '## Revision Notes',
      ...quiz.revisionNotes.map(
        (s) => `### ${s.heading}\n${s.bullets.map((b) => `- ${b}`).join('\n')}`,
      ),
      '',
      '## Multiple Choice Questions',
      ...quiz.mcqs.map(
        (m, i) =>
          `${i + 1}. ${m.question}\n${m.options.map((o, oi) => `   ${String.fromCharCode(65 + oi)}) ${o}`).join('\n')}\n   Answer: ${String.fromCharCode(65 + m.correctIndex)} — ${m.explanation}`,
      ),
      '',
      '## Short Answer Questions',
      ...quiz.shortAnswers.map(
        (sa, i) => `${i + 1}. ${sa.question}\n   Model Answer: ${sa.modelAnswer}`,
      ),
    ].join('\n\n');
  };

  const handleSaveQuiz = async () => {
    if (!selectedDoc || !quiz) return;
    await saveDraftRecord({
      kind: 'quiz',
      title: `Study Kit: ${selectedDoc.name}`.slice(0, 200),
      category: difficulty,
      sourceDocumentId: selectedDoc.id,
      content: buildStudyGuideMarkdown().slice(0, 380000),
    });
    setNotice('Quiz and revision notes saved to Favorites & Folders.');
  };

  const score = quiz
    ? quiz.mcqs.reduce((acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc), 0)
    : 0;

  if (documents.length === 0) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
        <GraduationCap className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
        <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
          Upload study material to generate a quiz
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
              Study Material
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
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
              Difficulty
            </label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="Foundational">Foundational</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Exam Level">Exam Level</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                MCQs
              </label>
              <input
                type="number"
                min={1}
                max={15}
                value={mcqCount}
                onChange={(e) => setMcqCount(Number(e.target.value) || 5)}
                className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Short Qs
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={shortCount}
                onChange={(e) => setShortCount(Number(e.target.value) || 3)}
                className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <QuickUploadButton
              label="Upload"
              onError={(msg) => setError(msg)}
              onUploaded={(docId) => setSelectedId(docId)}
            />
            <button
              type="button"
              disabled={loading || !selectedDoc}
              onClick={generateQuiz}
              className="flex-1 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading ? 'Generating Quiz...' : 'Generate Study Quiz'}
            </button>
          </div>
        </div>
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

      {quiz && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold text-[#111827] dark:text-white">
              {submitted && (
                <span className="font-mono tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
                  Score: {score} / {quiz.mcqs.length} MCQs correct
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveQuiz}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Study Kit</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    new Blob([buildStudyGuideMarkdown()], { type: 'text/markdown;charset=utf-8' }),
                    `${(selectedDoc?.name || 'study').replace(/\.[^.]+$/, '')}_quiz.md`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export MD</span>
              </button>
            </div>
          </div>

          {/* MCQs */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                Multiple Choice Practice
              </h2>
              {!submitted && (
                <button
                  type="button"
                  onClick={() => setSubmitted(true)}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Check Answers
                </button>
              )}
            </div>

            <div className="space-y-6">
              {quiz.mcqs.map((q, qIdx) => {
                const chosen = answers[qIdx];
                return (
                  <div key={qIdx} className="space-y-2.5">
                    <p className="text-sm font-semibold text-[#111827] dark:text-white">
                      {qIdx + 1}. {q.question}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, oIdx) => {
                        const isSelected = chosen === oIdx;
                        const isCorrect = oIdx === q.correctIndex;
                        let style =
                          'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800';
                        if (submitted) {
                          if (isCorrect) {
                            style =
                              'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200';
                          } else if (isSelected && !isCorrect) {
                            style =
                              'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200';
                          }
                        } else if (isSelected) {
                          style =
                            'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]';
                        }

                        return (
                          <button
                            key={oIdx}
                            type="button"
                            disabled={submitted}
                            onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                            className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs text-left transition-colors cursor-pointer ${style}`}
                          >
                            <span>
                              <span className="font-mono font-semibold mr-2">
                                {String.fromCharCode(65 + oIdx)}.
                              </span>
                              {opt}
                            </span>
                            {submitted && isCorrect && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            )}
                            {submitted && isSelected && !isCorrect && (
                              <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {submitted && (
                      <p className="text-xs text-[#64748B] dark:text-slate-400 pt-1">
                        Explanation: {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Short Answers */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#111827] dark:text-white border-b border-slate-200 dark:border-slate-800 pb-3">
              Short-Answer Questions
            </h2>
            <div className="space-y-4">
              {quiz.shortAnswers.map((sa, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <p className="text-sm font-medium text-[#111827] dark:text-white">
                    {idx + 1}. {sa.question}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedShort((prev) => ({ ...prev, [idx]: !prev[idx] }))
                    }
                    className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                  >
                    {revealedShort[idx] ? 'Hide model answer' : 'Reveal model answer'}
                  </button>
                  {revealedShort[idx] && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
                      {sa.modelAnswer}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Revision Notes */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#111827] dark:text-white border-b border-slate-200 dark:border-slate-800 pb-3">
              Revision Notes
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {quiz.revisionNotes.map((sec, idx) => (
                <div key={idx} className="space-y-2">
                  <h3 className="text-sm font-semibold text-[#111827] dark:text-white">
                    {sec.heading}
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {sec.bullets.map((b, bi) => (
                      <li key={bi}>{b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
