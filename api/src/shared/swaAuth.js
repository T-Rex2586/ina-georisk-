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

  // Production and Azure deployments must fail closed. Local `func start`
  // opts out explicitly with SWA_ROLE_CHECK=off in local.settings.json.
  if (['off', 'false', '0', 'no'].includes(flag)) return false;
  return true;
}

function authorize(request, roles) {
  const required = Array.isArray(roles) ? roles : [roles];
  const principal = decodePrincipal(request);

  // Local `func start` has no SWA principal header. The bypass is explicit
  // and must never be enabled in Azure App Settings.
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
