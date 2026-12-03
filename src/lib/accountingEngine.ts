import {
  createSafeId,
  type AccountType,
  type LedgerEntryRecord,
  type TransactionRecord,
} from '../types/doxora';

export interface BuiltLedgerDraft {
  id: string;
  ownerId: string;
  documentId: string;
  transactionRecordId: string;
  entryDate: string;
  ledgerType: LedgerEntryRecord['ledgerType'];
  debitAccount: string;
  debitAccountType: AccountType;
  creditAccount: string;
  creditAccountType: AccountType;
  amount: number;
  currency: string;
  narration: string;
  referenceNumber: string;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function buildDoubleEntryLinesForTransaction(
  tx: Pick<
    TransactionRecord,
    | 'id'
    | 'documentId'
    | 'documentName'
    | 'documentCategory'
    | 'transactionDate'
    | 'transactionId'
    | 'invoiceNumber'
    | 'vendorName'
    | 'customerName'
    | 'senderName'
    | 'receiverName'
    | 'totalAmount'
    | 'taxableAmount'
    | 'gstTotal'
    | 'cgstAmount'
    | 'sgstAmount'
    | 'igstAmount'
    | 'currency'
    | 'paymentMethod'
    | 'incomeOrExpense'
    | 'invoiceStatus'
    | 'category'
    | 'verificationStatus'
  >,
  ownerId: string,
): BuiltLedgerDraft[] {
  if (tx.verificationStatus !== 'verified') return [];
  const total = round2(tx.totalAmount);
  if (total <= 0 || !tx.transactionDate) return [];
  if (tx.incomeOrExpense === 'unknown') return [];

  const gst = round2(tx.gstTotal);
  const taxable =
    tx.taxableAmount > 0 && Math.abs(tx.taxableAmount + gst - total) <= 2
      ? round2(tx.taxableAmount)
      : round2(Math.max(0, total - gst));
  const party =
    tx.vendorName || tx.customerName || tx.receiverName || tx.senderName || tx.documentName;
  const ref = tx.invoiceNumber || tx.transactionId || tx.documentId;
  const currency = tx.currency || 'INR';

  const cashAccount = /cash/i.test(tx.paymentMethod) ? 'Cash on Hand' : 'Bank / UPI Account';
  const isPaid =
    tx.invoiceStatus === 'paid' ||
    tx.invoiceStatus === 'not_applicable' ||
    tx.documentCategory === 'upi_screenshot' ||
    tx.documentCategory === 'bank_statement' ||
    tx.documentCategory === 'bill_receipt' ||
    tx.documentCategory === 'salary_slip';

  const entries: BuiltLedgerDraft[] = [];

  if (tx.documentCategory === 'credit_note' || tx.invoiceStatus === 'credit_note') {
    if (tx.incomeOrExpense === 'income') {
      entries.push({
        id: createSafeId('led'),
        ownerId,
        documentId: tx.documentId,
        transactionRecordId: tx.id,
        entryDate: tx.transactionDate,
        ledgerType: 'sales',
        debitAccount: 'Sales Returns / Credit Notes',
        debitAccountType: 'income',
        creditAccount: 'Accounts Receivable',
        creditAccountType: 'asset',
        amount: taxable > 0 ? taxable : total,
        currency,
        narration: `Sales credit note issued to ${party}`,
        referenceNumber: ref,
      });
      if (gst > 0) {
        entries.push({
          id: createSafeId('led'),
          ownerId,
          documentId: tx.documentId,
          transactionRecordId: tx.id,
          entryDate: tx.transactionDate,
          ledgerType: 'gst',
          debitAccount: 'Output GST Payable',
          debitAccountType: 'liability',
          creditAccount: 'Accounts Receivable',
          creditAccountType: 'asset',
          amount: gst,
          currency,
          narration: `Output GST reversal on credit note ${ref}`,
          referenceNumber: ref,
        });
      }
    } else {
      entries.push({
        id: createSafeId('led'),
        ownerId,
        documentId: tx.documentId,
        transactionRecordId: tx.id,
        entryDate: tx.transactionDate,
        ledgerType: 'purchase',
        debitAccount: 'Accounts Payable',
        debitAccountType: 'liability',
        creditAccount: 'Purchase Returns / Credit Notes',
        creditAccountType: 'expense',
        amount: taxable > 0 ? taxable : total,
        currency,
        narration: `Purchase credit note received from ${party}`,
        referenceNumber: ref,
      });
      if (gst > 0) {
        entries.push({
          id: createSafeId('led'),
          ownerId,
          documentId: tx.documentId,
          transactionRecordId: tx.id,
          entryDate: tx.transactionDate,
          ledgerType: 'gst',
          debitAccount: 'Accounts Payable',
          debitAccountType: 'liability',
          creditAccount: 'Input GST Credit',
          creditAccountType: 'asset',
          amount: gst,
          currency,
          narration: `Input GST reversal on credit note ${ref}`,
          referenceNumber: ref,
        });
      }
    }
    return entries;
  }

  if (tx.incomeOrExpense === 'transfer') {
    entries.push({
      id: createSafeId('led'),
      ownerId,
      documentId: tx.documentId,
      transactionRecordId: tx.id,
      entryDate: tx.transactionDate,
      ledgerType: 'bank',
      debitAccount: cashAccount,
      debitAccountType: 'asset',
      creditAccount: 'Internal Clearing / Transfer',
      creditAccountType: 'asset',
      amount: total,
      currency,
      narration: `Transfer recorded (${party})`,
      referenceNumber: ref,
    });
    return entries;
  }

  if (tx.incomeOrExpense === 'income') {
    const debitAccount = isPaid ? cashAccount : 'Accounts Receivable';
    const ledgerType: LedgerEntryRecord['ledgerType'] =
      tx.documentCategory === 'sales_invoice' ? 'sales' : isPaid ? 'bank' : 'general';
    const creditRevenueAccount =
      tx.documentCategory === 'sales_invoice'
        ? 'Sales Revenue'
        : tx.documentCategory === 'salary_slip'
          ? 'Salary Income'
          : tx.category || 'Operating Income';

    if (taxable > 0) {
      entries.push({
        id: createSafeId('led'),
        ownerId,
        documentId: tx.documentId,
        transactionRecordId: tx.id,
        entryDate: tx.transactionDate,
        ledgerType,
        debitAccount,
        debitAccountType: 'asset',
        creditAccount: creditRevenueAccount,
        creditAccountType: 'income',
        amount: taxable,
        currency,
        narration: `${creditRevenueAccount} — ${party}`,
        referenceNumber: ref,
      });
    }

    if (gst > 0) {
      entries.push({
        id: createSafeId('led'),
        ownerId,
        documentId: tx.documentId,
        transactionRecordId: tx.id,
        entryDate: tx.transactionDate,
        ledgerType: 'gst',
        debitAccount,
        debitAccountType: 'asset',
        creditAccount: 'Output GST Payable',
        creditAccountType: 'liability',
        amount: gst,
        currency,
        narration: `Output GST collected from ${party}`,
        referenceNumber: ref,
      });
    }
    return entries;
  }

  // Expense or Purchase
  const creditAccount = isPaid ? cashAccount : 'Accounts Payable';
  const creditType: AccountType = isPaid ? 'asset' : 'liability';
  const isPurchase = tx.documentCategory === 'purchase_invoice';
  const debitExpAccount = isPurchase
    ? 'Purchases Account'
    : tx.category && tx.category !== 'Uncategorized'
      ? `Expense · ${tx.category}`
      : 'Operating Expenses';
  const ledgerType: LedgerEntryRecord['ledgerType'] = isPurchase ? 'purchase' : 'expense';

  if (taxable > 0) {
    entries.push({
      id: createSafeId('led'),
      ownerId,
      documentId: tx.documentId,
      transactionRecordId: tx.id,
      entryDate: tx.transactionDate,
      ledgerType,
      debitAccount: debitExpAccount,
      debitAccountType: 'expense',
      creditAccount,
      creditAccountType: creditType,
      amount: taxable,
      currency,
      narration: `${debitExpAccount} — ${party}`,
      referenceNumber: ref,
    });
  }

  if (gst > 0) {
    entries.push({
      id: createSafeId('led'),
      ownerId,
      documentId: tx.documentId,
      transactionRecordId: tx.id,
      entryDate: tx.transactionDate,
      ledgerType: 'gst',
      debitAccount: 'Input GST Credit',
      debitAccountType: 'asset',
      creditAccount,
      creditAccountType: creditType,
      amount: gst,
      currency,
      narration: `Input GST credit on bill from ${party}`,
      referenceNumber: ref,
    });
  }

  return entries;
}

export interface MonthlyBucket {
  month: string; // YYYY-MM
  income: number;
  expense: number;
  net: number;
}

export interface CategoryBucket {
  category: string;
  amount: number;
  count: number;
}

export interface TrialBalanceRow {
  account: string;
  accountType: AccountType;
  debitTotal: number;
  creditTotal: number;
  netBalance: number;
}

export interface ComputedAccountingMetrics {
  primaryCurrency: string;
  totalIncome: number;
  totalExpenses: number;
  netProfitLoss: number;
  availableBalance: number;
  receivablesTotal: number;
  payablesTotal: number;
  pendingCount: number;
  verifiedCount: number;
  monthlySeries: MonthlyBucket[];
  yearlyTotals: { year: string; income: number; expense: number; net: number }[];
  expenseCategories: CategoryBucket[];
  incomeCategories: CategoryBucket[];
  gstSummary: {
    outputCgst: number;
    outputSgst: number;
    outputIgst: number;
    outputTotal: number;
    inputCgst: number;
    inputSgst: number;
    inputIgst: number;
    inputTotal: number;
    netGstPayable: number;
  };
  trialBalance: TrialBalanceRow[];
  trialBalanceDebitSum: number;
  trialBalanceCreditSum: number;
  isTrialBalanced: boolean;
}

export function computeAccountingMetrics(
  transactions: TransactionRecord[],
  ledgerEntries: LedgerEntryRecord[],
): ComputedAccountingMetrics {
  const verified = transactions.filter((t) => t.verificationStatus === 'verified');
  const pendingCount = transactions.filter(
    (t) => t.verificationStatus === 'pending_verification',
  ).length;

  const currencyCounts = new Map<string, number>();
  for (const t of verified) {
    const c = (t.currency || 'INR').toUpperCase();
    currencyCounts.set(c, (currencyCounts.get(c) ?? 0) + 1);
  }
  let primaryCurrency = 'INR';
  let topCount = 0;
  for (const [c, cnt] of currencyCounts.entries()) {
    if (cnt > topCount) {
      topCount = cnt;
      primaryCurrency = c;
    }
  }

  let totalIncome = 0;
  let totalExpenses = 0;
  let availableBalance = 0;
  let receivablesTotal = 0;
  let payablesTotal = 0;

  let outputCgst = 0;
  let outputSgst = 0;
  let outputIgst = 0;
  let outputTotal = 0;
  let inputCgst = 0;
  let inputSgst = 0;
  let inputIgst = 0;
  let inputTotal = 0;

  const monthlyMap = new Map<string, MonthlyBucket>();
  const yearlyMap = new Map<string, { year: string; income: number; expense: number; net: number }>();
  const expCatMap = new Map<string, CategoryBucket>();
  const incCatMap = new Map<string, CategoryBucket>();

  for (const tx of verified) {
    const isCreditNote =
      tx.documentCategory === 'credit_note' || tx.invoiceStatus === 'credit_note';
    const amt = isCreditNote ? -tx.totalAmount : tx.totalAmount;
    const month = tx.transactionDate ? tx.transactionDate.slice(0, 7) : 'Unknown';
    const year = tx.transactionDate ? tx.transactionDate.slice(0, 4) : 'Unknown';

    const mBucket = monthlyMap.get(month) ?? { month, income: 0, expense: 0, net: 0 };
    const yBucket = yearlyMap.get(year) ?? { year, income: 0, expense: 0, net: 0 };

    const isPaid =
      tx.invoiceStatus === 'paid' ||
      tx.invoiceStatus === 'not_applicable' ||
      tx.documentCategory === 'upi_screenshot' ||
      tx.documentCategory === 'bank_statement' ||
      tx.documentCategory === 'bill_receipt' ||
      tx.documentCategory === 'salary_slip';

    if (tx.incomeOrExpense === 'income') {
      totalIncome += amt;
      mBucket.income += amt;
      yBucket.income += amt;
      if (isPaid) availableBalance += amt;
      else receivablesTotal += Math.max(0, amt);

      const cat = tx.category || 'Uncategorized';
      const existing = incCatMap.get(cat) ?? { category: cat, amount: 0, count: 0 };
      existing.amount += amt;
      existing.count += 1;
      incCatMap.set(cat, existing);

      const sign = isCreditNote ? -1 : 1;
      outputCgst += sign * (tx.cgstAmount || 0);
      outputSgst += sign * (tx.sgstAmount || 0);
      outputIgst += sign * (tx.igstAmount || 0);
      outputTotal += sign * (tx.gstTotal || 0);
    } else if (tx.incomeOrExpense === 'expense') {
      totalExpenses += amt;
      mBucket.expense += amt;
      yBucket.expense += amt;
      if (isPaid) availableBalance -= amt;
      else payablesTotal += Math.max(0, amt);

      const cat = tx.category || 'Uncategorized';
      const existing = expCatMap.get(cat) ?? { category: cat, amount: 0, count: 0 };
      existing.amount += amt;
      existing.count += 1;
      expCatMap.set(cat, existing);

      const sign = isCreditNote ? -1 : 1;
      inputCgst += sign * (tx.cgstAmount || 0);
      inputSgst += sign * (tx.sgstAmount || 0);
      inputIgst += sign * (tx.igstAmount || 0);
      inputTotal += sign * (tx.gstTotal || 0);
    }

    mBucket.net = mBucket.income - mBucket.expense;
    yBucket.net = yBucket.income - yBucket.expense;
    monthlyMap.set(month, mBucket);
    yearlyMap.set(year, yBucket);
  }

  // Trial Balance from actual saved Ledger Entries
  const tbMap = new Map<string, TrialBalanceRow>();
  let trialBalanceDebitSum = 0;
  let trialBalanceCreditSum = 0;

  for (const entry of ledgerEntries) {
    const amt = round2(entry.amount);
    if (amt <= 0) continue;
    trialBalanceDebitSum = round2(trialBalanceDebitSum + amt);
    trialBalanceCreditSum = round2(trialBalanceCreditSum + amt);

    const dRow = tbMap.get(entry.debitAccount) ?? {
      account: entry.debitAccount,
      accountType: entry.debitAccountType,
      debitTotal: 0,
      creditTotal: 0,
      netBalance: 0,
    };
    dRow.debitTotal = round2(dRow.debitTotal + amt);
    dRow.netBalance = round2(dRow.debitTotal - dRow.creditTotal);
    tbMap.set(entry.debitAccount, dRow);

    const cRow = tbMap.get(entry.creditAccount) ?? {
      account: entry.creditAccount,
      accountType: entry.creditAccountType,
      debitTotal: 0,
      creditTotal: 0,
      netBalance: 0,
    };
    cRow.creditTotal = round2(cRow.creditTotal + amt);
    cRow.netBalance = round2(cRow.debitTotal - cRow.creditTotal);
    tbMap.set(entry.creditAccount, cRow);
  }

  return {
    primaryCurrency,
    totalIncome: round2(totalIncome),
    totalExpenses: round2(totalExpenses),
    netProfitLoss: round2(totalIncome - totalExpenses),
    availableBalance: round2(availableBalance),
    receivablesTotal: round2(receivablesTotal),
    payablesTotal: round2(payablesTotal),
    pendingCount,
    verifiedCount: verified.length,
    monthlySeries: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    yearlyTotals: Array.from(yearlyMap.values()).sort((a, b) => b.year.localeCompare(a.year)),
    expenseCategories: Array.from(expCatMap.values()).sort((a, b) => b.amount - a.amount),
    incomeCategories: Array.from(incCatMap.values()).sort((a, b) => b.amount - a.amount),
    gstSummary: {
      outputCgst: round2(outputCgst),
      outputSgst: round2(outputSgst),
      outputIgst: round2(outputIgst),
      outputTotal: round2(outputTotal),
      inputCgst: round2(inputCgst),
      inputSgst: round2(inputSgst),
      inputIgst: round2(inputIgst),
      inputTotal: round2(inputTotal),
      netGstPayable: round2(outputTotal - inputTotal),
    },
    trialBalance: Array.from(tbMap.values()).sort((a, b) => a.account.localeCompare(b.account)),
    trialBalanceDebitSum,
    trialBalanceCreditSum,
    isTrialBalanced: Math.abs(trialBalanceDebitSum - trialBalanceCreditSum) < 0.01,
  };
}
