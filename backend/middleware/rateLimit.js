/**
 * Create a lightweight in-memory rate limiter middleware.
 * Suitable for single-instance MVP auth protection.
 */
export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 30, message = "Too many requests. Please try again later." } = {}) {
  const hits = new Map();

  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const entry = hits.get(key);

    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= max) {
      const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message,
      });
    }

    entry.count += 1;
    return next();
  };
}
