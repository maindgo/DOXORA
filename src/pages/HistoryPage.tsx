import React, { useMemo, useState } from 'react';
import { History, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { useAuth } from '../context/AuthContext';
import { formatAppError } from '../lib/appErrors';
import { formatTimestamp } from '../types/doxora';

export function HistoryPage() {
  const { activities, deleteActivityRecord, clearAllActivities } = useAuth();
  const [filterType, setFilterType] = useState('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filterType === 'all') return activities;
    return activities.filter((a) => a.actionType === filterType);
  }, [activities, filterType]);

  const handleClearAll = async () => {
    setClearing(true);
    setErrorMsg(null);
    try {
      await clearAllActivities();
      setConfirmClear(false);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Unable to clear activity history.'));
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    setErrorMsg(null);
    try {
      await deleteActivityRecord(id);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Unable to delete activity entry.'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[#111827] dark:text-white">
            Activity History
          </h1>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Chronological log of document uploads, AI operations, PDF edits, and exports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            aria-label="Filter activity type"
            className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]"
          >
            <option value="all">All Operations</option>
            <option value="upload">Uploads</option>
            <option value="assistant">Chat with Documents</option>
            <option value="analyze">AI Summarise</option>
            <option value="create">Document Creator</option>
            <option value="extract">Data Extractor</option>
            <option value="pdf_tool">PDF Tools</option>
            <option value="compare">Comparison</option>
            <option value="translate">Translation</option>
            <option value="quiz">Quiz Generator</option>
          </select>

          {activities.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Log</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {errorMsg}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
          <History className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-medium text-[#111827] dark:text-white">
            No activity recorded yet
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Operations you perform across your workspace appear here with timestamps.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.map((act) => (
            <div key={act.id} className="px-6 py-4 flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium text-[#111827] dark:text-white truncate">
                  {act.title}
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums truncate">
                  {act.actionType.replace('_', ' ')}
                  {act.documentName ? ` · ${act.documentName}` : ''}
                  {act.details ? ` · ${act.details}` : ''}
                  {' · '}
                  {formatTimestamp(act.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteEntry(act.id)}
                aria-label="Delete log entry"
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={confirmClear}
        title="Clear activity history?"
        description="This permanently deletes all activity log entries from your account. Your uploaded documents will not be affected."
        confirmLabel="Clear History"
        danger
        loading={clearing}
        onConfirm={handleClearAll}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
