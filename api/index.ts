import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp, ensureInitialized } from '../src/server/app.ts';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (!cachedApp) {
      cachedApp = createApiApp();
    }
    await ensureInitialized();
    return cachedApp(req as never, res as never);
  } catch (err) {
    console.error('Vercel serverless handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Internal server error',
        }),
      );
    }
  }
}
