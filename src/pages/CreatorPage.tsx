import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileArchive,
  FileCode2,
  FilePenLine,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  FolderPlus,
  Heading1,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Minus,
  Redo2,
  RefreshCw,
  Save,
  Sparkles,
  Table as TableIcon,
  Trash2,
  Undo2,
  Upload,
  Wand2,
} from 'lucide-react';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { apiPostJson, triggerBlobDownload } from '../lib/apiClient';
import {
  EXTRA_TEXT_INPUT_ACCEPT,
  extractAnyTextDocument,
  formatAppError,
} from '../lib/appErrors';
import {
  buildEditorDocumentHtml,
  buildEditorDocumentPlainText,
  buildEditorDocumentRtf,
  generateEditorAllFormatsZip,
  generateEditorDocxBlob,
  generateEditorDocumentPdfBytes,
  parseInlineMarkdownSegments,
  parseMarkdownBlocks,
  type EditorExportFormat,
} from '../lib/editorExport';
import { createSafeId, formatBytes, PLAN_CONFIGS } from '../types/doxora';

interface CreatorPageProps {
  initialDocId?: string;
  onNavigate?: (path: string, docId?: string) => void;
}

const TEMPLATES = [
  'Invoice',
  'Payment Receipt',
  'Quotation / Estimate',
  'Purchase Order',
  'Salary Slip',
  'Credit Note',
  'Business Letter',
  'Project Proposal',
  'Agreement / Contract',
  'Resume / CV',
  'Meeting Summary',
  'Study Notes',
];

const TONES = ['Professional', 'Executive', 'Concise', 'Formal Legal', 'Friendly'];

const SAMPLE_PROMPTS: Array<{
  label: string;
  templateType: string;
  title: string;
  prompt: string;
}> = [
  {
    label: 'GST Invoice',
    templateType: 'Invoice',
    title: 'Tax Invoice INV-2026-042',
    prompt:
      'Create a GST tax invoice from NovaTech Solutions Pvt Ltd (GSTIN: 27AABCN1234F1Z5, Mumbai) to Apex Retail Enterprises (GSTIN: 29AADCA9876K1Z2, Bengaluru) dated 04 Dec 2026, Due 18 Dec 2026. Line items: 1) Cloud Document Automation Setup (Qty 1, Rate INR 25,000), 2) Annual OCR & API Pack (Qty 2, Rate INR 7,500), 3) Priority Onboarding Support (Qty 1, Rate INR 5,000). Add 18% GST (CGST 9% + SGST 9%), Subtotal, Tax Total, Grand Total, and Bank / UPI payment instructions.',
  },
  {
    label: 'Payment Receipt',
    templateType: 'Payment Receipt',
    title: 'Payment Receipt RCP-2026-109',
    prompt:
      'Create an official payment receipt issued by BrightWave Consulting to Arjun Mehta for INR 42,500 paid via UPI / NEFT (Ref: UTR52091847102) on 04 Dec 2026 against Invoice INV-2026-038 for Brand Strategy & UI Retainer. Include Paid Status, Breakdown table, Balance Due INR 0.00, and Authorized Signatory block.',
  },
  {
    label: 'Quotation',
    templateType: 'Quotation / Estimate',
    title: 'Project Quotation QTN-2026-18',
    prompt:
      'Create a detailed software development quotation from PixelCraft Labs to Horizon Logistics valid for 30 days. Include itemized deliverables table (Discovery & UX Wireframes, Web Portal Build, QA & Deployment), milestone payment terms (40% advance, 40% beta, 20% launch), and acceptance signature block.',
  },
  {
    label: 'Salary Slip',
    templateType: 'Salary Slip',
    title: 'Payslip - November 2026',
    prompt:
      'Create a monthly salary slip for employee Priya Sharma (Emp ID: EMP-204, Senior Product Analyst, Department: Analytics) for November 2026 with Earnings table (Basic INR 55,000, HRA INR 22,000, Special Allowance INR 13,000) and Deductions table (PF INR 1,800, Professional Tax INR 200, TDS INR 4,500), plus Net Payable amount.',
  },
];

const AI_EDIT_PRESETS: Array<{ label: string; instruction: string }> = [
  {
    label: 'Fix Grammar & Polish',
    instruction:
      'Fix all spelling, grammar, and punctuation errors while keeping every number, date, and fact intact.',
  },
  {
    label: 'Format Invoice Table',
    instruction:
      'Organize all line items, quantities, rates, taxes, and totals into clean Markdown tables with aligned Subtotal, Tax, and Grand Total rows.',
  },
  {
    label: 'Make Formal',
    instruction:
      'Rewrite in crisp, executive business language suitable for official client or vendor sharing.',
  },
  {
    label: 'Shorten',
    instruction:
      'Make the document tighter and more concise without removing essential figures, dates, or legal terms.',
  },
  {
    label: 'Expand Details',
    instruction:
      'Expand with clear section headers, itemized terms, payment/notes block, and signature placeholder.',
  },
];

type ViewMode = 'edit' | 'split' | 'preview';

function buildExportFilename(title: string, templateType: string, ext: string): string {
  const base =
    (title || templateType || 'DOXORA_Document')
      .trim()
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 56) || 'DOXORA_Document';
  return `${base}.${ext}`;
}

function renderInlineMarkdownJsx(text: string): React.ReactNode {
  const segments = parseInlineMarkdownSegments(text);
  return segments.map((seg, idx) => {
    if (seg.bold) {
      return (
        <strong key={idx} className="font-semibold text-[#0F172A] dark:text-white">
          {seg.text}
        </strong>
      );
    }
    if (seg.italic) {
      return (
        <em key={idx} className="italic">
          {seg.text}
        </em>
      );
    }
    if (seg.code) {
      return (
        <code
          key={idx}
          className="font-mono text-[0.9em] px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[#111827] dark:text-slate-100"
        >
          {seg.text}
        </code>
      );
    }
    return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
  });
}

export function CreatorPage({ initialDocId, onNavigate }: CreatorPageProps) {
  const {
    profile,
    documents,
    drafts,
    addDocumentRecord,
    logActivity,
    incrementAiUsage,
    saveDraftRecord,
    updateDraftRecord,
    deleteDraftRecord,
  } = useAuth();

  const [leftTab, setLeftTab] = useState<'create' | 'load'>('create');
  const [templateType, setTemplateType] = useState(TEMPLATES[0]);
  const [tone, setTone] = useState(TONES[0]);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [sourceDocId, setSourceDocId] = useState('');
  const [activeDraftId, setActiveDraftId] = useState<string>('');

  const [documentContent, setDocumentContent] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024 ? 'edit' : 'split',
  );
  const [aiEditInstruction, setAiEditInstruction] = useState('');

  const [historyPast, setHistoryPast] = useState<string[]>([]);
  const [historyFuture, setHistoryFuture] = useState<string[]>([]);

  const [generating, setGenerating] = useState(false);
  const [aiEditing, setAiEditing] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [savingLibrary, setSavingLibrary] = useState(false);
  const [loadingUpload, setLoadingUpload] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<EditorExportFormat | null>(null);
  const [showAllFormatsMenu, setShowAllFormatsMenu] = useState(false);

  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const editorPanelRef = useRef<HTMLDivElement | null>(null);
  const selectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const directUploadRef = useRef<HTMLInputElement | null>(null);
  const formatMenuRef = useRef<HTMLDivElement | null>(null);
  const loadedInitialDocRef = useRef<string>('');

  const savedDrafts = useMemo(() => drafts.filter((d) => d.kind === 'draft'), [drafts]);
  const previewBlocks = useMemo(() => parseMarkdownBlocks(documentContent), [documentContent]);

  const wordCount = useMemo(() => {
    const trimmed = documentContent.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [documentContent]);

  const updateContentWithHistory = (nextText: string) => {
    if (nextText === documentContent) return;
    setHistoryPast((prev) => [...prev.slice(-29), documentContent]);
    setHistoryFuture([]);
    setDocumentContent(nextText);
  };

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    setHistoryPast((prev) => prev.slice(0, -1));
    setHistoryFuture((prev) => [documentContent, ...prev.slice(0, 29)]);
    setDocumentContent(previous);
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryFuture((prev) => prev.slice(1));
    setHistoryPast((prev) => [...prev.slice(-29), documentContent]);
    setDocumentContent(next);
  };

  // Load document into editor if navigated from Document Library or Folders with initialDocId
  useEffect(() => {
    if (!initialDocId || loadedInitialDocRef.current === initialDocId) return;
    const docItem = documents.find((d) => d.id === initialDocId);
    if (!docItem) return;
    loadedInitialDocRef.current = initialDocId;
    setSourceDocId(docItem.id);
    setActiveDraftId('');
    setLeftTab('load');
    const text = (docItem.extractedText || '').trim();
    if (!text) {
      setTitle(docItem.name.replace(/\.[^.]+$/, ''));
      setDocumentContent('');
      setStatus(null);
      setError(`"${docItem.name}" has no selectable text to edit. Upload a text-based PDF, DOCX, TXT, MD, or paste text directly.`);
      return;
    }
    setTitle(docItem.name.replace(/\.[^.]+$/, ''));
    setDocumentContent(docItem.extractedText);
    setStatus(`Loaded "${docItem.name}" into the document editor.`);
    setError(null);
  }, [initialDocId, documents]);

  // Close All Formats dropdown on outside click/touch
  useEffect(() => {
    if (!showAllFormatsMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (formatMenuRef.current && !formatMenuRef.current.contains(e.target as Node)) {
        setShowAllFormatsMenu(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [showAllFormatsMenu]);

  const scrollEditorIntoViewOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      window.requestAnimationFrame(() => {
        editorPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  const syncSelectionFromTextarea = () => {
    const el = editorRef.current;
    if (!el) return;
    selectionRef.current = {
      start: el.selectionStart ?? 0,
      end: el.selectionEnd ?? 0,
    };
  };

  const handleStartBlank = () => {
    setError(null);
    setActiveDraftId('');
    setSourceDocId('');
    setTitle('Untitled Document');
    updateContentWithHistory('# Untitled Document\n\nStart writing or insert a table above.');
    if (viewMode === 'preview') {
      setViewMode(typeof window !== 'undefined' && window.innerWidth < 1024 ? 'edit' : 'split');
    }
    setStatus('Started a new blank document.');
    scrollEditorIntoViewOnMobile();
  };

  const insertFormatting = (mode: 'h1' | 'h2' | 'bold' | 'italic' | 'bullet' | 'numbered' | 'table' | 'hr') => {
    if (viewMode === 'preview') {
      setViewMode(typeof window !== 'undefined' && window.innerWidth < 1024 ? 'edit' : 'split');
    }
    const el = editorRef.current;
    const current = documentContent;
    const rawStart = el ? el.selectionStart : selectionRef.current.start;
    const rawEnd = el ? el.selectionEnd : selectionRef.current.end;
    const start = Math.max(0, Math.min(rawStart ?? current.length, current.length));
    const end = Math.max(start, Math.min(rawEnd ?? start, current.length));
    const selected = current.slice(start, end);
    const needsLeadingNewline = start > 0 && current[start - 1] !== '\n';

    let replacement = '';
    switch (mode) {
      case 'h1':
        replacement = `${needsLeadingNewline ? '\n' : ''}# ${selected || 'Document Title'}`;
        break;
      case 'h2':
        replacement = `${needsLeadingNewline ? '\n' : ''}## ${selected || 'Section Heading'}`;
        break;
      case 'bold':
        replacement = `**${selected || 'bold text'}**`;
        break;
      case 'italic':
        replacement = `*${selected || 'italic text'}*`;
        break;
      case 'bullet':
        replacement = `${needsLeadingNewline ? '\n' : ''}${
          selected
            ? selected
                .split('\n')
                .map((l) => (l.trim() ? `- ${l.replace(/^[-*]\s+/, '')}` : l))
                .join('\n')
            : '- Bullet point'
        }`;
        break;
      case 'numbered':
        replacement = `${needsLeadingNewline ? '\n' : ''}${
          selected
            ? selected
                .split('\n')
                .map((l, idx) => (l.trim() ? `${idx + 1}. ${l.replace(/^\d+\.\s+/, '')}` : l))
                .join('\n')
            : '1. First item\n2. Second item'
        }`;
        break;
      case 'table':
        replacement = `${needsLeadingNewline ? '\n\n' : '\n'}| Description | Qty | Rate | Amount |\n| --- | --- | --- | --- |\n| Service Item 1 | 1 | 10,000.00 | 10,000.00 |\n| GST (18%) | - | - | 1,800.00 |\n| **Total** | | | **11,800.00** |\n`;
        break;
      case 'hr':
        replacement = `${needsLeadingNewline ? '\n\n' : '\n'}---\n`;
        break;
    }

    const updated = `${current.slice(0, start)}${replacement}${current.slice(end)}`;
    const cursorPos = start + replacement.length;
    selectionRef.current = { start: cursorPos, end: cursorPos };
    updateContentWithHistory(updated);
    window.requestAnimationFrame(() => {
      if (!editorRef.current) return;
      editorRef.current.focus();
      editorRef.current.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handleLoadLibraryDoc = (docId: string) => {
    setError(null);
    setStatus(null);
    setSourceDocId(docId);
    setActiveDraftId('');
    const docItem = documents.find((d) => d.id === docId);
    if (!docItem) return;
    const text = (docItem.extractedText || '').trim();
    if (!text) {
      setError(`"${docItem.name}" has no selectable extracted text to edit.`);
      return;
    }
    updateContentWithHistory(docItem.extractedText);
    setTitle(docItem.name.replace(/\.[^.]+$/, ''));
    setStatus(`Loaded "${docItem.name}" into editor.`);
    scrollEditorIntoViewOnMobile();
  };

  const handleDirectFileIntoEditor = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setLoadingUpload(true);
    setError(null);
    setStatus(null);
    try {
      const extracted = await extractAnyTextDocument(file);
      if (!extracted.extractedText.trim()) {
        throw new Error(`No readable text could be extracted from "${file.name}".`);
      }
      setActiveDraftId('');
      updateContentWithHistory(extracted.extractedText);
      setTitle(file.name.replace(/\.[^.]+$/, ''));
      setStatus(`Imported "${file.name}" (${extracted.pageCount} page${extracted.pageCount > 1 ? 's' : ''}) into editor.`);
      scrollEditorIntoViewOnMobile();
    } catch (err) {
      setError(formatAppError(err, 'Unable to import file into editor.'));
    } finally {
      setLoadingUpload(false);
      if (directUploadRef.current) directUploadRef.current.value = '';
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      setError('Describe what document you want Gemini AI to create (e.g., invoice items, recipient, amounts, or notes).');
      return;
    }
    setGenerating(true);
    setError(null);
    setStatus(null);
    const refDoc = documents.find((d) => d.id === sourceDocId);
    try {
      const res = await apiPostJson<{ title: string; content: string }>('/api/ai/create', {
        templateType,
        tone,
        title: title.trim() || `${templateType} Draft`,
        prompt: prompt.trim(),
        sourceText: (refDoc?.extractedText || '').slice(0, 60000),
      });
      if (typeof res?.content !== 'string' || !res.content.trim()) {
        throw new Error('AI returned an empty draft. Please try refining your instructions.');
      }
      const nextTitle =
        typeof res.title === 'string' && res.title.trim()
          ? res.title.trim()
          : title.trim() || `${templateType} Draft`;
      setActiveDraftId('');
      setTitle(nextTitle);
      updateContentWithHistory(res.content);
      setStatus(`Generated "${nextTitle}" with Gemini AI. Edit freely or download in any format.`);
      scrollEditorIntoViewOnMobile();
      void incrementAiUsage().catch(() => undefined);
      void logActivity(
        'create',
        `Generated ${templateType}: ${nextTitle}`,
        refDoc?.id || '',
        nextTitle,
        'AI Document Creator (Beta)',
      ).catch(() => undefined);
    } catch (err) {
      setError(formatAppError(err, 'Document generation failed.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleAiEdit = async (customInstruction?: string) => {
    const instruction = (customInstruction ?? aiEditInstruction).trim();
    if (!documentContent.trim()) {
      setError('Write, load, or generate a document first before running AI Edit Assist.');
      return;
    }
    if (!instruction) {
      setError('Enter an edit instruction for Gemini AI (e.g., "Add 18% GST table" or "Make formal").');
      return;
    }
    setAiEditing(true);
    setError(null);
    setStatus(null);
    try {
      const res = await apiPostJson<{ content: string }>('/api/ai/edit-document', {
        documentName: title.trim() || templateType,
        content: documentContent,
        instruction,
        tone,
      });
      if (typeof res?.content !== 'string' || !res.content.trim()) {
        throw new Error('AI returned an empty edit result. Your original draft was preserved.');
      }
      updateContentWithHistory(res.content);
      if (!customInstruction) setAiEditInstruction('');
      setStatus(`Applied AI edit: "${instruction.slice(0, 70)}${instruction.length > 70 ? '...' : ''}"`);
      void incrementAiUsage().catch(() => undefined);
      void logActivity(
        'create',
        `AI edited ${title.trim() || templateType}`,
        sourceDocId || '',
        title.trim() || templateType,
        instruction.slice(0, 180),
      ).catch(() => undefined);
    } catch (err) {
      setError(formatAppError(err, 'AI edit failed. Please try again.'));
    } finally {
      setAiEditing(false);
    }
  };

  const handleCopy = async () => {
    if (!documentContent.trim()) return;
    try {
      await navigator.clipboard.writeText(documentContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard access was blocked by your browser.');
    }
  };

  const handleSaveDraft = async () => {
    if (!documentContent.trim()) return;
    setSavingDraft(true);
    setError(null);
    try {
      const cleanTitle = (title.trim() || `${templateType} Draft`).slice(0, 200);
      const exists = activeDraftId && savedDrafts.some((d) => d.id === activeDraftId);
      if (exists) {
        await updateDraftRecord(activeDraftId, {
          title: cleanTitle,
          category: templateType.slice(0, 80),
          content: documentContent.slice(0, 380000),
        });
        setStatus(`Updated draft "${cleanTitle}".`);
      } else {
        const createdId = await saveDraftRecord({
          kind: 'draft',
          title: cleanTitle,
          category: templateType.slice(0, 80),
          sourceDocumentId: sourceDocId,
          content: documentContent.slice(0, 380000),
        });
        setActiveDraftId(createdId);
        setStatus(`Saved "${cleanTitle}" to Saved Drafts.`);
      }
    } catch (err) {
      setError(formatAppError(err, 'Failed to save draft.'));
    } finally {
      setSavingDraft(false);
    }
  };

  const handleDeleteSavedDraft = async (draftId: string, draftTitle: string) => {
    setError(null);
    try {
      await deleteDraftRecord(draftId);
      if (activeDraftId === draftId) setActiveDraftId('');
      setStatus(`Deleted draft "${draftTitle}".`);
    } catch (err) {
      setError(formatAppError(err, 'Failed to delete draft.'));
    }
  };

  const handleSaveToLibrary = async () => {
    if (!documentContent.trim()) return;
    setSavingLibrary(true);
    setError(null);
    setStatus(null);
    try {
      const plain = buildEditorDocumentPlainText(documentContent);
      const docTitle = (title.trim() || `${templateType} Document`).slice(0, 240);
      const fileName = docTitle.toLowerCase().endsWith('.txt') ? docTitle : `${docTitle}.txt`;
      const sizeBytes = new Blob([documentContent]).size;

      if (profile) {
        const currentPlan = PLAN_CONFIGS[profile.plan] ?? PLAN_CONFIGS.free;
        const limit = profile.storageLimitBytes || currentPlan.storageLimitBytes;
        if (profile.storageUsedBytes + sizeBytes > limit) {
          throw new Error(
            `Storage quota exceeded (${formatBytes(profile.storageUsedBytes)} / ${formatBytes(limit)}). Free space or switch plan in Settings.`,
          );
        }
      }

      const docId = createSafeId('doc');
      const snippetBase = plain.replace(/\s+/g, ' ').trim();
      const previewSnippet =
        snippetBase.length <= 240 ? snippetBase : `${snippetBase.slice(0, 237)}...`;

      await addDocumentRecord({
        id: docId,
        name: fileName.slice(0, 255),
        mimeType: 'text/plain',
        sizeBytes,
        fileExt: 'txt',
        folderId: '',
        tags: ['editor'],
        isFavorite: false,
        storagePath: '',
        downloadUrl: '',
        storageProvider: 'inline_preview',
        extractedText: documentContent.slice(0, 180000),
        pageCount: Math.max(1, Math.ceil(documentContent.split('\n').length / 45)),
        previewSnippet: previewSnippet || 'Created in DOXORA Document Editor & Creator.',
      });

      void logActivity(
        'create',
        `Saved ${fileName} to Document Library`,
        docId,
        fileName,
        `${templateType} · Document Editor & Creator (Beta)`,
      ).catch(() => undefined);

      setStatus(`Saved "${fileName}" to your Document Library.`);
    } catch (err) {
      setError(formatAppError(err, 'Could not save document to library.'));
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleExport = async (format: EditorExportFormat) => {
    if (!documentContent.trim()) return;
    setShowAllFormatsMenu(false);
    setExportingFormat(format);
    setError(null);
    try {
      const input = {
        title: title.trim() || `${templateType} Document`,
        templateType,
        content: documentContent,
      };
      if (format === 'pdf') {
        const bytes = await generateEditorDocumentPdfBytes(input);
        const safeBytes = new Uint8Array(bytes.byteLength);
        safeBytes.set(bytes);
        triggerBlobDownload(
          new Blob([safeBytes], { type: 'application/pdf' }),
          buildExportFilename(input.title, templateType, 'pdf'),
        );
      } else if (format === 'docx') {
        const blob = await generateEditorDocxBlob(input);
        triggerBlobDownload(blob, buildExportFilename(input.title, templateType, 'docx'));
      } else if (format === 'md') {
        triggerBlobDownload(
          new Blob([documentContent], { type: 'text/markdown;charset=utf-8' }),
          buildExportFilename(input.title, templateType, 'md'),
        );
      } else if (format === 'txt') {
        triggerBlobDownload(
          new Blob([buildEditorDocumentPlainText(documentContent)], {
            type: 'text/plain;charset=utf-8',
          }),
          buildExportFilename(input.title, templateType, 'txt'),
        );
      } else if (format === 'html') {
        triggerBlobDownload(
          new Blob([buildEditorDocumentHtml(input)], { type: 'text/html;charset=utf-8' }),
          buildExportFilename(input.title, templateType, 'html'),
        );
      } else if (format === 'rtf') {
        triggerBlobDownload(
          new Blob([buildEditorDocumentRtf(input)], { type: 'application/rtf' }),
          buildExportFilename(input.title, templateType, 'rtf'),
        );
      } else if (format === 'zip') {
        const zipBlob = await generateEditorAllFormatsZip(input);
        triggerBlobDownload(
          zipBlob,
          buildExportFilename(`${input.title}_All_Formats`, templateType, 'zip'),
        );
      }
    } catch (err) {
      setError(formatAppError(err, `Failed to export ${format.toUpperCase()}.`));
    } finally {
      setExportingFormat(null);
    }
  };

  const applySamplePrompt = (sample: (typeof SAMPLE_PROMPTS)[number]) => {
    setLeftTab('create');
    setTemplateType(sample.templateType);
    setTitle(sample.title);
    setPrompt(sample.prompt);
    setError(null);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <FilePenLine className="w-5 h-5 text-[#2563EB]" />
            <h1 className="font-display text-xl font-bold text-[#111827] dark:text-white">
              Document Editor &amp; Creator
            </h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
              <FlaskConical className="w-3 h-3" />
              <span>Beta</span>
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
            Generate invoices, receipts, quotations, proposals, and agreements with Gemini free-tier AI—or load, edit, format, and export any document in PDF and all formats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {SAMPLE_PROMPTS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => applySamplePrompt(sample)}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 cursor-pointer"
            >
              + {sample.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Panel: AI Generator & Document Loader */}
        <div className="xl:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setLeftTab('create')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                leftTab === 'create'
                  ? 'bg-white dark:bg-[#111827] text-[#2563EB] dark:text-[#60A5FA] shadow-xs'
                  : 'text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Generate</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('load')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                leftTab === 'load'
                  ? 'bg-white dark:bg-[#111827] text-[#2563EB] dark:text-[#60A5FA] shadow-xs'
                  : 'text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Load / Open Doc</span>
            </button>
          </div>

          {leftTab === 'create' ? (
            <form onSubmit={handleGenerate} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                  Document Type
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {TEMPLATES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTemplateType(t)}
                      className={`px-2.5 py-2 text-xs font-medium rounded-lg border text-left transition-colors truncate cursor-pointer ${
                        templateType === t
                          ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
                    Writing Tone
                  </label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
                  >
                    {TONES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
                      Reference File
                    </label>
                    <QuickUploadButton
                      label="Upload"
                      uploadingLabel="Uploading..."
                      className="text-xs font-medium text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      onError={(msg) => setError(msg)}
                      onUploaded={(docId) => setSourceDocId(docId)}
                    />
                  </div>
                  <select
                    value={sourceDocId}
                    onChange={(e) => setSourceDocId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
                  >
                    <option value="">None (Optional)</option>
                    {documents.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Document Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`e.g. ${templateType === 'Invoice' ? 'Tax Invoice INV-2026-01' : `Q4 ${templateType}`}`}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
                  Instructions, Parties, Amounts &amp; Details
                </label>
                <textarea
                  rows={5}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe seller/buyer names, itemized services or products, prices, GST/tax %, payment terms, dates, or key points..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={generating}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
              >
                {generating ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{generating ? 'Generating with Gemini AI...' : 'Generate Document with AI'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
                  Import Local File into Editor (PDF, DOCX, TXT, MD, HTML, Image OCR)
                </label>
                <input
                  ref={directUploadRef}
                  type="file"
                  accept={EXTRA_TEXT_INPUT_ACCEPT}
                  onChange={(e) => void handleDirectFileIntoEditor(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={loadingUpload}
                  onClick={() => directUploadRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#2563EB] text-[#111827] dark:text-white bg-slate-50 dark:bg-slate-900 cursor-pointer disabled:opacity-50"
                >
                  {loadingUpload ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-[#2563EB]" />
                  ) : (
                    <Upload className="w-4 h-4 text-[#2563EB]" />
                  )}
                  <span>{loadingUpload ? 'Reading Document...' : 'Upload File to Edit'}</span>
                </button>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
                  Or Open from Your Document Library ({documents.length})
                </label>
                {documents.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-slate-400 py-2">
                    No library documents yet. Upload a file above or generate a new document with AI.
                  </p>
                ) : (
                  <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                    {documents.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleLoadLibraryDoc(d.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs rounded-lg border text-left transition-colors cursor-pointer ${
                          sourceDocId === d.id
                            ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-200'
                        }`}
                      >
                        <span className="truncate font-medium">{d.name}</span>
                        <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                          {d.fileExt}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleStartBlank}
                className="w-full py-2 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-white cursor-pointer"
              >
                Start Blank Document
              </button>
            </div>
          )}

          {savedDrafts.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                Recent Saved Drafts ({savedDrafts.length})
              </p>
              <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                {savedDrafts.slice(0, 10).map((d) => (
                  <div
                    key={d.id}
                    className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1 ${
                      activeDraftId === d.id
                        ? 'bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA]'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setActiveDraftId(d.id);
                        setTitle(d.title);
                        if (TEMPLATES.includes(d.category)) setTemplateType(d.category);
                        updateContentWithHistory(d.content);
                        setStatus(`Loaded draft "${d.title}".`);
                        scrollEditorIntoViewOnMobile();
                      }}
                      className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left px-1 py-0.5 text-xs cursor-pointer"
                    >
                      <span className="truncate">{d.title}</span>
                      <span className="text-[10px] text-[#64748B] shrink-0">{d.category}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedDraft(d.id, d.title)}
                      title={`Delete draft ${d.title}`}
                      aria-label={`Delete draft ${d.title}`}
                      className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: Interactive Editor + Formatted Live Preview + Export */}
        <div
          ref={editorPanelRef}
          className="xl:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col"
        >
          {/* Top Action & Export Toolbar */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Document Title..."
                aria-label="Document Title"
                className="w-full max-w-xs px-3 py-1.5 text-sm font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
              <span className="hidden sm:inline-block text-xs text-[#64748B] dark:text-slate-400 tabular-nums shrink-0">
                {wordCount} words
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleStartBlank}
                title="Start a blank document"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>New Blank</span>
              </button>

              <button
                type="button"
                disabled={!documentContent.trim()}
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                type="button"
                disabled={!documentContent.trim() || savingDraft}
                onClick={() => void handleSaveDraft()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingDraft ? 'Saving...' : activeDraftId ? 'Update Draft' : 'Save Draft'}</span>
              </button>

              <button
                type="button"
                disabled={!documentContent.trim() || savingLibrary}
                onClick={() => void handleSaveToLibrary()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{savingLibrary ? 'Saving...' : 'Save to Library'}</span>
              </button>

              <button
                type="button"
                disabled={!documentContent.trim() || exportingFormat !== null}
                onClick={() => void handleExport('pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer"
              >
                {exportingFormat === 'pdf' ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Download PDF</span>
              </button>

              {/* All Formats Dropdown (outside overflow-hidden) */}
              <div ref={formatMenuRef} data-format-menu="true" className="relative">
                <button
                  type="button"
                  disabled={!documentContent.trim() || exportingFormat !== null}
                  onClick={() => setShowAllFormatsMenu((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[#111827] dark:text-white disabled:opacity-40 cursor-pointer"
                >
                  <span>
                    {exportingFormat && exportingFormat !== 'pdf'
                      ? `Exporting ${exportingFormat.toUpperCase()}...`
                      : 'All Formats'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {showAllFormatsMenu && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-52 max-w-[calc(100vw-2rem)] rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 z-30">
                    <button
                      type="button"
                      onClick={() => void handleExport('pdf')}
                      className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-red-500" />
                      <span>PDF Document (.pdf)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('docx')}
                      className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                      <span>Word Document (.docx)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('md')}
                      className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      <span>Markdown (.md)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('txt')}
                      className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-slate-500" />
                      <span>Plain Text (.txt)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('html')}
                      className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-amber-600" />
                      <span>Web Page (.html)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('rtf')}
                      className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Rich Text (.rtf)</span>
                    </button>
                    <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={() => void handleExport('zip')}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <FileArchive className="w-3.5 h-3.5" />
                      <span>All Formats Bundle (.zip)</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Formatting & View Mode Sub-Toolbar */}
          <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                title="Undo"
                disabled={historyPast.length === 0}
                onClick={handleUndo}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Redo"
                disabled={historyFuture.length === 0}
                onClick={handleRedo}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" />
              <button
                type="button"
                title="Heading 1"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('h1')}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Heading1 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Heading 2"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('h2')}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Heading2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Bold"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('bold')}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Italic"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('italic')}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Bullet List"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('bullet')}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Numbered List"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('numbered')}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ListOrdered className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Insert Table"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('table')}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <TableIcon className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Table</span>
              </button>
              <button
                type="button"
                title="Divider Line"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFormatting('hr')}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-white dark:bg-[#111827] text-[#111827] dark:text-white'
                    : 'text-[#64748B] dark:text-slate-400'
                }`}
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'split'
                    ? 'bg-white dark:bg-[#111827] text-[#111827] dark:text-white'
                    : 'text-[#64748B] dark:text-slate-400'
                }`}
              >
                <Columns2 className="w-3 h-3" />
                <span>Split</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-white dark:bg-[#111827] text-[#111827] dark:text-white'
                    : 'text-[#64748B] dark:text-slate-400'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Preview</span>
              </button>
            </div>
          </div>

          {/* AI Edit Assist Bar */}
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2 bg-white dark:bg-[#111827]">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1">
                <Wand2 className="w-3.5 h-3.5 text-[#2563EB] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={aiEditInstruction}
                  onChange={(e) => setAiEditInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAiEdit();
                    }
                  }}
                  placeholder='Ask Gemini AI to edit (e.g. "Add 18% GST and bank details", "Fix grammar")...'
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>
              <button
                type="button"
                disabled={aiEditing || !documentContent.trim()}
                onClick={() => void handleAiEdit()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 shrink-0 cursor-pointer"
              >
                {aiEditing ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{aiEditing ? 'Editing...' : 'Apply AI Edit'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-400 mr-1">
                Quick AI edits:
              </span>
              {AI_EDIT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={aiEditing || !documentContent.trim()}
                  onClick={() => void handleAiEdit(preset.instruction)}
                  className="px-2 py-0.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-slate-700 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Alerts */}
          {(error || status) && (
            <div className="px-5 pt-3 space-y-2">
              {error && (
                <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}
              {status && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
                  <span>{status}</span>
                  {onNavigate && status.includes('Document Library') && (
                    <button
                      type="button"
                      onClick={() => onNavigate('/app/documents')}
                      className="font-semibold underline shrink-0 cursor-pointer"
                    >
                      Open Library
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Editor & Live Preview Workspace */}
          <div
            className={`grid ${
              viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800' : 'grid-cols-1'
            } min-h-[360px] lg:min-h-[540px]`}
          >
            {viewMode !== 'preview' && (
              <textarea
                ref={editorRef}
                value={documentContent}
                onSelect={syncSelectionFromTextarea}
                onKeyUp={syncSelectionFromTextarea}
                onClick={syncSelectionFromTextarea}
                onBlur={syncSelectionFromTextarea}
                onChange={(e) => {
                  selectionRef.current = {
                    start: e.target.selectionStart ?? e.target.value.length,
                    end: e.target.selectionEnd ?? e.target.value.length,
                  };
                  updateContentWithHistory(e.target.value);
                }}
                placeholder="Write directly, load a file from the left panel, or generate a polished Invoice, Payment Receipt, Quotation, Agreement, or Report using Gemini AI..."
                className="w-full min-h-[360px] lg:min-h-[540px] p-5 text-sm font-mono leading-relaxed bg-transparent text-[#111827] dark:text-slate-100 focus:outline-none resize-y"
              />
            )}

            {viewMode !== 'edit' && (
              <div className="p-6 overflow-auto max-h-[720px] bg-slate-50/40 dark:bg-slate-950/30">
                {!documentContent.trim() ? (
                  <div className="h-full min-h-[420px] flex flex-col items-center justify-center text-center text-[#64748B] dark:text-slate-400 space-y-2">
                    <FilePenLine className="w-8 h-8 opacity-40" />
                    <p className="text-sm font-medium">Formatted Document Preview</p>
                    <p className="text-xs max-w-xs">
                      Headings, bullet lists, and invoice/receipt tables appear formatted here and export cleanly to PDF, DOCX, HTML, and RTF.
                    </p>
                  </div>
                ) : (
                  <article className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3 text-sm text-[#111827] dark:text-slate-100 leading-relaxed">
                    {title.trim() && (
                      <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                        <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                          {title}
                        </h2>
                        <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                          {templateType} · DOXORA Document Editor &amp; Creator (Beta)
                        </p>
                      </div>
                    )}
                    {previewBlocks.map((block, idx) => {
                      if (block.type === 'blank') {
                        return <div key={idx} className="h-2" />;
                      }
                      if (block.type === 'hr') {
                        return <hr key={idx} className="border-slate-200 dark:border-slate-800 my-2" />;
                      }
                      if (block.type === 'h1') {
                        return (
                          <h1
                            key={idx}
                            className="font-display text-lg font-bold text-[#111827] dark:text-white pt-2"
                          >
                            {renderInlineMarkdownJsx(block.text)}
                          </h1>
                        );
                      }
                      if (block.type === 'h2') {
                        return (
                          <h2
                            key={idx}
                            className="font-display text-base font-bold text-[#111827] dark:text-white pt-1.5"
                          >
                            {renderInlineMarkdownJsx(block.text)}
                          </h2>
                        );
                      }
                      if (block.type === 'h3') {
                        return (
                          <h3
                            key={idx}
                            className="font-display text-sm font-semibold text-[#111827] dark:text-white pt-1"
                          >
                            {renderInlineMarkdownJsx(block.text)}
                          </h3>
                        );
                      }
                      if (block.type === 'bullet') {
                        return (
                          <div key={idx} className="flex items-start gap-2 pl-2">
                            <span className="text-[#2563EB] font-bold">•</span>
                            <span>{renderInlineMarkdownJsx(block.text)}</span>
                          </div>
                        );
                      }
                      if (block.type === 'numbered') {
                        return (
                          <div key={idx} className="flex items-start gap-2 pl-2">
                            <span className="font-semibold text-[#2563EB] tabular-nums">
                              {block.num || '1.'}
                            </span>
                            <span>{renderInlineMarkdownJsx(block.text)}</span>
                          </div>
                        );
                      }
                      if (block.type === 'table') {
                        return (
                          <div key={idx} className="overflow-x-auto my-2 rounded-lg border border-slate-200 dark:border-slate-700">
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="bg-[#2563EB] text-white">
                                  {block.headers.map((h, cIdx) => (
                                    <th
                                      key={cIdx}
                                      className="px-3 py-2 text-left font-semibold border-r last:border-r-0 border-blue-500/50"
                                    >
                                      {renderInlineMarkdownJsx(h)}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {block.rows.map((row, rIdx) => (
                                  <tr
                                    key={rIdx}
                                    className="border-t border-slate-200 dark:border-slate-700 even:bg-slate-50 dark:even:bg-slate-900/50"
                                  >
                                    {row.map((cell, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className="px-3 py-2 border-r last:border-r-0 border-slate-200 dark:border-slate-800 tabular-nums"
                                      >
                                        {renderInlineMarkdownJsx(cell)}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      }
                      return (
                        <p key={idx} className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                          {renderInlineMarkdownJsx(block.text)}
                        </p>
                      );
                    })}
                  </article>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
