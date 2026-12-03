import type { DocumentRecord, InvoiceRecord, TransactionRecord } from '../types/doxora';

export interface DuplicateCheckInput {
  docHash: string;
  transactionId: string;
  invoiceNumber: string;
  transactionDate: string;
  totalAmount: number;
  vendorOrCustomerName: string;
  excludeDocumentId?: string;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  matchType: 'doc_hash' | 'transaction_id' | 'invoice_number' | 'date_amount_party' | 'none';
  matchedDocId?: string;
  matchedTransactionId?: string;
  reason: string;
}

function normToken(val: string): string {
  return (val || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normName(val: string): string {
  return (val || '')
    .toLowerCase()
    .replace(/\b(pvt|ltd|private|limited|llp|inc|corp|co)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function detectDuplicates(
  input: DuplicateCheckInput,
  existingDocs: DocumentRecord[],
  existingTransactions: TransactionRecord[],
  existingInvoices: InvoiceRecord[],
): DuplicateCheckResult {
  const activeDocs = existingDocs.filter(
    (d) =>
      d.id !== input.excludeDocumentId &&
      d.processingStatus !== 'failed' &&
      d.processingStatus !== 'duplicate',
  );
  const activeTx = existingTransactions.filter(
    (t) =>
      t.documentId !== input.excludeDocumentId &&
      t.verificationStatus !== 'rejected' &&
      t.verificationStatus !== 'duplicate',
  );
  const activeInvs = existingInvoices.filter(
    (inv) =>
      inv.documentId !== input.excludeDocumentId &&
      inv.verificationStatus !== 'rejected' &&
      inv.verificationStatus !== 'duplicate',
  );

  // 1. Exact File Content Hash Match
  if (input.docHash) {
    const hashDoc = activeDocs.find((d) => d.docHash && d.docHash === input.docHash);
    if (hashDoc) {
      return {
        isDuplicate: true,
        matchType: 'doc_hash',
        matchedDocId: hashDoc.id,
        matchedTransactionId: hashDoc.linkedTransactionId,
        reason: `Identical file already uploaded as "${hashDoc.name}".`,
      };
    }
    const hashTx = activeTx.find((t) => t.docHash && t.docHash === input.docHash);
    if (hashTx) {
      return {
        isDuplicate: true,
        matchType: 'doc_hash',
        matchedDocId: hashTx.documentId,
        matchedTransactionId: hashTx.id,
        reason: `Identical file hash already recorded under transaction "${hashTx.documentName}".`,
      };
    }
  }

  // 2. Transaction ID / UTR Match
  const txnNorm = normToken(input.transactionId);
  if (txnNorm.length >= 4) {
    const matchedTx = activeTx.find((t) => normToken(t.transactionId) === txnNorm);
    if (matchedTx) {
      return {
        isDuplicate: true,
        matchType: 'transaction_id',
        matchedDocId: matchedTx.documentId,
        matchedTransactionId: matchedTx.id,
        reason: `Transaction ID / Reference "${input.transactionId}" already exists (${matchedTx.documentName}).`,
      };
    }
  }

  // 3. Invoice Number Match (same invoice number + party or same amount)
  const invNorm = normToken(input.invoiceNumber);
  const partyNorm = normName(input.vendorOrCustomerName);
  if (invNorm.length >= 2) {
    const matchedInv = activeInvs.find((inv) => {
      if (normToken(inv.invoiceNumber) !== invNorm) return false;
      const existingParty = normName(inv.partyName);
      if (partyNorm && existingParty) {
        return existingParty.includes(partyNorm) || partyNorm.includes(existingParty);
      }
      return Math.abs(inv.totalAmount - input.totalAmount) <= 1;
    });
    if (matchedInv) {
      return {
        isDuplicate: true,
        matchType: 'invoice_number',
        matchedDocId: matchedInv.documentId,
        matchedTransactionId: matchedInv.transactionRecordId,
        reason: `Invoice #${input.invoiceNumber} for ${matchedInv.partyName || 'this party'} was already recorded.`,
      };
    }
    const matchedTxInv = activeTx.find((t) => {
      if (normToken(t.invoiceNumber) !== invNorm) return false;
      const existingParty = normName(t.vendorName || t.customerName || t.receiverName || t.senderName);
      if (partyNorm && existingParty) {
        return existingParty.includes(partyNorm) || partyNorm.includes(existingParty);
      }
      return Math.abs(t.totalAmount - input.totalAmount) <= 1;
    });
    if (matchedTxInv) {
      return {
        isDuplicate: true,
        matchType: 'invoice_number',
        matchedDocId: matchedTxInv.documentId,
        matchedTransactionId: matchedTxInv.id,
        reason: `Invoice #${input.invoiceNumber} already exists in transactions.`,
      };
    }
  }

  // 4. Composite Date + Amount + Vendor/Customer Match
  if (input.transactionDate && input.totalAmount > 0 && partyNorm.length >= 2) {
    const matchedFuzzy = activeTx.find((t) => {
      if (t.transactionDate !== input.transactionDate) return false;
      if (Math.abs(t.totalAmount - input.totalAmount) > 0.01) return false;
      const existingParty = normName(
        t.vendorName || t.customerName || t.receiverName || t.senderName,
      );
      return (
        existingParty.length >= 2 &&
        (existingParty === partyNorm ||
          existingParty.includes(partyNorm) ||
          partyNorm.includes(existingParty))
      );
    });
    if (matchedFuzzy) {
      return {
        isDuplicate: true,
        matchType: 'date_amount_party',
        matchedDocId: matchedFuzzy.documentId,
        matchedTransactionId: matchedFuzzy.id,
        reason: `Possible duplicate: ${input.transactionDate} · ${input.totalAmount.toFixed(2)} for "${matchedFuzzy.vendorName || matchedFuzzy.customerName}" is already recorded.`,
      };
    }
  }

  return {
    isDuplicate: false,
    matchType: 'none',
    reason: '',
  };
}
