import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { getFirebaseConfig, issueGuestToken } from './server/lib/firebaseAuth.ts';
import { isGeminiConfigured } from './server/lib/geminiClient.ts';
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

app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  const fb = getFirebaseConfig();
  res.json({
    ok: true,
    geminiConfigured: isGeminiConfigured(),
    firebaseConfigured: Boolean(fb?.projectId),
  });
});

app.post('/api/auth/guest', (_req: Request, res: Response) => {
  res.json(issueGuestToken());
});

app.use('/api/documents', documentRouter);
app.use('/api/ai', aiRouter);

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
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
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
