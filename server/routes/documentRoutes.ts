import { Router, type Response } from 'express';
import multer from 'multer';
import {
  extractDocumentContent,
  getExtensionFromFilenameOrMime,
  isValidMimeForExt,
  MAX_UPLOAD_BYTES,
} from '../lib/extractDocument.ts';
import {
  getFirebaseConfig,
  requireFirebaseAuth,
  type AuthenticatedRequest,
} from '../lib/firebaseAuth.ts';
import { formatGeminiError } from '../lib/geminiClient.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export const documentRouter = Router();

documentRouter.get(
  '/pdf-preview-proxy',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Valid storage URL is required.' });
      return;
    }

    const fbCfg = getFirebaseConfig();
    if (!fbCfg?.storageBucket) {
      res.status(503).json({ error: 'Storage preview proxy is not configured.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid preview URL.' });
      return;
    }

    if (parsed.protocol !== 'https:' || parsed.hostname !== 'firebasestorage.googleapis.com') {
      res.status(403).json({ error: 'Preview proxy only permits Firebase Storage URLs.' });
      return;
    }

    const expectedPrefix = `/v0/b/${encodeURIComponent(fbCfg.storageBucket)}/o/`;
    if (!parsed.pathname.startsWith(expectedPrefix)) {
      res.status(403).json({ error: 'Storage bucket mismatch.' });
      return;
    }

    const objectEncoded = parsed.pathname.slice(expectedPrefix.length);
    const decodedObjectPath = decodeURIComponent(objectEncoded);
    const uid = req.authUser?.uid || '';
    if (!uid || !decodedObjectPath.startsWith(`users/${uid}/`)) {
      res.status(403).json({ error: 'Access denied for this document preview.' });
      return;
    }

    const forwardHeaders: Record<string, string> = {};
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && /^bytes=\d+-\d*$/.test(rangeHeader.trim())) {
      forwardHeaders.Range = rangeHeader.trim();
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        method: 'GET',
        headers: forwardHeaders,
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).json({ error: 'Unable to stream PDF preview.' });
        return;
      }

      const contentLength = Number(upstream.headers.get('content-length') || '0');
      if (contentLength > 26 * 1024 * 1024) {
        res.status(413).json({ error: 'PDF exceeds preview streaming limit.' });
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/pdf');
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLength > 0) res.setHeader('Content-Length', String(contentLength));
      res.setHeader('Cache-Control', 'private, max-age=300');

      const arrBuf = await upstream.arrayBuffer();
      res.send(Buffer.from(arrBuf));
    } catch {
      res.status(502).json({ error: 'Failed to stream PDF preview.' });
    }
  },
);

documentRouter.post(
  '/extract',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response) => {
    upload.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'File exceeds the 25 MB upload limit.' });
          return;
        }
        res.status(400).json({ error: 'Unable to process uploaded file.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No file provided.' });
        return;
      }

      const ext = getExtensionFromFilenameOrMime(file.originalname, file.mimetype);
      if (!ext || !isValidMimeForExt(ext, file.mimetype)) {
        res.status(400).json({
          error: 'Unsupported file type. Upload PDF, DOCX, TXT, CSV, XLSX, XLS, PNG, JPG, or WEBP files.',
        });
        return;
      }

      try {
        const result = await extractDocumentContent(file.buffer, file.originalname, file.mimetype);
        res.json({
          ...result,
          mimeType: file.mimetype,
          sizeBytes: file.size,
        });
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    });
  },
);
