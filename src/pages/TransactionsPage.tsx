import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Receipt,
  Search,
  Users,
  XCircle,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { exportRowsToCsv } from '../lib/apiClient';
import { formatCurrency, type PartyRecord } from '../types/doxora';

interface TransactionsPageProps {
  onNavigate: (path: string, docId?: string) => void;
}

type TxSubTab = 'all' | 'income' | 'expenses' | 'invoices' | 'parties';

export function TransactionsPage({ onNavigate }: TransactionsPageProps) {
  const {
    transactions,
    invoices,
    expenses,
    income,
    vendors,
    customers,
    metrics,
    markInvoicePaid,
    approveTransaction,
    rejectTransaction,
  } = useFinance();

  const [activeTab, setActiveTab] = useState<TxSubTab>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'pending_verification' | 'rejected'>('all');
  const [flowFilter, setFlowFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [selectedParty, setSelectedParty] = useState<PartyRecord | null>(null);
  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const q = search.trim().toLowerCase();

  const filteredTx = useMemo(() => {
    return transactions.filter((tx) => {
      if (statusFilter !== 'all' && tx.verificationStatus !== statusFilter) return false;
      if (flowFilter !== 'all' && tx.incomeOrExpense !== flowFilter) return false;
      if (q) {
        const hay = [
          tx.documentName,
          tx.vendorName,
          tx.customerName,
          tx.senderName,
          tx.receiverName,
          tx.category,
          tx.description,
          tx.invoiceNumber,
          tx.transactionId,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [flowFilter, q, statusFilter, transactions]);

  const filteredIncome = useMemo(() => {
    return income.filter((inc) => {
      if (!q) return true;
      return `${inc.customerName} ${inc.category} ${inc.description}`
        .toLowerCase()
        .includes(q);
    });
  }, [income, q]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      if (!q) return true;
      return `${exp.vendorName} ${exp.category} ${exp.description}`
        .toLowerCase()
        .includes(q);
    });
  }, [expenses, q]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (!q) return true;
      return `${inv.invoiceNumber} ${inv.partyName} ${inv.invoiceKind} ${inv.status}`
        .toLowerCase()
        .includes(q);
    });
  }, [invoices, q]);

  const allParties = useMemo(() => {
    const merged = [...customers, ...vendors].sort((a, b) => b.totalAmount - a.totalAmount);
    if (!q) return merged;
    return merged.filter((p) => p.name.toLowerCase().includes(q));
  }, [customers, q, vendors]);

  const selectedPartyTransactions = useMemo(() => {
    if (!selectedParty) return [];
    return transactions.filter(
      (t) =>
        t.partyId === selectedParty.id ||
        t.vendorName.toLowerCase() === selectedParty.name.toLowerCase() ||
        t.customerName.toLowerCase() === selectedParty.name.toLowerCase(),
    );
  }, [selectedParty, transactions]);

  const handleExportCsv = () => {
    if (activeTab === 'invoices') {
      exportRowsToCsv(
        ['Invoice #', 'Kind', 'Party', 'Issue Date', 'Due Date', 'Taxable', 'GST', 'Total', 'Currency', 'Status'],
        filteredInvoices.map((inv) => [
          inv.invoiceNumber,
          inv.invoiceKind,
          inv.partyName,
          inv.issueDate,
          inv.dueDate,
          String(inv.taxableAmount),
          String(inv.gstTotal),
          String(inv.totalAmount),
          inv.currency,
          inv.status,
        ]),
        'doxora_invoices',
      );
      return;
    }

    exportRowsToCsv(
      [
        'Date',
        'Document',
        'Category',
        'Flow',
        'Debit/Credit',
        'Vendor/Customer',
        'Invoice #',
        'Transaction ID',
        'Payment Method',
        'Taxable',
        'GST',
        'Total',
        'Currency',
        'Status',
      ],
      filteredTx.map((t) => [
        t.transactionDate,
        t.documentName,
        t.category,
        t.incomeOrExpense,
        t.debitOrCredit,
        t.vendorName || t.customerName || t.receiverName || t.senderName,
        t.invoiceNumber,
        t.transactionId,
        t.paymentMethod,
        String(t.taxableAmount),
        String(t.gstTotal),
        String(t.totalAmount),
        t.currency,
        t.verificationStatus,
      ]),
      'doxora_transactions',
    );
  };

  const handleMarkPaid = async (invoiceId: string) => {
    setMarkingPaidId(invoiceId);
    try {
      await markInvoicePaid(invoiceId);
    } finally {
      setMarkingPaidId(null);
    }
  };

  const handlePendingDecision = async (txId: string, decision: 'approve' | 'reject') => {
    setActionError(null);
    setActionBusyId(txId);
    try {
      if (decision === 'approve') {
        await approveTransaction(txId);
      } else {
        await rejectTransaction(txId, 'Rejected during transaction review.');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update transaction status.');
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-[#111827] dark:text-white">
            Transactions, Invoices &amp; Counterparties
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Real-time financial records automatically created from your uploaded documents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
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
            Upload Document
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {actionError}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Total Income</p>
          <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatCurrency(metrics.totalIncome, metrics.primaryCurrency)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Total Expenses</p>
          <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-[#111827] dark:text-white tabular-nums">
            {formatCurrency(metrics.totalExpenses, metrics.primaryCurrency)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Available Balance</p>
          <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
            {formatCurrency(metrics.availableBalance, metrics.primaryCurrency)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Open Receivables / Payables</p>
          <p className="mt-1 font-mono text-xs sm:text-sm font-semibold text-[#111827] dark:text-white tabular-nums">
            AR: {formatCurrency(metrics.receivablesTotal, metrics.primaryCurrency)} · AP:{' '}
            {formatCurrency(metrics.payablesTotal, metrics.primaryCurrency)}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            { id: 'all', label: `All Transactions (${transactions.length})` },
            { id: 'income', label: `Income (${income.length})` },
            { id: 'expenses', label: `Expenses (${expenses.length})` },
            { id: 'invoices', label: `Invoices & Bills (${invoices.length})` },
            { id: 'parties', label: `Vendors & Customers (${customers.length + vendors.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#2563EB] text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by vendor, customer, invoice #, UTR/Ref, or category..."
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          />
        </div>

        {activeTab === 'all' && (
          <div className="flex items-center gap-2">
            <select
              value={flowFilter}
              onChange={(e) => setFlowFilter(e.target.value as typeof flowFilter)}
              aria-label="Filter by income or expense"
              className="px-3 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]"
            >
              <option value="all">All Flows</option>
              <option value="income">Income Only</option>
              <option value="expense">Expense Only</option>
              <option value="transfer">Transfers</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              aria-label="Filter by verification status"
              className="px-3 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]"
            >
              <option value="all">All Statuses</option>
              <option value="verified">Verified</option>
              <option value="pending_verification">Pending Review</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        )}
      </div>

      {/* All Transactions Table */}
      {activeTab === 'all' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {filteredTx.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Receipt className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-[#111827] dark:text-white">
                No transactions recorded yet
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Upload an invoice, bill, receipt, UPI screenshot, or bank statement in Document Library or on the Dashboard.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Counterparty &amp; Document</th>
                    <th className="py-3 px-4">Category &amp; Method</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4 text-right">Tax (GST)</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredTx.map((tx) => {
                    const party =
                      tx.vendorName || tx.customerName || tx.receiverName || tx.senderName || '—';
                    return (
                      <tr
                        key={tx.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-[#64748B] dark:text-slate-300">
                          {tx.transactionDate || 'Missing'}
                        </td>
                        <td className="py-3 px-4 min-w-[200px]">
                          <p className="font-semibold text-[#111827] dark:text-white truncate max-w-[240px]">
                            {party}
                          </p>
                          <button
                            type="button"
                            onClick={() => onNavigate('/app/documents', tx.documentId)}
                            className="text-[11px] text-[#2563EB] dark:text-[#60A5FA] hover:underline truncate max-w-[240px] block cursor-pointer"
                          >
                            {tx.documentName}
                          </button>
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center gap-1 font-medium text-[#111827] dark:text-slate-200">
                            {tx.incomeOrExpense === 'income' ? (
                              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5 text-slate-500" />
                            )}
                            <span>{tx.category}</span>
                          </span>
                          <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                            {tx.paymentMethod} · {tx.invoiceStatus.replace(/_/g, ' ')}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#64748B] dark:text-slate-400">
                          {tx.invoiceNumber || tx.transactionId || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#64748B] dark:text-slate-300 whitespace-nowrap">
                          {tx.gstTotal > 0 ? formatCurrency(tx.gstTotal, tx.currency) : '—'}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            tx.incomeOrExpense === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[#111827] dark:text-white'
                          }`}
                        >
                          {tx.incomeOrExpense === 'income' ? '+' : ''}
                          {formatCurrency(tx.totalAmount, tx.currency)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {tx.verificationStatus === 'verified' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                            </span>
                          ) : tx.verificationStatus === 'pending_verification' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={actionBusyId === tx.id}
                                onClick={() => void handlePendingDecision(tx.id, 'approve')}
                                className="px-2 py-1 text-[11px] font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={actionBusyId === tx.id}
                                onClick={() => void handlePendingDecision(tx.id, 'reject')}
                                className="px-2 py-1 text-[11px] font-semibold rounded-md border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                              <XCircle className="w-3.5 h-3.5" /> Rejected
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Income Tab */}
      {activeTab === 'income' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {filteredIncome.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
              No verified income records found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4 text-right">Taxable</th>
                    <th className="py-3 px-4 text-right">GST</th>
                    <th className="py-3 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredIncome.map((inc) => (
                    <tr key={inc.id}>
                      <td className="py-3 px-4 font-mono tabular-nums">{inc.incomeDate}</td>
                      <td className="py-3 px-4 font-semibold text-[#111827] dark:text-white">
                        {inc.customerName}
                      </td>
                      <td className="py-3 px-4">{inc.category}</td>
                      <td className="py-3 px-4 text-[#64748B] dark:text-slate-400 max-w-xs truncate">
                        {inc.description}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(inc.taxableAmount, inc.currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(inc.gstTotal, inc.currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(inc.totalAmount, inc.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Expenses Tab */}
      {activeTab === 'expenses' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {filteredExpenses.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
              No verified expense records found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Vendor</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4 text-right">Taxable</th>
                    <th className="py-3 px-4 text-right">GST</th>
                    <th className="py-3 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredExpenses.map((exp) => (
                    <tr key={exp.id}>
                      <td className="py-3 px-4 font-mono tabular-nums">{exp.expenseDate}</td>
                      <td className="py-3 px-4 font-semibold text-[#111827] dark:text-white">
                        {exp.vendorName}
                      </td>
                      <td className="py-3 px-4">{exp.category}</td>
                      <td className="py-3 px-4 text-[#64748B] dark:text-slate-400 max-w-xs truncate">
                        {exp.description}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(exp.taxableAmount, exp.currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(exp.gstTotal, exp.currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#111827] dark:text-white">
                        {formatCurrency(exp.totalAmount, exp.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Invoices & Bills Tab */}
      {activeTab === 'invoices' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {filteredInvoices.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                No sales invoices, purchase invoices, or credit notes saved yet.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Kind</th>
                    <th className="py-3 px-4">Counterparty</th>
                    <th className="py-3 px-4">Issue / Due</th>
                    <th className="py-3 px-4 text-right">GST</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4">Status &amp; Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filteredInvoices.map((inv) => {
                    const canMarkPaid =
                      inv.status === 'unpaid' ||
                      inv.status === 'partially_paid' ||
                      inv.status === 'overdue';
                    return (
                      <tr key={inv.id}>
                        <td className="py-3 px-4 font-mono font-semibold text-[#111827] dark:text-white">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-3 px-4 capitalize">{inv.invoiceKind.replace(/_/g, ' ')}</td>
                        <td className="py-3 px-4">{inv.partyName}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                          {inv.issueDate}
                          {inv.dueDate ? ` · Due ${inv.dueDate}` : ''}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(inv.gstTotal, inv.currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                          {formatCurrency(inv.totalAmount, inv.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-medium capitalize ${
                                inv.status === 'paid'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : inv.status === 'overdue'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {inv.status.replace(/_/g, ' ')}
                            </span>
                            {canMarkPaid && (
                              <button
                                type="button"
                                disabled={markingPaidId === inv.id}
                                onClick={() => void handleMarkPaid(inv.id)}
                                className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                              >
                                {markingPaidId === inv.id ? 'Settling...' : 'Mark Paid'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Vendors & Customers Tab */}
      {activeTab === 'parties' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-[#2563EB]" />
                <span>Counterparty Directory ({allParties.length})</span>
              </h2>
            </div>

            {allParties.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
                Vendors and customers appear automatically once transactions are verified.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {allParties.map((party) => {
                  const isSelected = selectedParty?.id === party.id;
                  return (
                    <button
                      key={party.id}
                      type="button"
                      onClick={() => setSelectedParty(party)}
                      className={`w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                          {party.name}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-slate-400 capitalize tabular-nums">
                          {party.partyType} · {party.transactionCount} txn
                          {party.transactionCount === 1 ? '' : 's'} · Last {party.lastTransactionDate || '—'}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#111827] dark:text-white tabular-nums shrink-0">
                        {formatCurrency(party.totalAmount, party.currency)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-white">
                {selectedParty
                  ? `${selectedParty.name} — Transaction History`
                  : 'Select a Vendor or Customer'}
              </h2>
            </div>
            {!selectedParty ? (
              <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
                Click any vendor or customer on the left to inspect all linked transactions and documents.
              </div>
            ) : selectedPartyTransactions.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
                No linked transactions found.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {selectedPartyTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#111827] dark:text-white truncate">
                        {tx.description || tx.documentName}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono tabular-nums">
                        {tx.transactionDate} · {tx.invoiceNumber || tx.transactionId || tx.paymentMethod}
                      </p>
                    </div>
                    <span className="font-mono font-semibold tabular-nums shrink-0">
                      {formatCurrency(tx.totalAmount, tx.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
