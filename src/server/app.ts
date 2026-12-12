import 'dotenv/config';
import express, { type Express } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, initSchema, UPLOADS_DIR } from './db.ts';
import { seedInitialData } from './seed.ts';
import publicRoutes from './routes/public.ts';
import authRoutes from './routes/auth.ts';
import crmRoutes from './routes/crm.ts';
import catalogInventoryRoutes from './routes/catalogInventory.ts';
import salesSystemRoutes from './routes/salesSystem.ts';

let initialized = false;
function ensureInitialized(): void {
  if (initialized) return;
  initSchema();
  seedInitialData();
  initialized = true;
}

export function createApiApp(): Express {
  ensureInitialized();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Serve uploaded product/brand images safely (disk first, SQLite fallback for serverless)
  app.get('/uploads/:filename', (req, res) => {
    const rawName = String(req.params['filename'] ?? '');
    const safeName = path.basename(rawName);
    if (!safeName || safeName !== rawName || safeName.startsWith('.')) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }

    const resolved = path.resolve(UPLOADS_DIR, safeName);
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      res.sendFile(resolved);
      return;
    }

    const row = db
      .prepare(`SELECT mime_type, data_base64 FROM uploaded_files WHERE filename = ?`)
      .get(safeName) as { mime_type: string; data_base64: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    const buf = Buffer.from(row.data_base64, 'base64');
    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  });

  // API Routes
  app.use('/api/public', publicRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', crmRoutes);
  app.use('/api/admin', catalogInventoryRoutes);
  app.use('/api/admin', salesSystemRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', vercel: Boolean(process.env['VERCEL']) });
  });

  // JSON error handler for unmatched API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return app;
}
