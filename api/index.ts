import type { IncomingMessage, ServerResponse } from 'node:http';
import { createExpressServer } from '../.build/server.mjs';

function normalizeVercelRewriteUrl(req: IncomingMessage & { url?: string }) {
  const rawUrl = String(req.url || '/');
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const orig = parsed.searchParams.get('__orig');
    if (orig) {
      parsed.searchParams.delete('__orig');
      const [rawOrigPath, rawOrigQuery] = orig.split('?');
      let cleanPath = rawOrigPath.startsWith('/') ? rawOrigPath : `/${rawOrigPath}`;
      cleanPath = cleanPath.replace(/\/{2,}/g, '/');
      if (cleanPath.startsWith('/api/') && cleanPath.length > 5) {
        cleanPath = cleanPath.replace(/\/+$/, '');
      }
      if (rawOrigQuery) {
        const embedded = new URLSearchParams(rawOrigQuery);
        embedded.forEach((v, k) => {
          if (!parsed.searchParams.has(k)) parsed.searchParams.append(k, v);
        });
      }
      const qs = parsed.searchParams.toString();
      req.url = qs ? `${cleanPath}?${qs}` : cleanPath;
      return;
    }
    let normPath = parsed.pathname.replace(/\/{2,}/g, '/');
    if (normPath.startsWith('/api/') && normPath.length > 5) {
      normPath = normPath.replace(/\/+$/, '');
    }
    const qs = parsed.searchParams.toString();
    req.url = qs ? `${normPath}?${qs}` : normPath;
  } catch {
    // Keep original req.url if parsing fails
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  normalizeVercelRewriteUrl(req);
  const { app } = await createExpressServer();
  return app(req as any, res as any);
}
