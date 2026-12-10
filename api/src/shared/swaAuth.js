const HEADER = 'x-ms-client-principal';
const { getSession } = require('./authToken');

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

  // Custom register/login session cookie.
  const session = getSession(request);
  if (session) {
    const userRoles = Array.isArray(session.roles) ? session.roles : [];
    if (!required.some((role) => userRoles.includes(role))) {
      return {
        ok: false,
        status: 403,
        error: `Akses ditolak. Role ${required.join(' / ')} diperlukan.`
      };
    }
    return {
      ok: true,
      principal: { userDetails: session.sub, userRoles },
      source: 'session',
      bypassed: false
    };
  }

  // Existing SWA/Entra ID principal, kept as a fallback.
  const principal = decodePrincipal(request);
  if (principal) {
    const userRoles = Array.isArray(principal.userRoles) ? principal.userRoles : [];
    if (!required.some((role) => userRoles.includes(role))) {
      return {
        ok: false,
        status: 403,
        error: `Akses ditolak. Role ${required.join(' / ')} diperlukan.`
      };
    }
    return { ok: true, principal, source: 'swa', bypassed: false };
  }

  // Explicit local bypass only. Never enable this in Azure App Settings.
  if (!roleCheckRequired()) {
    return { ok: true, principal: null, source: 'local-bypass', bypassed: true };
  }

  return {
    ok: false,
    status: 401,
    error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.'
  };
}

module.exports = { authorize, decodePrincipal, roleCheckRequired };
