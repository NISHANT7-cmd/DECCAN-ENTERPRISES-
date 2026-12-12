import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { initSchema, UPLOADS_DIR } from './src/server/db.ts';
import { seedInitialData } from './src/server/seed.ts';
import publicRoutes from './src/server/routes/public.ts';
import authRoutes from './src/server/routes/auth.ts';
import crmRoutes from './src/server/routes/crm.ts';
import catalogInventoryRoutes from './src/server/routes/catalogInventory.ts';
import salesSystemRoutes from './src/server/routes/salesSystem.ts';

// Initialize normalized relational SQLite database & idempotent seed
initSchema();
seedInitialData();

const app = express();
const PORT = Number(process.env['PORT'] ?? 3000);

app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Serve uploaded product/brand images safely
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    fallthrough: false,
    dotfiles: 'deny',
  }),
);

// API Routes
app.use('/api/public', publicRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', crmRoutes);
app.use('/api/admin', catalogInventoryRoutes);
app.use('/api/admin', salesSystemRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// JSON error handler for malformed JSON or unmatched API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

async function startServer(): Promise<void> {
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DECCAN ENTERPRISES server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
