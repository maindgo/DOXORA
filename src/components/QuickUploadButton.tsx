import React, { useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatAppError } from '../lib/appErrors';
import { UNIVERSAL_FILE_INPUT_ACCEPT, uploadDocumentFast } from '../lib/fastUpload';

interface QuickUploadButtonProps {
  label?: string;
  uploadingLabel?: string;
  folderId?: string;
  className?: string;
  disabled?: boolean;
  onExtracted?: (
    docId: string,
    meta: { name: string; extractedText: string; downloadUrl?: string; fileExt?: string },
  ) => void;
  onUploaded?: (docId: string, meta: { name: string; extractedText: string; elapsedMs: number }) => void;
  onError?: (message: string) => void;
}

export function QuickUploadButton({
  label = 'Upload File',
  uploadingLabel = 'Uploading...',
  folderId = '',
  className = '',
  disabled = false,
  onExtracted,
  onUploaded,
  onError,
}: QuickUploadButtonProps) {
  const { firebaseUser, isGuest, profile, addDocumentRecord, logActivity } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setUploading(true);
    try {
      const result = await uploadDocumentFast({
        file,
        firebaseUser,
        isGuest,
        profile,
        folderId,
        addDocumentRecord,
        logActivity,
        onExtracted: onExtracted
          ? (rec) =>
              onExtracted(rec.id, {
                name: rec.name,
                extractedText: rec.extractedText,
                downloadUrl: rec.downloadUrl,
                fileExt: rec.fileExt,
              })
          : undefined,
      });
      onUploaded?.(result.record.id, {
        name: result.record.name,
        extractedText: result.record.extractedText,
        elapsedMs: result.elapsedMs,
      });
    } catch (err) {
      onError?.(formatAppError(err, 'Upload failed.'));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={UNIVERSAL_FILE_INPUT_ACCEPT}
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />
      <button
        type="button"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
        className={
          className ||
          'inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white hover:border-[#2563EB] hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap'
        }
      >
        {uploading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Upload className="w-4 h-4" />
        )}
        <span>{uploading ? uploadingLabel : label}</span>
      </button>
    </>
  );
}
