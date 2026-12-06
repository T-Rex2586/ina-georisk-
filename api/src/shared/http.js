const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=60'
};

function jsonBody(payload, status = 200, headers = {}) {
  return {
    status,
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(payload)
  };
}

function ok(data, meta = {}) {
  return jsonBody({
    data,
    updatedAt: new Date().toISOString(),
    ...meta
  });
}

function fail(message, status = 500) {
  return jsonBody({ error: message || 'Terjadi kesalahan pada server' }, status, {
    'Cache-Control': 'no-store'
  });
}

module.exports = { ok, fail, jsonBody };
