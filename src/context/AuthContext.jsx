import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState
} from 'react';

const AuthContext = createContext(null);
const STORAGE_KEY = 'georisk_dashboard_session';

// Local development uses the demo accounts. Production builds default to
// Azure Static Web Apps auth so a forgotten VITE_AUTH_MODE cannot ship a demo
// login that is disconnected from the SWA session and API roles.
const DEFAULT_AUTH_MODE = import.meta.env.PROD ? 'swa' : 'demo';
const AUTH_MODE = String(import.meta.env.VITE_AUTH_MODE || DEFAULT_AUTH_MODE).toLowerCase();
const USE_SWA = AUTH_MODE === 'swa';

const DEMO_USER = String(import.meta.env.VITE_DASHBOARD_USER || 'pemerintah').toLowerCase();
const DEMO_ADMIN_USER = String(import.meta.env.VITE_DASHBOARD_ADMIN_USER || 'admin').toLowerCase();
const DEMO_PASSWORD = import.meta.env.VITE_DASHBOARD_PASSWORD || 'georisk2026';
const DEMO_ADMIN_PASSWORD = import.meta.env.VITE_DASHBOARD_ADMIN_PASSWORD || 'admin2026';

const DEMO_USERS = {
  [DEMO_USER]: {
    password: DEMO_PASSWORD,
    name: 'Akses Pemerintah',
    roles: ['pemerintah']
  },
  [DEMO_ADMIN_USER]: {
    password: DEMO_ADMIN_PASSWORD,
    name: 'Akses Admin',
    roles: ['admin', 'pemerintah']
  }
};

export function homePathForRoles(roles) {
  const list = Array.isArray(roles) ? roles : [];
  return list.includes('admin') ? '/admin' : '/dashboard';
}

function readSession() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const user = parsed?.user;
    if (!user) return null;
    return {
      ...user,
      roles:
        Array.isArray(user.roles) && user.roles.length > 0
          ? user.roles
          : ['pemerintah']
    };
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(USE_SWA ? null : readSession);
  const [loading, setLoading] = useState(USE_SWA);

  useEffect(() => {
    if (!USE_SWA) return undefined;

    let active = true;

    fetch('/.auth/me', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!active) return;
        const principal = payload?.clientPrincipal;
        if (principal) {
          const roles = Array.isArray(principal.userRoles) ? principal.userRoles : [];
          setUser({
            username: principal.userDetails || principal.userId || 'pengguna',
            name: principal.userDetails || principal.userId || 'Pengguna',
            roles,
            provider: principal.identityProvider || 'aad'
          });
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback((username, password) => {
    if (USE_SWA) {
      return { ok: false, error: 'Gunakan login Microsoft.' };
    }

    const key = String(username || '').trim().toLowerCase();
    const account = DEMO_USERS[key];
    if (!account || password !== account.password) {
      return { ok: false, error: 'Username atau password salah.' };
    }

    const nextUser = {
      username: key,
      name: account.name,
      roles: account.roles,
      provider: 'demo'
    };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ user: nextUser, at: Date.now() }));
    setUser(nextUser);
    return { ok: true, user: nextUser };
  }, []);

  const loginWithSwa = useCallback((from = '/masuk') => {
    if (!USE_SWA) return;
    const target = from && from.startsWith('/') ? from : '/dashboard';
    window.location.assign(
      `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(target)}`
    );
  }, []);

  const logout = useCallback(() => {
    if (USE_SWA) {
      window.location.assign('/.auth/logout?post_logout_redirect_uri=/');
      return;
    }
    sessionStorage.removeItem(STORAGE_KEY);
    setUser(null);
  }, []);

  const hasRole = useCallback(
    (roles) => {
      if (!user) return false;
      const required = Array.isArray(roles) ? roles : [roles];
      return required.some((role) => user.roles?.includes(role));
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      roles: user?.roles || [],
      isAuthenticated: Boolean(user),
      loading,
      authMode: USE_SWA ? 'swa' : 'demo',
      login,
      loginWithSwa,
      logout,
      hasRole,
      homePath: user ? homePathForRoles(user.roles) : '/masuk',
      demoUser: DEMO_USER,
      demoPassword: DEMO_PASSWORD,
      demoAdminUser: DEMO_ADMIN_USER,
      demoAdminPassword: DEMO_ADMIN_PASSWORD
    }),
    [user, loading, login, loginWithSwa, logout, hasRole]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return context;
}
