const store = new Map();

function cacheTtlMs() {
  const seconds = Number(process.env.CACHE_TTL_SECONDS || 600);
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 600;
  return safe * 1000;
}

function getCached(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.storedAt > cacheTtlMs()) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  store.set(key, { storedAt: Date.now(), value });
  return value;
}

async function withCache(key, producer) {
  const cached = getCached(key);
  if (cached !== null && cached !== undefined) return cached;
  const value = await producer();
  return setCached(key, value);
}

module.exports = { getCached, setCached, withCache, cacheTtlMs };
