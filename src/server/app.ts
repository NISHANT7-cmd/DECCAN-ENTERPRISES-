import 'dotenv/config';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { ensureStoreReady, isMongoMode, readUploadedFile } from './store.ts';
import { seedInitialData } from './seed.ts';
import publicRoutes from './routes/public.ts';
import authRoutes from './routes/auth.ts';
import crmRoutes from './routes/crm.ts';
import catalogInventoryRoutes from './routes/catalogInventory.ts';
import salesSystemRoutes from './routes/salesSystem.ts';

let initPromise: Promise<void> | null = null;

export async function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await ensureStoreReady();
      await seedInitialData();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Ensure MongoDB Atlas / local fallback and seed data are ready before serving requests
  app.use((req, res, next) => {
    if (req.path === '/api/health') {
      ensureInitialized()
        .then(() => next())
        .catch(() => next());
      return;
    }
    ensureInitialized()
      .then(() => next())
      .catch(next);
  });

  // Serve uploaded product/brand images safely (MongoDB Atlas GridFS or local fallback)
  app.get('/uploads/:filename', (req, res, next) => {
    const rawName = String(req.params['filename'] ?? '');
    const safeName = path.basename(rawName);
    if (!safeName || safeName !== rawName || safeName.startsWith('.')) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }

    readUploadedFile(safeName)
      .then((file) => {
        if (!file) {
          res.status(404).json({ error: 'File not found' });
          return;
        }
        res.setHeader('Content-Type', file.mimeType);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.send(file.buffer);
      })
      .catch(next);
  });

  // API Routes
  app.use('/api/public', publicRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', crmRoutes);
  app.use('/api/admin', catalogInventoryRoutes);
  app.use('/api/admin', salesSystemRoutes);

  app.get('/api/health', async (_req, res) => {
    try {
      await ensureInitialized();
      res.json({
        status: 'ok',
        storage: isMongoMode() ? 'mongodb-atlas' : 'local-fallback',
        vercel: Boolean(process.env['VERCEL']),
      });
    } catch (err) {
      res.status(503).json({
        status: 'degraded',
        storage: isMongoMode() ? 'mongodb-atlas' : 'local-fallback',
        error: err instanceof Error ? err.message : 'Database connection failed',
      });
    }
  });

  // JSON 404 handler for unmatched API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Express global error handler (handles rejected promises from async handlers)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    console.error(`API error on ${req.method} ${req.path}:`, err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
