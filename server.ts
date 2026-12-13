import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createApiApp, ensureInitialized } from './src/server/app.ts';
import { isMongoMode } from './src/server/store.ts';

const app = createApiApp();
const PORT = Number(process.env['PORT'] ?? 3000);

async function startServer(): Promise<void> {
  try {
    await ensureInitialized();
    console.log(`DECCAN ENTERPRISES store initialized (${isMongoMode() ? 'MongoDB Atlas' : 'Local fallback'})`);
  } catch (err) {
    console.error('Database initialization warning on startup (will retry on incoming request):', err);
  }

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
