import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Constant-time comparison (hashing first makes the lengths equal). */
export function keyMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || !given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

export function extractKey(req: Pick<Request, 'headers'>): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  const header = req.headers['x-api-key'];
  return typeof header === 'string' ? header.trim() : undefined;
}

export function requireApiKey(expected: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (keyMatches(extractKey(req), expected)) return next();
    res.status(401).json({ error: 'Unauthorized: send your SIRI_API_KEY as "Authorization: Bearer <key>" or "X-API-Key".' });
  };
}
