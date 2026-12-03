import type { ExtractedFinancialRecord } from '../types/doxora';

export interface FinancialValidationOutcome {
  isValidForAutoSave: boolean;
  issues: string[];
  warnings: string[];
  normalizedDate: string;
  normalizedDueDate: string;
  normalizedCurrency: string;
  sanitizedTotal: number;
  sanitizedTaxable: number;
  sanitizedGst: number;
  sanitizedCgst: number;
  sanitizedSgst: number;
  sanitizedIgst: number;
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (y < 1990 || y > new Date().getFullYear() + 2) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function roundMoney(n: number | null | undefined): number {
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export function validateFinancialExtraction(
  extracted: ExtractedFinancialRecord,
): FinancialValidationOutcome {
  const issues: string[] = [];
  const warnings: string[] = [...(extracted.aiWarnings || [])];

  if (!extracted.isFinancialDocument && extracted.documentType === 'general_document') {
    issues.push('Document does not appear to contain a clear financial transaction.');
  }

  const sanitizedTotal = roundMoney(extracted.totalAmount);
  const sanitizedCgst = roundMoney(extracted.cgstAmount);
  const sanitizedSgst = roundMoney(extracted.sgstAmount);
  const sanitizedIgst = roundMoney(extracted.igstAmount);
  const gstPartsSum = Math.round((sanitizedCgst + sanitizedSgst + sanitizedIgst) * 100) / 100;
  const sanitizedGst =
    roundMoney(extracted.gstTotal) > 0 ? roundMoney(extracted.gstTotal) : gstPartsSum;
  let sanitizedTaxable = roundMoney(extracted.taxableAmount);

  if (sanitizedTotal <= 0) {
    issues.push('Missing or non-positive total amount.');
  }

  if (sanitizedTaxable === 0 && sanitizedTotal > 0 && sanitizedGst > 0 && sanitizedTotal >= sanitizedGst) {
    sanitizedTaxable = Math.round((sanitizedTotal - sanitizedGst) * 100) / 100;
  } else if (sanitizedTaxable === 0 && sanitizedTotal > 0 && sanitizedGst === 0) {
    sanitizedTaxable = sanitizedTotal;
  }

  // Tax math consistency check
  if (sanitizedGst > 0 && gstPartsSum > 0 && Math.abs(sanitizedGst - gstPartsSum) > 1.5) {
    warnings.push(
      `GST components (${gstPartsSum.toFixed(2)}) differ from total GST (${sanitizedGst.toFixed(2)}).`,
    );
  }
  if (
    sanitizedTaxable > 0 &&
    sanitizedGst > 0 &&
    sanitizedTotal > 0 &&
    Math.abs(sanitizedTaxable + sanitizedGst - sanitizedTotal) > Math.max(2, sanitizedTotal * 0.015)
  ) {
    issues.push(
      `Taxable (${sanitizedTaxable.toFixed(2)}) + GST (${sanitizedGst.toFixed(2)}) does not reconcile with Total (${sanitizedTotal.toFixed(2)}).`,
    );
  }

  // Date validation
  const rawDate = (extracted.transactionDate || '').trim();
  const normalizedDate = isValidIsoDate(rawDate) ? rawDate : '';
  if (!normalizedDate) {
    issues.push(
      rawDate
        ? `Transaction date "${rawDate}" could not be validated cleanly.`
        : 'Missing transaction date.',
    );
  }

  const rawDue = (extracted.dueDate || '').trim();
  const normalizedDueDate = isValidIsoDate(rawDue) ? rawDue : '';
  if (rawDue && !normalizedDueDate) {
    warnings.push(`Due date "${rawDue}" needs review.`);
  }

  // Classification validation
  if (extracted.incomeOrExpense === 'unknown') {
    issues.push('Income vs. Expense classification is uncertain.');
  }

  const hasCounterparty = Boolean(
    extracted.vendorName?.trim() ||
      extracted.customerName?.trim() ||
      extracted.senderName?.trim() ||
      extracted.receiverName?.trim(),
  );
  if (!hasCounterparty) {
    issues.push('Vendor, customer, sender, or receiver name is missing.');
  }

  const normalizedCurrency = (extracted.currency || '').trim().toUpperCase();
  if (!normalizedCurrency) {
    warnings.push('Currency was not explicitly detected; please confirm before posting.');
  }

  if (extracted.confidenceScore < 75) {
    issues.push(`Low AI extraction confidence (${extracted.confidenceScore}%). Manual verification recommended.`);
  }

  if (
    (extracted.documentType === 'sales_invoice' || extracted.documentType === 'purchase_invoice') &&
    extracted.invoiceStatus === 'unknown'
  ) {
    warnings.push('Invoice payment status (Paid / Unpaid) is unclear — verify before marking as paid.');
  }

  // Multi-row documents (bank statement / spreadsheet) should be reviewed before committing batch
  if (Array.isArray(extracted.lineTransactions) && extracted.lineTransactions.length > 1) {
    warnings.push(
      `Detected ${extracted.lineTransactions.length} line transactions; please review before bulk posting.`,
    );
  }

  const isValidForAutoSave =
    issues.length === 0 &&
    warnings.length === 0 &&
    Boolean(normalizedCurrency) &&
    extracted.confidenceScore >= 78 &&
    !(
      (extracted.documentType === 'sales_invoice' ||
        extracted.documentType === 'purchase_invoice') &&
      extracted.invoiceStatus === 'unknown'
    );

  const safeIssues = issues
    .map((s) => s.trim().slice(0, 240))
    .filter(Boolean)
    .slice(0, 20);
  const safeWarnings = warnings
    .map((s) => s.trim().slice(0, 240))
    .filter(Boolean)
    .slice(0, 20);

  return {
    isValidForAutoSave,
    issues: safeIssues,
    warnings: safeWarnings,
    normalizedDate,
    normalizedDueDate,
    normalizedCurrency: normalizedCurrency || 'INR',
    sanitizedTotal,
    sanitizedTaxable,
    sanitizedGst,
    sanitizedCgst,
    sanitizedSgst,
    sanitizedIgst,
  };
}
