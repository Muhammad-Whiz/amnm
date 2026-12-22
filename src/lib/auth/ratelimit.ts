// ─── In-memory sliding-window rate limiter (login lockout, API throttling) ───
// Local memory cache per platform policy; per-instance on serverless.

type Bucket = { hits: number[]; lockedUntil?: number };

const globalForRl = globalThis as unknown as {
  amnmRateBuckets: Map<string, Bucket> | undefined;
};

const buckets: Map<string, Bucket> =
  globalForRl.amnmRateBuckets ?? new Map();
globalForRl.amnmRateBuckets = buckets;

/**
 * Returns { ok } or { retryAfterSec }.
 * Example: check("login:ali", 5, 60_000, 5*60_000)
 * → max 5 attempts / 60s, locked 5 minutes after exceeding.
 */
export function rateLimit(
  key: string,
  maxHits: number,
  windowMs: number,
  lockoutMs = 0
): { ok: boolean; retryAfterSec: number; remaining: number } {
  const now = Date.now();
  const b = buckets.get(key) ?? { hits: [] };

  if (b.lockedUntil && b.lockedUntil > now) {
    return {
      ok: false,
      retryAfterSec: Math.ceil((b.lockedUntil - now) / 1000),
      remaining: 0,
    };
  }

  b.hits = b.hits.filter((t) => now - t < windowMs);

  if (b.hits.length >= maxHits) {
    if (lockoutMs > 0) b.lockedUntil = now + lockoutMs;
    return {
      ok: false,
      retryAfterSec: Math.ceil((lockoutMs || windowMs) / 1000),
      remaining: 0,
    };
  }

  b.hits.push(now);
  buckets.set(key, b);
  return { ok: true, retryAfterSec: 0, remaining: maxHits - b.hits.length };
}

export function clearRateLimit(key: string) {
  buckets.delete(key);
}
