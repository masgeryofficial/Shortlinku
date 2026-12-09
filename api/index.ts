import type { IncomingMessage, ServerResponse } from 'node:http';
import { createExpressServer } from '../server.ts';

function normalizeVercelRewriteUrl(req: IncomingMessage & { url?: string }) {
  const rawUrl = String(req.url || '/');
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const orig = parsed.searchParams.get('__orig');
    if (orig) {
      parsed.searchParams.delete('__orig');
      const cleanPath = orig.startsWith('/') ? orig : `/${orig}`;
      const qs = parsed.searchParams.toString();
      req.url = qs ? `${cleanPath}?${qs}` : cleanPath;
    }
  } catch {
    // Keep original req.url if parsing fails
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  normalizeVercelRewriteUrl(req);
  const { app } = await createExpressServer();
  return app(req as any, res as any);
}
