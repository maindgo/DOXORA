import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import express, { type Express, type Request, type Response } from 'express';
import {
  fetchPlatformConfigFromFirestore,
  getFirebaseConfig,
  issueGuestToken,
} from './lib/firebaseAuth.ts';
import { isGeminiConfigured } from './lib/geminiClient.ts';
import { adminRouter } from './routes/adminRoutes.ts';
import { aiRouter } from './routes/aiRoutes.ts';
import { documentRouter } from './routes/documentRoutes.ts';

function normalizeRewrittenApiUrl(req: Request): void {
  const rawRoute = req.query?.__doxora_route;
  if (typeof rawRoute !== 'string' || !rawRoute.trim()) return;

  const cleanRoute = rawRoute.replace(/^\/+/, '');
  const idx = req.url.indexOf('?');
  const params = new URLSearchParams(idx >= 0 ? req.url.slice(idx + 1) : '');
  params.delete('__doxora_route');
  const remainingQuery = params.toString();
  req.url = `/api/${cleanRoute}${remainingQuery ? `?${remainingQuery}` : ''}`;
}

export function createApiApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    normalizeRewrittenApiUrl(req);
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

  app.get('/api/app-version', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const candidatePaths = [
      path.resolve(process.cwd(), 'dist', 'version.json'),
      path.resolve(process.cwd(), 'public', 'version.json'),
    ];
    for (const versionPath of candidatePaths) {
      if (!fs.existsSync(versionPath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(versionPath, 'utf-8')) as {
          buildId?: string;
          builtAt?: string;
        };
        if (parsed?.buildId) {
          res.json(parsed);
          return;
        }
      } catch {
        // fallback below
      }
    }
    const rawSha = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || '').trim();
    res.json({
      buildId: rawSha ? rawSha.slice(0, 12) : 'dev',
      builtAt: null,
    });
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

  return app;
}
