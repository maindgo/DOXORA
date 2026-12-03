import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import {
  fetchPlatformConfigFromFirestore,
  getFirebaseConfig,
  issueGuestToken,
} from './server/lib/firebaseAuth.ts';
import { isGeminiConfigured } from './server/lib/geminiClient.ts';
import { adminRouter } from './server/routes/adminRoutes.ts';
import { aiRouter } from './server/routes/aiRoutes.ts';
import { documentRouter } from './server/routes/documentRoutes.ts';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '20mb' }));

app.get('/api/health', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const fb = getFirebaseConfig();
  const platform = await fetchPlatformConfigFromFirestore(true);
  res.json({
    ok: true,
    geminiConfigured: isGeminiConfigured(),
    firebaseConfigured: Boolean(fb?.projectId),
    maintenanceMode: platform.maintenanceMode,
  });
});

app.get('/api/platform-status', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const platform = await fetchPlatformConfigFromFirestore(true);
  res.json(platform);
});

const handleGuestIssue = async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  // Never block Guest token issuance on an external Firestore round-trip;
  // use cached config or a 400ms fast race so cold starts respond immediately.
  const platform = await Promise.race([
    fetchPlatformConfigFromFirestore(false),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 400)),
  ]);
  if (platform?.maintenanceMode) {
    res.status(503).json({
      error: 'DOXORA is currently undergoing scheduled maintenance. Please try again later.',
      code: 'MAINTENANCE_MODE',
    });
    return;
  }
  res.json(issueGuestToken());
};

app.post('/api/auth/guest', handleGuestIssue);
app.get('/api/auth/guest', handleGuestIssue);

app.use('/api/documents', documentRouter);
app.use('/api/ai', aiRouter);
app.use('/api/admin', adminRouter);

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(
        express.static(distPath, {
          setHeaders(res, filePath) {
            if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            }
          },
        }),
      );
      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/assets/') || /\.(js|mjs|css|map|png|webp|ico|svg)$/i.test(req.path)) {
          res.status(404).end();
          return;
        }
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DOXORA AI server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DOXORA AI server:', err);
  process.exit(1);
});
