const RAW_BASE = import.meta.env.VITE_DATA_API_BASE_URL || '/api';

export const dataApiBase = RAW_BASE.replace(/\/+$/, '');

export async function fetchJson(path, { timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${dataApiBase}${path}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error(`API ${path} HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function postJson(path, body, { timeoutMs = 30000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${dataApiBase}${path}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      let detail = '';
      try {
        detail = await response.text();
      } catch (error) {
        detail = '';
      }
      const suffix = detail ? `: ${detail.slice(0, 200)}` : '';
      throw new Error(`API ${path} HTTP ${response.status}${suffix}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDataset(path, options) {
  const json = await fetchJson(path, options);
  const data = Array.isArray(json) ? json : json?.data;
  return {
    data: Array.isArray(data) ? data : [],
    meta: json && !Array.isArray(json) ? json : {}
  };
}
