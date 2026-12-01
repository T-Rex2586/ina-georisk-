export function json(status, body) {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(body)
  };
}

export function ok(body) {
  return json(200, body);
}

export function badRequest(message) {
  return json(400, { error: message });
}

export function serverError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return json(500, {
    error: 'Internal server error',
    detail: message
  });
}

export function getQuery(request, name) {
  const url = new URL(request.url);
  return url.searchParams.get(name) || undefined;
}

export function toDateString(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export function toIsoString(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
