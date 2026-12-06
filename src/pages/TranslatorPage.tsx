import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Globe,
  Languages,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiPostJson, triggerBlobDownload } from '../lib/apiClient';
import {
  EXTRA_TEXT_INPUT_ACCEPT,
  extractAnyTextDocument,
  formatAppError,
} from '../lib/appErrors';
import {
  fileToBase64Data,
  isImageOrScreenshotFile,
} from '../lib/fastUpload';
import {
  buildTranslatedBilingualCsv,
  buildTranslatedHtml,
  buildTranslatedJson,
  buildTranslatedMarkdown,
  buildTranslatedRtf,
  generateTranslatedAllFormatsZip,
  generateTranslatedDocxBlob,
  generateTranslatedDocumentPdfBytes,
  type TranslationExportFormat,
} from '../lib/translatePdfExport';
import { formatBytes } from '../types/doxora';

interface TranslatorPageProps {
  initialDocId?: string;
  onNavigate?: (path: string) => void;
}

interface LanguageOption {
  id: string;
  label: string;
  nativeHint?: string;
  group: 'Popular & Hinglish' | 'Indian Languages' | 'Global Languages';
}

const ALL_LANGUAGES: LanguageOption[] = [
  { id: 'Hinglish', label: 'Hinglish', nativeHint: 'Hindi in Roman script + English', group: 'Popular & Hinglish' },
  { id: 'Hindi', label: 'Hindi', nativeHint: 'हिन्दी', group: 'Popular & Hinglish' },
  { id: 'English', label: 'English', nativeHint: 'English', group: 'Popular & Hinglish' },
  { id: 'Spanish', label: 'Spanish', nativeHint: 'Español', group: 'Popular & Hinglish' },
  { id: 'French', label: 'French', nativeHint: 'Français', group: 'Popular & Hinglish' },
  { id: 'Arabic', label: 'Arabic', nativeHint: 'العربية', group: 'Popular & Hinglish' },

  { id: 'Bengali', label: 'Bengali', nativeHint: 'বাংলা', group: 'Indian Languages' },
  { id: 'Marathi', label: 'Marathi', nativeHint: 'मराठी', group: 'Indian Languages' },
  { id: 'Telugu', label: 'Telugu', nativeHint: 'తెలుగు', group: 'Indian Languages' },
  { id: 'Tamil', label: 'Tamil', nativeHint: 'தமிழ்', group: 'Indian Languages' },
  { id: 'Gujarati', label: 'Gujarati', nativeHint: 'ગુજરાતી', group: 'Indian Languages' },
  { id: 'Kannada', label: 'Kannada', nativeHint: 'ಕನ್ನಡ', group: 'Indian Languages' },
  { id: 'Malayalam', label: 'Malayalam', nativeHint: 'മലയാളം', group: 'Indian Languages' },
  { id: 'Punjabi', label: 'Punjabi', nativeHint: 'ਪੰਜਾਬੀ', group: 'Indian Languages' },
  { id: 'Urdu', label: 'Urdu', nativeHint: 'اردو', group: 'Indian Languages' },
  { id: 'Odia', label: 'Odia', nativeHint: 'ଓଡ଼ିଆ', group: 'Indian Languages' },
  { id: 'Assamese', label: 'Assamese', nativeHint: 'অসমীয়া', group: 'Indian Languages' },
  { id: 'Nepali', label: 'Nepali', nativeHint: 'नेपाली', group: 'Indian Languages' },
  { id: 'Sanskrit', label: 'Sanskrit', nativeHint: 'संस्कृतम्', group: 'Indian Languages' },
  { id: 'Konkani', label: 'Konkani', nativeHint: 'कोंकणी', group: 'Indian Languages' },
  { id: 'Sindhi', label: 'Sindhi', nativeHint: 'سنڌي', group: 'Indian Languages' },

  { id: 'German', label: 'German', nativeHint: 'Deutsch', group: 'Global Languages' },
  { id: 'Portuguese', label: 'Portuguese', nativeHint: 'Português', group: 'Global Languages' },
  { id: 'Italian', label: 'Italian', nativeHint: 'Italiano', group: 'Global Languages' },
  { id: 'Dutch', label: 'Dutch', nativeHint: 'Nederlands', group: 'Global Languages' },
  { id: 'Russian', label: 'Russian', nativeHint: 'Русский', group: 'Global Languages' },
  { id: 'Japanese', label: 'Japanese', nativeHint: '日本語', group: 'Global Languages' },
  { id: 'Korean', label: 'Korean', nativeHint: '한국어', group: 'Global Languages' },
  { id: 'Chinese (Simplified)', label: 'Chinese (Simplified)', nativeHint: '简体中文', group: 'Global Languages' },
  { id: 'Chinese (Traditional)', label: 'Chinese (Traditional)', nativeHint: '繁體中文', group: 'Global Languages' },
  { id: 'Turkish', label: 'Turkish', nativeHint: 'Türkçe', group: 'Global Languages' },
  { id: 'Indonesian', label: 'Indonesian', nativeHint: 'Bahasa Indonesia', group: 'Global Languages' },
  { id: 'Malay', label: 'Malay', nativeHint: 'Bahasa Melayu', group: 'Global Languages' },
  { id: 'Vietnamese', label: 'Vietnamese', nativeHint: 'Tiếng Việt', group: 'Global Languages' },
  { id: 'Thai', label: 'Thai', nativeHint: 'ไทย', group: 'Global Languages' },
  { id: 'Polish', label: 'Polish', nativeHint: 'Polski', group: 'Global Languages' },
  { id: 'Ukrainian', label: 'Ukrainian', nativeHint: 'Українська', group: 'Global Languages' },
  { id: 'Swedish', label: 'Swedish', nativeHint: 'Svenska', group: 'Global Languages' },
  { id: 'Norwegian', label: 'Norwegian', nativeHint: 'Norsk', group: 'Global Languages' },
  { id: 'Danish', label: 'Danish', nativeHint: 'Dansk', group: 'Global Languages' },
  { id: 'Finnish', label: 'Finnish', nativeHint: 'Suomi', group: 'Global Languages' },
  { id: 'Greek', label: 'Greek', nativeHint: 'Ελληνικά', group: 'Global Languages' },
  { id: 'Hebrew', label: 'Hebrew', nativeHint: 'עברית', group: 'Global Languages' },
  { id: 'Persian (Farsi)', label: 'Persian (Farsi)', nativeHint: 'فارسی', group: 'Global Languages' },
  { id: 'Swahili', label: 'Swahili', nativeHint: 'Kiswahili', group: 'Global Languages' },
  { id: 'Filipino (Tagalog)', label: 'Filipino (Tagalog)', nativeHint: 'Tagalog', group: 'Global Languages' },
];

const SOURCE_LANGUAGE_HINTS = [
  'Auto-detect',
  'English',
  'Hindi',
  'Hinglish',
  'Spanish',
  'French',
  'German',
  'Arabic',
  'Marathi',
  'Tamil',
  'Telugu',
  'Bengali',
  'Gujarati',
  'Japanese',
  'Chinese',
];

const TONE_OPTIONS = ['Natural', 'Formal / Business', 'Simple / Easy to Read'] as const;

const MAX_TRANSLATE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_MULTI_TARGET_LANGUAGES = 6;

const SAMPLE_TRANSLATE_TEXT = `DOXORA Monthly Project Update

Dear Client,
We have completed the document archiving setup for your workspace. All PDF invoices, agreements, and scanned receipts can now be previewed and exported cleanly.

Key Details:
- Monthly Plan: INR 4,999
- Support Hours: Monday to Saturday, 9:00 AM to 7:00 PM
- Next Review Date: 15 April 2026

Please reply if you would like to add additional team folders.`;

async function readImageFileAsBase64(
  file: File,
): Promise<{ base64: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' } | null> {
  const payload = await fileToBase64Data(file);
  if (!payload?.base64) return null;
  const mimeType: 'image/png' | 'image/jpeg' | 'image/webp' =
    payload.mimeType === 'image/png'
      ? 'image/png'
      : payload.mimeType === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';
  return { base64: payload.base64, mimeType };
}

export function TranslatorPage({ initialDocId }: TranslatorPageProps) {
  const { documents, logActivity, incrementAiUsage, saveDraftRecord } = useAuth();

  const [selectedDocId, setSelectedDocId] = useState<string>(initialDocId || '');
  const [sourceName, setSourceName] = useState<string>('Document');
  const [sourceText, setSourceText] = useState<string>('');
  const [sourceImage, setSourceImage] = useState<{
    base64: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  } | null>(null);
  const [sourceTouched, setSourceTouched] = useState(false);

  const [sourceLanguage, setSourceLanguage] = useState<string>('Auto-detect');
  const [tone, setTone] = useState<(typeof TONE_OPTIONS)[number]>('Natural');
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(['Hinglish']);
  const [languageSearch, setLanguageSearch] = useState<string>('');
  const [customLanguageInput, setCustomLanguageInput] = useState<string>('');
  const [showAllLanguages, setShowAllLanguages] = useState<boolean>(false);

  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [activeOutputLang, setActiveOutputLang] = useState<string>('Hinglish');
  const [viewAllOutputs, setViewAllOutputs] = useState<boolean>(false);

  const [readingFile, setReadingFile] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translatingLangs, setTranslatingLangs] = useState<string[]>([]);
  const [exportingAction, setExportingAction] = useState<string | null>(null);
  const [openFormatMenuKey, setOpenFormatMenuKey] = useState<string | null>(null);
  const [copiedLang, setCopiedLang] = useState<string | null>(null);
  const [savedLang, setSavedLang] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const outputPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openFormatMenuKey) return;
    const handleOutsideClick = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('[data-format-menu="true"]')) return;
      setOpenFormatMenuKey(null);
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    return () => document.removeEventListener('pointerdown', handleOutsideClick);
  }, [openFormatMenuKey]);

  // Sync initialDocId or first library document when available
  useEffect(() => {
    if (documents.length === 0) return;

    if (initialDocId && !sourceTouched) {
      const target = documents.find((d) => d.id === initialDocId);
      if (target) {
        setSelectedDocId(target.id);
        setSourceName(target.name);
        setSourceText(target.extractedText || '');
        setSourceImage(null);
        setSourceTouched(true);
        return;
      }
    }

    if (!sourceTouched && !selectedDocId && documents[0]) {
      setSelectedDocId(documents[0].id);
      setSourceName(documents[0].name);
      setSourceText(documents[0].extractedText || '');
      setSourceImage(null);
      setSourceTouched(true);
    }
  }, [documents, initialDocId, selectedDocId, sourceTouched]);

  const handleSelectLibraryDoc = (docId: string) => {
    setError(null);
    setNotice(null);
    if (!docId) {
      setSelectedDocId('');
      setSourceTouched(true);
      return;
    }
    const found = documents.find((d) => d.id === docId);
    if (!found) return;
    setSelectedDocId(found.id);
    setSourceName(found.name);
    setSourceText(found.extractedText || '');
    setSourceImage(null);
    setSourceTouched(true);
    setTranslations({});

    if (!found.extractedText?.trim()) {
      setNotice(
        `"${found.name}" has no extracted text yet. Upload a text-based PDF/DOCX/TXT, upload the screenshot directly here, or paste text below.`,
      );
    }
  };

  const handleFileUpload = useCallback(async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setError(null);
    setNotice(null);

    if (file.size === 0) {
      setError(`"${file.name}" is empty (0 bytes) and cannot be translated.`);
      return;
    }
    if (file.size > MAX_TRANSLATE_FILE_BYTES) {
      setError(`"${file.name}" (${formatBytes(file.size)}) exceeds the 25 MB upload limit.`);
      return;
    }

    setReadingFile(true);
    try {
      const res = await extractAnyTextDocument(file);
      const extracted = res.extractedText || '';
      let imgPayload: { base64: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' } | null = null;
      if (isImageOrScreenshotFile(file) && !extracted.trim()) {
        imgPayload = await readImageFileAsBase64(file).catch(() => null);
      }

      setSelectedDocId('');
      setSourceName(file.name);
      setSourceText(extracted);
      setSourceImage(imgPayload);
      setSourceTouched(true);
      setTranslations({});

      if (extracted.trim()) {
        setNotice(`Loaded "${file.name}" (${extracted.length.toLocaleString()} characters ready to translate).`);
      } else if (imgPayload) {
        setNotice(`Loaded image "${file.name}". Translator will read and translate the text inside the image.`);
      } else {
        setNotice(`Loaded "${file.name}", but no readable text was detected. You can paste text manually below.`);
      }
    } catch (err) {
      setError(formatAppError(err, `Unable to read "${file.name}".`));
    } finally {
      setReadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, []);

  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].kind === 'file') {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          void handleFileUpload([file]);
          return;
        }
      }
    }
  };

  const toggleTargetLanguage = (langId: string) => {
    setError(null);
    setSelectedLanguages((prev) => {
      if (prev.includes(langId)) {
        if (prev.length === 1) return prev; // Keep at least one selected
        const next = prev.filter((l) => l !== langId);
        if (activeOutputLang === langId && next[0]) {
          setActiveOutputLang(next[0]);
        }
        return next;
      }
      if (prev.length >= MAX_MULTI_TARGET_LANGUAGES) {
        setError(`You can translate into up to ${MAX_MULTI_TARGET_LANGUAGES} languages at a time.`);
        return prev;
      }
      setActiveOutputLang(langId);
      return [...prev, langId];
    });
  };

  const handleAddCustomLanguage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = customLanguageInput.trim().slice(0, 60);
    if (!cleaned) return;
    setError(null);
    if (selectedLanguages.some((l) => l.toLowerCase() === cleaned.toLowerCase())) {
      setCustomLanguageInput('');
      return;
    }
    if (selectedLanguages.length >= MAX_MULTI_TARGET_LANGUAGES) {
      setError(`You can translate into up to ${MAX_MULTI_TARGET_LANGUAGES} languages at a time.`);
      return;
    }
    setSelectedLanguages((prev) => [...prev, cleaned]);
    setActiveOutputLang(cleaned);
    setCustomLanguageInput('');
  };

  const filteredLanguageCatalog = useMemo(() => {
    const q = languageSearch.trim().toLowerCase();
    if (!q) return ALL_LANGUAGES;
    return ALL_LANGUAGES.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.nativeHint && item.nativeHint.toLowerCase().includes(q)),
    );
  }, [languageSearch]);

  const handleTranslateAllSelected = async () => {
    if (!sourceText.trim() && !sourceImage) {
      setError('Upload a file, choose a document from your library, or paste text to translate.');
      return;
    }
    if (selectedLanguages.length === 0) {
      setError('Select at least one target language.');
      return;
    }

    setError(null);
    setNotice(null);
    setTranslating(true);
    setTranslatingLangs([...selectedLanguages]);

    try {
      const nextTranslations: Record<string, string> = { ...translations };
      const succeeded: string[] = [];
      const failedErrors: string[] = [];

      for (let idx = 0; idx < selectedLanguages.length; idx += 1) {
        const lang = selectedLanguages[idx];
        setTranslatingLangs([lang]);
        try {
          const res = await apiPostJson<{ targetLanguage: string; translatedText: string }>(
            '/api/ai/translate',
            {
              documentName: sourceName || 'Document',
              targetLanguage: lang,
              sourceLanguage,
              tone,
              extractedText: sourceText,
              imageBase64: sourceText.trim() ? undefined : sourceImage?.base64,
              imageMimeType: sourceText.trim() ? undefined : sourceImage?.mimeType,
            },
          );
          if (typeof res?.translatedText !== 'string' || !res.translatedText.trim()) {
            throw new Error('AI returned an empty translation. Please try again.');
          }
          nextTranslations[lang] = res.translatedText;
          succeeded.push(lang);
          setTranslations({ ...nextTranslations });
          if (succeeded.length === 1) {
            setActiveOutputLang(lang);
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
              window.requestAnimationFrame(() => {
                outputPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              });
            }
          } else {
            setViewAllOutputs(true);
          }
        } catch (err) {
          const msg = formatAppError(err, 'Translation failed');
          failedErrors.push(`${lang}: ${msg}`);
        }
        if (idx < selectedLanguages.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }

      if (succeeded.length > 0) {
        void incrementAiUsage().catch(() => undefined);
        void logActivity(
          'translate',
          `Translated ${sourceName || 'Document'} to ${succeeded.join(', ')}`.slice(0, 200),
          selectedDocId || '',
          sourceName || 'Document',
        ).catch(() => undefined);
      }

      if (failedErrors.length > 0) {
        setError(failedErrors.join(' | '));
      } else {
        setNotice(
          `Translated "${sourceName || 'Document'}" into ${succeeded.join(', ')}.`,
        );
      }
    } finally {
      setTranslating(false);
      setTranslatingLangs([]);
    }
  };

  const handleSaveTranslation = async (lang: string, text: string) => {
    if (!text) return;
    setError(null);
    try {
      await saveDraftRecord({
        kind: 'translation',
        title: `${sourceName || 'Document'} (${lang})`.slice(0, 200),
        category: lang,
        sourceDocumentId: selectedDocId || '',
        content: text.slice(0, 380000),
      });
      setSavedLang(lang);
      setTimeout(() => setSavedLang((prev) => (prev === lang ? null : prev)), 2000);
      setNotice(`Saved ${lang} translation while keeping your original document untouched.`);
    } catch (err) {
      setError(formatAppError(err, `Failed to save ${lang} translation.`));
    }
  };

  const handleDownloadFormat = async (
    lang: string,
    text: string,
    format: TranslationExportFormat,
  ) => {
    if (!text) return;
    const actionId = `${format}:${lang}`;
    setExportingAction(actionId);
    setOpenFormatMenuKey(null);
    setError(null);

    const docTitle = sourceName || 'Document';
    const base = docTitle.replace(/\.[^.]+$/, '') || 'document';
    const safeLang = lang.replace(/\s+/g, '_');
    const input = {
      documentName: docTitle,
      sourceLanguage,
      targetLanguage: lang,
      tone,
      originalText: sourceText,
      translatedText: text,
    };

    try {
      if (format === 'pdf') {
        const pdfBytes = await generateTranslatedDocumentPdfBytes({
          documentName: docTitle,
          targetLanguage: lang,
          translatedText: text,
        });
        const safeBytes = new Uint8Array(pdfBytes.byteLength);
        safeBytes.set(pdfBytes);
        triggerBlobDownload(new Blob([safeBytes], { type: 'application/pdf' }), `${base}_${safeLang}.pdf`);
      } else if (format === 'docx') {
        const docxBlob = await generateTranslatedDocxBlob({
          documentName: docTitle,
          targetLanguage: lang,
          translatedText: text,
        });
        triggerBlobDownload(docxBlob, `${base}_${safeLang}.docx`);
      } else if (format === 'txt') {
        triggerBlobDownload(
          new Blob([text], { type: 'text/plain;charset=utf-8' }),
          `${base}_${safeLang}.txt`,
        );
      } else if (format === 'md') {
        triggerBlobDownload(
          new Blob([buildTranslatedMarkdown(input)], { type: 'text/markdown;charset=utf-8' }),
          `${base}_${safeLang}.md`,
        );
      } else if (format === 'html') {
        triggerBlobDownload(
          new Blob([buildTranslatedHtml(input)], { type: 'text/html;charset=utf-8' }),
          `${base}_${safeLang}.html`,
        );
      } else if (format === 'rtf') {
        triggerBlobDownload(
          new Blob([buildTranslatedRtf(input)], { type: 'application/rtf;charset=utf-8' }),
          `${base}_${safeLang}.rtf`,
        );
      } else if (format === 'csv') {
        triggerBlobDownload(
          new Blob([buildTranslatedBilingualCsv(input)], { type: 'text/csv;charset=utf-8' }),
          `${base}_${safeLang}_bilingual.csv`,
        );
      } else if (format === 'json') {
        triggerBlobDownload(
          new Blob([buildTranslatedJson(input)], { type: 'application/json;charset=utf-8' }),
          `${base}_${safeLang}.json`,
        );
      } else if (format === 'zip') {
        const zipBlob = await generateTranslatedAllFormatsZip([input]);
        triggerBlobDownload(zipBlob, `${base}_${safeLang}_all_formats.zip`);
      }
      setNotice(`Downloaded ${lang} translation as ${format.toUpperCase()}.`);
    } catch (err) {
      setError(formatAppError(err, `Unable to export translated ${format.toUpperCase()}.`));
    } finally {
      setExportingAction(null);
    }
  };

  const handleDownloadAllLanguagesZip = async () => {
    if (translatedEntries.length === 0) return;
    setExportingAction('all_zip');
    setOpenFormatMenuKey(null);
    setError(null);
    const docTitle = sourceName || 'Document';
    const base = docTitle.replace(/\.[^.]+$/, '') || 'document';
    try {
      const zipBlob = await generateTranslatedAllFormatsZip(
        translatedEntries.map(({ lang, text }) => ({
          documentName: docTitle,
          sourceLanguage,
          targetLanguage: lang,
          tone,
          originalText: sourceText,
          translatedText: text,
        })),
      );
      triggerBlobDownload(zipBlob, `${base}_all_languages_all_formats.zip`);
      setNotice(
        `Downloaded ${translatedEntries.length} languages in PDF & all 8 formats (.zip).`,
      );
    } catch (err) {
      setError(formatAppError(err, 'Unable to create all-languages bundle.'));
    } finally {
      setExportingAction(null);
    }
  };

  const handleCopy = async (lang: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLang(lang);
      setTimeout(() => setCopiedLang((prev) => (prev === lang ? null : prev)), 1600);
    } catch {
      setError('Clipboard access was blocked by your browser.');
    }
  };

  const translatedEntries = useMemo(
    () =>
      selectedLanguages
        .filter((lang) => Boolean(translations[lang]))
        .map((lang) => ({ lang, text: translations[lang] })),
    [selectedLanguages, translations],
  );

  const visibleOutputLang =
    translations[activeOutputLang] ? activeOutputLang : translatedEntries[0]?.lang || selectedLanguages[0];

  const renderTranslationActions = (lang: string, text: string, menuScope: string) => {
    const menuKey = `${menuScope}:${lang}`;
    const isMenuOpen = openFormatMenuKey === menuKey;
    const isBusyPdf = exportingAction === `pdf:${lang}`;
    const isBusyAny = exportingAction !== null && exportingAction.endsWith(`:${lang}`);

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleCopy(lang, text)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          {copiedLang === lang ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          <span>{copiedLang === lang ? 'Copied' : 'Copy'}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleSaveTranslation(lang, text)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          {savedLang === lang ? <Check className="w-3 h-3 text-emerald-600" /> : <Save className="w-3 h-3" />}
          <span>{savedLang === lang ? 'Saved' : 'Save'}</span>
        </button>
        <button
          type="button"
          disabled={Boolean(exportingAction)}
          onClick={() => void handleDownloadFormat(lang, text, 'pdf')}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
        >
          {isBusyPdf ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : (
            <Download className="w-3 h-3" />
          )}
          <span>PDF</span>
        </button>

        <div className="relative" data-format-menu="true">
          <button
            type="button"
            disabled={Boolean(exportingAction)}
            onClick={() => setOpenFormatMenuKey((prev) => (prev === menuKey ? null : menuKey))}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {isBusyAny && !isBusyPdf ? (
              <RefreshCw className="w-3 h-3 animate-spin text-[#2563EB]" />
            ) : (
              <FileText className="w-3 h-3 text-[#2563EB]" />
            )}
            <span>All Formats</span>
            <ChevronDown className="w-3 h-3" />
          </button>

          {isMenuOpen && (
            <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-56 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-lg z-30 py-1.5">
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400">
                Download {lang} As
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'pdf')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>PDF Document (.pdf)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'docx')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-blue-500" />
                <span>Word Document (.docx)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'txt')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-slate-500" />
                <span>Plain Text (.txt)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'md')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-slate-500" />
                <span>Markdown (.md)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'html')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-indigo-500" />
                <span>Web Page (.html)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'rtf')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-amber-600" />
                <span>Rich Text (.rtf)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'csv')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>Bilingual Lines (.csv)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'json')}
                className="w-full px-3 py-1.5 text-left text-xs flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-100 cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5 text-violet-600" />
                <span>Structured Data (.json)</span>
              </button>
              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
              <button
                type="button"
                onClick={() => void handleDownloadFormat(lang, text, 'zip')}
                className="w-full px-3 py-1.5 text-left text-xs font-semibold flex items-center gap-2 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-[#2563EB] dark:text-[#60A5FA] cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>All 8 Formats Bundle (.zip)</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Configuration & Multi-Language Selector */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
              <Languages className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                  Document Translator
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                  <FlaskConical className="w-3 h-3" />
                  <span>Beta</span>
                </span>
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Translate documents, PDFs, screenshots, or pasted text into any language—including Hinglish, Indian regional languages, and global languages—and download as PDF or any format.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedDocId('');
                setSourceName('Sample_Project_Update.txt');
                setSourceText(SAMPLE_TRANSLATE_TEXT);
                setSourceImage(null);
                setSourceTouched(true);
                setTranslations({});
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-[#2563EB] dark:text-[#60A5FA] hover:bg-blue-50/70 dark:hover:bg-blue-950/30 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Load Sample</span>
            </button>

            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#111827] dark:text-slate-200 hover:border-[#2563EB] cursor-pointer">
              {readingFile ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-[#2563EB]" />
              )}
              <span>{readingFile ? 'Reading...' : 'Upload File / Image'}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept={EXTRA_TEXT_INPUT_ACCEPT}
                onChange={(e) => void handleFileUpload(e.target.files)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={translating || (!sourceText.trim() && !sourceImage) || selectedLanguages.length === 0}
              onClick={() => void handleTranslateAllSelected()}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              {translating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Translating ({translatingLangs.length})...</span>
                </>
              ) : (
                <>
                  <Languages className="w-4 h-4" />
                  <span>
                    {selectedLanguages.length === 1
                      ? `Translate to ${selectedLanguages[0]}`
                      : `Translate (${selectedLanguages.length} Languages)`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Document Picker + Source Hint + Tone */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
              Source Document
            </label>
            <select
              value={selectedDocId}
              onChange={(e) => handleSelectLibraryDoc(e.target.value)}
              aria-label="Choose document from library"
              className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
            >
              <option value="">
                {documents.length > 0 ? 'Custom / Uploaded / Pasted Text' : 'Paste or Upload File Below'}
              </option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.fileExt.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
              Source Language
            </label>
            <select
              value={sourceLanguage}
              onChange={(e) => setSourceLanguage(e.target.value)}
              aria-label="Source language"
              className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
            >
              {SOURCE_LANGUAGE_HINTS.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
              Translation Style
            </label>
            <select
              value={tone}
              onChange={(e) => setTone(e.target.value as (typeof TONE_OPTIONS)[number])}
              aria-label="Translation style"
              className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
            >
              {TONE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Multi-Language Target Selector */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-[#111827] dark:text-white">
                Target Languages (Select 1 or up to {MAX_MULTI_TARGET_LANGUAGES})
              </span>
              <span className="text-[11px] text-[#64748B] dark:text-slate-400 block">
                Includes Hinglish (Hindi in Roman script), Indian languages, global languages, or type any custom language.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAllLanguages((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline self-start sm:self-auto cursor-pointer"
            >
              <span>{showAllLanguages ? 'Hide All Languages' : `Browse All ${ALL_LANGUAGES.length}+ Languages`}</span>
              {showAllLanguages ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Active Selected Languages */}
          <div className="flex flex-wrap items-center gap-2">
            {selectedLanguages.map((lang) => {
              const isActive = true;
              return (
                <span
                  key={lang}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                    isActive
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-white dark:bg-slate-800 text-[#111827] dark:text-slate-100'
                  }`}
                >
                  <span>{lang}</span>
                  {selectedLanguages.length > 1 && (
                    <button
                      type="button"
                      onClick={() => toggleTargetLanguage(lang)}
                      aria-label={`Remove ${lang}`}
                      className="hover:text-blue-200 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              );
            })}
          </div>

          {/* Quick Toggle Bar + Custom Language Input */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {[
              'Hinglish',
              'Hindi',
              'English',
              'Marathi',
              'Tamil',
              'Telugu',
              'Bengali',
              'Gujarati',
              'Punjabi',
              'Urdu',
              'Spanish',
              'French',
              'German',
              'Arabic',
              'Japanese',
            ].map((lang) => {
              const checked = selectedLanguages.includes(lang);
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => toggleTargetLanguage(lang)}
                  className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                    checked
                      ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#64748B] dark:text-slate-300 hover:border-slate-400'
                  }`}
                >
                  {checked ? `✓ ${lang}` : `+ ${lang}`}
                </button>
              );
            })}

            <form onSubmit={handleAddCustomLanguage} className="inline-flex items-center gap-1 ml-auto">
              <input
                type="text"
                value={customLanguageInput}
                onChange={(e) => setCustomLanguageInput(e.target.value)}
                placeholder="Any other language..."
                aria-label="Add custom language"
                className="px-2.5 py-1 text-xs w-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
              <button
                type="submit"
                disabled={!customLanguageInput.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white hover:border-[#2563EB] disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
              </button>
            </form>
          </div>

          {/* Expandable Full Language Catalog */}
          {showAllLanguages && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="relative max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={languageSearch}
                  onChange={(e) => setLanguageSearch(e.target.value)}
                  placeholder="Search 45+ languages (e.g. Hinglish, Kannada, Korean)..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 max-h-60 overflow-y-auto pr-1">
                {filteredLanguageCatalog.map((item) => {
                  const active = selectedLanguages.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleTargetLanguage(item.id)}
                      className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-[#60A5FA]'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <span className="text-xs font-semibold block truncate">{item.label}</span>
                      {item.nativeHint && (
                        <span className="text-[10px] text-[#64748B] dark:text-slate-400 block truncate">
                          {item.nativeHint}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && !error && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Side-by-Side Source & Translated Output */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Original Source Card */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFileUpload(e.dataTransfer.files);
          }}
          className={`bg-white dark:bg-[#111827] border rounded-2xl overflow-hidden flex flex-col transition-colors ${
            dragging
              ? 'border-[#2563EB] bg-blue-50/40 dark:bg-blue-950/20'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                Original Content · {sourceName}
              </h2>
              <p className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                {sourceText
                  ? `${sourceText.length.toLocaleString()} chars`
                  : sourceImage
                    ? 'Image / Screenshot attached for OCR translation'
                    : 'Drop a file or paste text / screenshot'}
              </p>
            </div>
            {(sourceText || sourceImage) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDocId('');
                  setSourceName('Document');
                  setSourceText('');
                  setSourceImage(null);
                  setSourceTouched(true);
                  setTranslations({});
                }}
                title="Clear source text"
                aria-label="Clear source text"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="p-4 flex-1 flex flex-col">
            <textarea
              rows={15}
              value={sourceText}
              onPaste={handleTextareaPaste}
              onChange={(e) => {
                setSelectedDocId('');
                setSourceText(e.target.value);
                if (!sourceTouched) setSourceName('Pasted Text');
                setSourceTouched(true);
              }}
              placeholder="Paste text here, paste a screenshot (Ctrl+V), drop a PDF/DOCX/image file, or choose a document from your Library above..."
              className="w-full flex-1 p-3 text-xs sm:text-sm leading-relaxed rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>
        </div>

        {/* Translated Outputs Card */}
        <div
          ref={outputPanelRef}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col"
        >
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedLanguages.map((lang) => {
                const hasResult = Boolean(translations[lang]);
                const isSelected = visibleOutputLang === lang && !viewAllOutputs;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      setViewAllOutputs(false);
                      setActiveOutputLang(lang);
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                      isSelected
                        ? 'border-[#2563EB] bg-[#2563EB] text-white'
                        : hasResult
                          ? 'border-slate-200 dark:border-slate-700 text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
                          : 'border-slate-200 dark:border-slate-800 text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    {lang}
                  </button>
                );
              })}

              {translatedEntries.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setViewAllOutputs((v) => !v)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                      viewAllOutputs
                        ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-[#60A5FA]'
                        : 'border-slate-200 dark:border-slate-700 text-[#64748B] dark:text-slate-300'
                    }`}
                  >
                    View All ({translatedEntries.length})
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(exportingAction)}
                    onClick={() => void handleDownloadAllLanguagesZip()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-[#2563EB]/40 bg-blue-50/70 dark:bg-blue-950/30 text-[#2563EB] dark:text-[#60A5FA] hover:bg-blue-100/70 disabled:opacity-50 cursor-pointer"
                  >
                    {exportingAction === 'all_zip' ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <Archive className="w-3 h-3" />
                    )}
                    <span>All Languages (.zip)</span>
                  </button>
                </>
              )}
            </div>

            {!viewAllOutputs && visibleOutputLang && translations[visibleOutputLang] && (
              renderTranslationActions(visibleOutputLang, translations[visibleOutputLang], 'header')
            )}
          </div>

          <div className="p-5 flex-1 overflow-y-auto max-h-[540px] space-y-6">
            {translating && translatedEntries.length === 0 ? (
              <div className="py-16 text-center space-y-3">
                <RefreshCw className="w-7 h-7 text-[#2563EB] animate-spin mx-auto" />
                <p className="text-sm font-medium text-[#111827] dark:text-white">
                  Translating into {translatingLangs.join(', ')}...
                </p>
              </div>
            ) : viewAllOutputs && translatedEntries.length > 1 ? (
              translatedEntries.map(({ lang, text }) => (
                <div
                  key={lang}
                  className="rounded-xl border border-slate-200 dark:border-slate-800"
                >
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/70 rounded-t-xl border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#111827] dark:text-white">
                      {lang}
                    </span>
                    {renderTranslationActions(lang, text, 'card')}
                  </div>
                  <div className="p-4 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap text-[#111827] dark:text-slate-100">
                    {text}
                  </div>
                </div>
              ))
            ) : visibleOutputLang && translations[visibleOutputLang] ? (
              <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap text-[#111827] dark:text-slate-100">
                {translations[visibleOutputLang]}
              </div>
            ) : (
              <div className="py-14 text-center space-y-2">
                <Languages className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-medium text-[#111827] dark:text-white">
                  Ready to translate
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 max-w-sm mx-auto">
                  Select one or more target languages (including Hinglish, Hindi, or any global language) and click Translate.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
