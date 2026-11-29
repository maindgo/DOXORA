import { Router, type Response } from 'express';
import multer from 'multer';
import {
  extractDocumentContent,
  getExtensionFromFilename,
  isValidMimeForExt,
  MAX_UPLOAD_BYTES,
} from '../lib/extractDocument.ts';
import { requireFirebaseAuth, type AuthenticatedRequest } from '../lib/firebaseAuth.ts';
import { formatGeminiError } from '../lib/geminiClient.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export const documentRouter = Router();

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

      const ext = getExtensionFromFilename(file.originalname);
      if (!ext || !isValidMimeForExt(ext, file.mimetype)) {
        res.status(400).json({
          error: 'Unsupported file type. Upload PDF, DOCX, TXT, PNG, JPG, or WEBP files.',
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
