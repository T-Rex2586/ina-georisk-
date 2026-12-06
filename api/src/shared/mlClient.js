const { withCache } = require('./cache');

const DEFAULT_ML_BASE_URL = 'https://georisk-province-func.azurewebsites.net';
const BASE_URL = String(process.env.ML_API_BASE_URL || DEFAULT_ML_BASE_URL).replace(/\/+$/, '');
const FUNCTION_KEY = String(process.env.ML_FUNCTION_KEY || '');
const TIMEOUT_MS = Math.max(5000, Number(process.env.ML_TIMEOUT_MS || 30000));

async function fetchMl(path) {
  if (!BASE_URL) {
    throw new Error('ML_API_BASE_URL belum diset');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const suffix = detail ? `: ${detail.slice(0, 180)}` : '';
      throw new Error(`ML HTTP ${response.status}${suffix}`);
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMlCached(path) {
  return withCache(`ml:${path}`, () => fetchMl(path));
}

async function postMl(path, body) {
  if (!BASE_URL) {
    throw new Error('ML_API_BASE_URL belum diset');
  }
  if (!FUNCTION_KEY) {
    throw new Error('ML_FUNCTION_KEY belum diset');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-functions-key': FUNCTION_KEY
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const suffix = detail ? `: ${detail.slice(0, 180)}` : '';
      throw new Error(`ML HTTP ${response.status}${suffix}`);
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function mlConfigured() {
  return Boolean(BASE_URL);
}

module.exports = { fetchMl, fetchMlCached, postMl, mlConfigured };
