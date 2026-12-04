const buckets = new Map();

function checkRateLimit(key, limit, windowMs) {
  const now = Date.now();
  const entry = buckets.get(key);

  if (!entry || now - entry.start >= windowMs) {
    buckets.set(key, { start: now, count: 1 });
    return { ok: true, remaining: Math.max(0, limit - 1) };
  }

  entry.count += 1;
  if (entry.count > limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterMs: entry.start + windowMs - now
    };
  }

  return { ok: true, remaining: Math.max(0, limit - entry.count) };
}

module.exports = { checkRateLimit };
