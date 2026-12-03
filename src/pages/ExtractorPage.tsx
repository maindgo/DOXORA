import React, { useEffect, useState } from 'react';
import { Download, Plus, Save, TableProperties, Trash2 } from 'lucide-react';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { apiPostJson, exportRowsToCsv, triggerBlobDownload } from '../lib/apiClient';

interface EntityRow {
  type: string;
  name: string;
  value: string;
  reference: string;
}

interface FinancialFieldRow {
  field: string;
  value: string;
}

interface LineItemRow {
  item: string;
  quantity: string;
  unitPrice: string;
  total: string;
}

export function ExtractorPage({
  initialDocId,
  onNavigate,
}: {
  initialDocId?: string;
  onNavigate: (path: string) => void;
}) {
  const { documents, logActivity, incrementAiUsage, saveDraftRecord } = useAuth();
  const [selectedId, setSelectedId] = useState(initialDocId || documents[0]?.id || '');
  const [customFields, setCustomFields] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [entities, setEntities] = useState<EntityRow[]>([]);
  const [financialFields, setFinancialFields] = useState<FinancialFieldRow[]>([]);
  const [lineItems, setLineItems] = useState<LineItemRow[]>([]);
  const [headings, setHeadings] = useState<string[]>([]);
  const [hasResult, setHasResult] = useState(false);

  useEffect(() => {
    if (initialDocId) setSelectedId(initialDocId);
    else if (!selectedId && documents.length > 0) setSelectedId(documents[0].id);
  }, [initialDocId, documents, selectedId]);

  const selectedDoc = documents.find((d) => d.id === selectedId);

  const runExtraction = async () => {
    if (!selectedDoc) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const data = await apiPostJson<{
        entities: EntityRow[];
        financialFields: FinancialFieldRow[];
        lineItems: LineItemRow[];
        headings: string[];
      }>('/api/ai/extract', {
        documentName: selectedDoc.name,
        extractedText: selectedDoc.extractedText,
        customFields: customFields.trim(),
      });
      setEntities(Array.isArray(data.entities) ? data.entities : []);
      setFinancialFields(Array.isArray(data.financialFields) ? data.financialFields : []);
      setLineItems(Array.isArray(data.lineItems) ? data.lineItems : []);
      setHeadings(Array.isArray(data.headings) ? data.headings : []);
      setHasResult(true);
      void incrementAiUsage().catch(() => undefined);
      void logActivity(
        'extract',
        `Extracted structured data from ${selectedDoc.name}`,
        selectedDoc.id,
        selectedDoc.name,
      ).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Extraction failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveExtraction = async () => {
    if (!selectedDoc || !hasResult) return;
    const payload = JSON.stringify({ entities, financialFields, lineItems, headings }, null, 2);
    await saveDraftRecord({
      kind: 'extraction',
      title: `Extracted Data: ${selectedDoc.name}`.slice(0, 200),
      category: 'Smart Data Extractor',
      sourceDocumentId: selectedDoc.id,
      content: payload.slice(0, 380000),
    });
    setNotice('Extracted tables saved to Favorites & Folders.');
  };

  const handleExportCsv = () => {
    const rows: string[][] = [];
    entities.forEach((e) => rows.push(['Entity', e.type, e.name, e.value, e.reference]));
    financialFields.forEach((f) => rows.push(['Financial Field', 'Metadata', f.field, f.value, '']));
    lineItems.forEach((l) =>
      rows.push(['Line Item', l.item, `Qty: ${l.quantity}`, `Unit: ${l.unitPrice}`, `Total: ${l.total}`]),
    );
    exportRowsToCsv(
      ['Section', 'Category / Item', 'Field / Name', 'Value', 'Notes / Total'],
      rows,
      `${(selectedDoc?.name || 'extracted').replace(/\.[^.]+$/, '')}_data.csv`,
    );
  };

  const handleExportJson = () => {
    const blob = new Blob(
      [JSON.stringify({ entities, financialFields, lineItems, headings }, null, 2)],
      { type: 'application/json' },
    );
    triggerBlobDownload(
      blob,
      `${(selectedDoc?.name || 'extracted').replace(/\.[^.]+$/, '')}_data.json`,
    );
  };

  if (documents.length === 0) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
        <TableProperties className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
        <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
          Upload a document to extract structured data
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
              Source Document
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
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
              Optional Custom Fields to Look For
            </label>
            <input
              type="text"
              value={customFields}
              onChange={(e) => setCustomFields(e.target.value)}
              placeholder="e.g. PO Number, Tax ID, Payment Terms"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={loading || !selectedDoc}
              onClick={runExtraction}
              className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Extracting Tables...' : 'Extract Structured Data'}
            </button>
            <QuickUploadButton
              label="Upload New"
              onError={(msg) => setError(msg)}
              onUploaded={(docId) => setSelectedId(docId)}
            />
          </div>

          {hasResult && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveExtraction}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                <span>Export JSON</span>
              </button>
            </div>
          )}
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

      {hasResult && (
        <div className="space-y-6">
          {/* Financial / Key Fields Table */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                Key Fields (Invoice Numbers, Dates, Totals)
              </h2>
              <button
                type="button"
                onClick={() => setFinancialFields((prev) => [...prev, { field: '', value: '' }])}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Row</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-[#64748B]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Field</th>
                    <th className="py-2.5 px-4 font-medium">Value (Editable)</th>
                    <th className="py-2.5 px-4 w-12"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {financialFields.map((row, idx) => (
                    <tr key={idx}>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.field}
                          onChange={(e) => {
                            const copy = [...financialFields];
                            copy[idx] = { ...copy[idx], field: e.target.value };
                            setFinancialFields(copy);
                          }}
                          className="w-full px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-[#2563EB] bg-transparent font-medium"
                        />
                      </td>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.value}
                          onChange={(e) => {
                            const copy = [...financialFields];
                            copy[idx] = { ...copy[idx], value: e.target.value };
                            setFinancialFields(copy);
                          }}
                          className="w-full px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-[#2563EB] bg-transparent font-mono tabular-nums"
                        />
                      </td>
                      <td className="p-2 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setFinancialFields((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove row"
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {financialFields.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-4 text-center text-[#64748B]">
                        No key fields extracted. Click &ldquo;Add Row&rdquo; to enter manually.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Line Items Table */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                Extracted Line Items &amp; Tables
              </h2>
              <button
                type="button"
                onClick={() =>
                  setLineItems((prev) => [
                    ...prev,
                    { item: '', quantity: '', unitPrice: '', total: '' },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Row</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-[#64748B]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Item / Description</th>
                    <th className="py-2.5 px-4 font-medium">Qty</th>
                    <th className="py-2.5 px-4 font-medium">Unit Price</th>
                    <th className="py-2.5 px-4 font-medium">Total</th>
                    <th className="py-2.5 px-4 w-12"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                  {lineItems.map((row, idx) => (
                    <tr key={idx}>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.item}
                          onChange={(e) => {
                            const copy = [...lineItems];
                            copy[idx] = { ...copy[idx], item: e.target.value };
                            setLineItems(copy);
                          }}
                          className="w-full px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent"
                        />
                      </td>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.quantity}
                          onChange={(e) => {
                            const copy = [...lineItems];
                            copy[idx] = { ...copy[idx], quantity: e.target.value };
                            setLineItems(copy);
                          }}
                          className="w-24 px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent font-mono"
                        />
                      </td>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.unitPrice}
                          onChange={(e) => {
                            const copy = [...lineItems];
                            copy[idx] = { ...copy[idx], unitPrice: e.target.value };
                            setLineItems(copy);
                          }}
                          className="w-28 px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent font-mono"
                        />
                      </td>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.total}
                          onChange={(e) => {
                            const copy = [...lineItems];
                            copy[idx] = { ...copy[idx], total: e.target.value };
                            setLineItems(copy);
                          }}
                          className="w-28 px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent font-mono"
                        />
                      </td>
                      <td className="p-2 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setLineItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove line item"
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {lineItems.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-4 text-center text-[#64748B]">
                        No tabular line items detected.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Entities & Addresses Table */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                Names, Organizations &amp; Addresses
              </h2>
              <button
                type="button"
                onClick={() =>
                  setEntities((prev) => [...prev, { type: '', name: '', value: '', reference: '' }])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Row</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/60 text-[#64748B]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Type</th>
                    <th className="py-2.5 px-4 font-medium">Name</th>
                    <th className="py-2.5 px-4 font-medium">Value / Address</th>
                    <th className="py-2.5 px-4 font-medium">Ref</th>
                    <th className="py-2.5 px-4 w-12"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {entities.map((row, idx) => (
                    <tr key={idx}>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.type}
                          onChange={(e) => {
                            const copy = [...entities];
                            copy[idx] = { ...copy[idx], type: e.target.value };
                            setEntities(copy);
                          }}
                          className="w-28 px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent"
                        />
                      </td>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) => {
                            const copy = [...entities];
                            copy[idx] = { ...copy[idx], name: e.target.value };
                            setEntities(copy);
                          }}
                          className="w-full px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent"
                        />
                      </td>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.value}
                          onChange={(e) => {
                            const copy = [...entities];
                            copy[idx] = { ...copy[idx], value: e.target.value };
                            setEntities(copy);
                          }}
                          className="w-full px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent"
                        />
                      </td>
                      <td className="p-2 px-4">
                        <input
                          type="text"
                          value={row.reference}
                          onChange={(e) => {
                            const copy = [...entities];
                            copy[idx] = { ...copy[idx], reference: e.target.value };
                            setEntities(copy);
                          }}
                          className="w-24 px-2 py-1 rounded border border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-transparent"
                        />
                      </td>
                      <td className="p-2 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setEntities((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove entity"
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Document Headings */}
          {headings.length > 0 && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-2">
              <h2 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                Extracted Section Headings
              </h2>
              <ul className="list-disc pl-5 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                {headings.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
