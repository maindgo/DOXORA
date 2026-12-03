import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { exportRowsToCsv } from '../lib/apiClient';
import { formatCurrency, formatTimestamp, type LedgerBookType } from '../types/doxora';

interface AccountingPageProps {
  onNavigate: (path: string, docId?: string) => void;
}

type AccountingTab =
  | 'general'
  | 'sales'
  | 'purchase'
  | 'expense'
  | 'bank'
  | 'gst'
  | 'trial_balance'
  | 'pnl'
  | 'audit';

export function AccountingPage({ onNavigate }: AccountingPageProps) {
  const { ledgerEntries, auditLogs, metrics } = useFinance();
  const [activeTab, setActiveTab] = useState<AccountingTab>('general');

  const filteredLedger = useMemo(() => {
    if (activeTab === 'general') return ledgerEntries;
    const bookMap: Partial<Record<AccountingTab, LedgerBookType>> = {
      sales: 'sales',
      purchase: 'purchase',
      expense: 'expense',
      bank: 'bank',
      gst: 'gst',
    };
    const book = bookMap[activeTab];
    return book ? ledgerEntries.filter((e) => e.ledgerType === book) : ledgerEntries;
  }, [activeTab, ledgerEntries]);

  const handleExportCurrent = () => {
    if (activeTab === 'trial_balance') {
      exportRowsToCsv(
        ['Account', 'Account Type', 'Debit Total', 'Credit Total', 'Net Balance'],
        metrics.trialBalance.map((r) => [
          r.account,
          r.accountType,
          String(r.debitTotal),
          String(r.creditTotal),
          String(r.netBalance),
        ]),
        'doxora_trial_balance',
      );
      return;
    }

    if (activeTab === 'pnl') {
      exportRowsToCsv(
        ['Month', 'Income', 'Expenses', 'Net Profit / Loss'],
        metrics.monthlySeries.map((m) => [
          m.month,
          String(m.income),
          String(m.expense),
          String(m.net),
        ]),
        'doxora_profit_and_loss',
      );
      return;
    }

    if (activeTab === 'audit') {
      exportRowsToCsv(
        ['Action', 'Document', 'Status', 'Summary'],
        auditLogs.map((a) => [a.action, a.documentName, a.status, a.summary]),
        'doxora_audit_logs',
      );
      return;
    }

    exportRowsToCsv(
      ['Date', 'Ledger', 'Debit Account', 'Credit Account', 'Amount', 'Currency', 'Reference', 'Narration'],
      filteredLedger.map((e) => [
        e.entryDate,
        e.ledgerType,
        e.debitAccount,
        e.creditAccount,
        String(e.amount),
        e.currency,
        e.referenceNumber,
        e.narration,
      ]),
      `doxora_${activeTab}_ledger`,
    );
  };

  const tabs: { id: AccountingTab; label: string }[] = [
    { id: 'general', label: `General Ledger (${ledgerEntries.length})` },
    { id: 'sales', label: 'Sales Ledger' },
    { id: 'purchase', label: 'Purchase Ledger' },
    { id: 'expense', label: 'Expense Ledger' },
    { id: 'bank', label: 'Bank Ledger' },
    { id: 'gst', label: 'GST Summary' },
    { id: 'trial_balance', label: 'Trial Balance' },
    { id: 'pnl', label: 'Profit & Loss Report' },
    { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
  ];

  const isLedgerView =
    activeTab === 'general' ||
    activeTab === 'sales' ||
    activeTab === 'purchase' ||
    activeTab === 'expense' ||
    activeTab === 'bank';

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-[#111827] dark:text-white">
            Automated Double-Entry Accounting &amp; Reports
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Double-entry debits and credits, GST input/output summaries, Trial Balance, and Profit &amp; Loss computed from verified records.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCurrent}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-[#111827] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/documents')}
            className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
          >
            Upload Financial Doc
          </button>
        </div>
      </div>

      {/* Accounting KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Net Profit / Loss</p>
          <p
            className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
              metrics.netProfitLoss >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatCurrency(metrics.netProfitLoss, metrics.primaryCurrency)}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Net GST Payable</p>
          <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-[#111827] dark:text-white tabular-nums">
            {formatCurrency(metrics.gstSummary.netGstPayable, metrics.primaryCurrency)}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Ledger Postings</p>
          <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-[#111827] dark:text-white tabular-nums">
            {ledgerEntries.length}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Trial Balance Check</p>
          <p className="mt-1 text-sm font-semibold flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
            <Scale className="w-4 h-4" />
            <span>{metrics.isTrialBalanced ? 'Balanced (Dr = Cr)' : 'Check Entries'}</span>
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#2563EB] text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Double-Entry Ledger Views */}
      {isLedgerView && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {filteredLedger.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-[#111827] dark:text-white">
                No ledger entries posted in this book yet
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Verified transactions with complete financial fields automatically generate double-entry debit &amp; credit entries.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Book</th>
                    <th className="py-3 px-4">Debit Account</th>
                    <th className="py-3 px-4">Credit Account</th>
                    <th className="py-3 px-4">Narration &amp; Ref</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        {entry.entryDate}
                      </td>
                      <td className="py-3 px-4 capitalize text-[#64748B] dark:text-slate-400">
                        {entry.ledgerType}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111827] dark:text-white">
                        {entry.debitAccount}
                      </td>
                      <td className="py-3 px-4 font-medium text-[#111827] dark:text-slate-200">
                        {entry.creditAccount}
                      </td>
                      <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">
                        <p className="truncate max-w-xs">{entry.narration}</p>
                        {entry.referenceNumber && (
                          <p className="font-mono text-[11px]">Ref: {entry.referenceNumber}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {formatCurrency(entry.amount, entry.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* GST Summary */}
      {activeTab === 'gst' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                Output GST (Collected on Sales)
              </p>
              <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
                {formatCurrency(metrics.gstSummary.outputTotal, metrics.primaryCurrency)}
              </p>
              <p className="text-xs font-mono text-[#64748B] dark:text-slate-400 tabular-nums">
                CGST {formatCurrency(metrics.gstSummary.outputCgst, metrics.primaryCurrency)} · SGST{' '}
                {formatCurrency(metrics.gstSummary.outputSgst, metrics.primaryCurrency)} · IGST{' '}
                {formatCurrency(metrics.gstSummary.outputIgst, metrics.primaryCurrency)}
              </p>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                Input GST Credit (Paid on Purchases)
              </p>
              <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatCurrency(metrics.gstSummary.inputTotal, metrics.primaryCurrency)}
              </p>
              <p className="text-xs font-mono text-[#64748B] dark:text-slate-400 tabular-nums">
                CGST {formatCurrency(metrics.gstSummary.inputCgst, metrics.primaryCurrency)} · SGST{' '}
                {formatCurrency(metrics.gstSummary.inputSgst, metrics.primaryCurrency)} · IGST{' '}
                {formatCurrency(metrics.gstSummary.inputIgst, metrics.primaryCurrency)}
              </p>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                Net GST Liability / (ITC Balance)
              </p>
              <p className="font-mono text-2xl font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                {formatCurrency(metrics.gstSummary.netGstPayable, metrics.primaryCurrency)}
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                {metrics.gstSummary.netGstPayable >= 0
                  ? 'Output GST exceeds Input Tax Credit'
                  : 'Net Input Tax Credit available'}
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white">
                GST Ledger Entries ({filteredLedger.length})
              </h2>
            </div>
            {filteredLedger.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
                No GST tax postings recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Debit</th>
                      <th className="py-3 px-4">Credit</th>
                      <th className="py-3 px-4">Narration</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredLedger.map((e) => (
                      <tr key={e.id}>
                        <td className="py-3 px-4 font-mono tabular-nums">{e.entryDate}</td>
                        <td className="py-3 px-4 font-medium">{e.debitAccount}</td>
                        <td className="py-3 px-4 font-medium">{e.creditAccount}</td>
                        <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">{e.narration}</td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                          {formatCurrency(e.amount, e.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Trial Balance */}
      {activeTab === 'trial_balance' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white">
              Trial Balance
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              {metrics.isTrialBalanced ? 'Balanced' : 'Unbalanced'}
            </span>
          </div>

          {metrics.trialBalance.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
              No double-entry postings available yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    <th className="py-3 px-4">Account Name</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Debit Total</th>
                    <th className="py-3 px-4 text-right">Credit Total</th>
                    <th className="py-3 px-4 text-right">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {metrics.trialBalance.map((row) => (
                    <tr key={row.account}>
                      <td className="py-3 px-4 font-semibold text-[#111827] dark:text-white">
                        {row.account}
                      </td>
                      <td className="py-3 px-4 capitalize text-[#64748B] dark:text-slate-400">
                        {row.accountType}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(row.debitTotal, metrics.primaryCurrency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(row.creditTotal, metrics.primaryCurrency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                        {formatCurrency(Math.abs(row.netBalance), metrics.primaryCurrency)}{' '}
                        {row.netBalance >= 0 ? 'Dr' : 'Cr'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 font-bold">
                    <td className="py-3 px-4" colSpan={2}>
                      Total
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(metrics.trialBalanceDebitSum, metrics.primaryCurrency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(metrics.trialBalanceCreditSum, metrics.primaryCurrency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {metrics.isTrialBalanced ? '0.00 Balanced' : 'Mismatch'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Profit & Loss Report */}
      {activeTab === 'pnl' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white">
                  Income by Category
                </h2>
                <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatCurrency(metrics.totalIncome, metrics.primaryCurrency)}
                </span>
              </div>
              {metrics.incomeCategories.length === 0 ? (
                <p className="p-6 text-xs text-[#64748B] dark:text-slate-400">
                  No verified income recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {metrics.incomeCategories.map((c) => (
                    <div
                      key={c.category}
                      className="px-6 py-3 flex items-center justify-between text-xs"
                    >
                      <span>
                        {c.category} <span className="text-[#64748B]">({c.count})</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(c.amount, metrics.primaryCurrency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white">
                  Expenses by Category
                </h2>
                <span className="font-mono text-xs font-bold text-[#111827] dark:text-white tabular-nums">
                  {formatCurrency(metrics.totalExpenses, metrics.primaryCurrency)}
                </span>
              </div>
              {metrics.expenseCategories.length === 0 ? (
                <p className="p-6 text-xs text-[#64748B] dark:text-slate-400">
                  No verified expenses recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {metrics.expenseCategories.map((c) => (
                    <div
                      key={c.category}
                      className="px-6 py-3 flex items-center justify-between text-xs"
                    >
                      <span>
                        {c.category} <span className="text-[#64748B]">({c.count})</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(c.amount, metrics.primaryCurrency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#2563EB]" />
                <span>Monthly &amp; Yearly Profit &amp; Loss</span>
              </h2>
            </div>
            {metrics.monthlySeries.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
                Monthly P&amp;L statements populate automatically as verified transactions are saved.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      <th className="py-3 px-4">Period (Month)</th>
                      <th className="py-3 px-4 text-right">Income</th>
                      <th className="py-3 px-4 text-right">Expenses</th>
                      <th className="py-3 px-4 text-right">Net Profit / Loss</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {metrics.monthlySeries.map((m) => (
                      <tr key={m.month}>
                        <td className="py-3 px-4 font-mono font-semibold">{m.month}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(m.income, metrics.primaryCurrency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(m.expense, metrics.primaryCurrency)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                            m.net >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {formatCurrency(m.net, metrics.primaryCurrency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Financial Audit Logs */}
      {activeTab === 'audit' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
            <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white">
              Immutable Processing &amp; Ledger Audit Trail
            </h2>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
              No financial audit events logged yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-[#111827] dark:text-white">
                      {log.action.replace(/_/g, ' ').toUpperCase()} ·{' '}
                      <span className="font-normal text-[#64748B] dark:text-slate-400">
                        {log.documentName || log.documentId}
                      </span>
                    </p>
                    <p className="text-[#64748B] dark:text-slate-300">{log.summary}</p>
                  </div>
                  <span className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 shrink-0 tabular-nums">
                    {formatTimestamp(log.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
