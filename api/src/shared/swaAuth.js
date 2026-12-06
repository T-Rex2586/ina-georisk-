const HEADER = 'x-ms-client-principal';

function decodePrincipal(request) {
  const raw = request?.headers?.get?.(HEADER);
  if (!raw) return null;

  try {
    return JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function roleCheckRequired() {
  const flag = String(process.env.SWA_ROLE_CHECK || '').toLowerCase();
  if (['off', 'false', '0', 'no'].includes(flag)) return false;
  if (['on', 'true', '1', 'yes'].includes(flag)) return true;

  return Boolean(
    process.env.WEBSITE_SITE_NAME ||
      process.env.WEBSITE_INSTANCE_ID ||
      String(process.env.AZURE_FUNCTIONS_ENVIRONMENT || '').toLowerCase() === 'production'
  );
}

function authorize(request, roles) {
  const required = Array.isArray(roles) ? roles : [roles];
  const principal = decodePrincipal(request);

  // Local `func start` has no SWA principal header. Production always has
  // WEBSITE_SITE_NAME, so the check stays fail-closed there.
  if (!roleCheckRequired()) {
    return { ok: true, principal, bypassed: true };
  }

  if (!principal) {
    return {
      ok: false,
      status: 401,
      error: 'Autentikasi diperlukan. Masuk lewat Azure Static Web Apps.'
    };
  }

  const userRoles = Array.isArray(principal.userRoles) ? principal.userRoles : [];
  if (!required.some((role) => userRoles.includes(role))) {
    return {
      ok: false,
      status: 403,
      error: `Akses ditolak. Role ${required.join(' / ')} diperlukan.`
    };
  }

  return { ok: true, principal, bypassed: false };
}

module.exports = { authorize, decodePrincipal, roleCheckRequired };
