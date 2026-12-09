import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState
} from 'react';

const AuthContext = createContext(null);

const AUTH_MODE = String(import.meta.env.VITE_AUTH_MODE || 'custom').toLowerCase();
const USE_SWA = AUTH_MODE === 'swa';

const DEMO_USER = String(import.meta.env.VITE_DASHBOARD_USER || 'pemerintah').toLowerCase();
const DEMO_ADMIN_USER = String(import.meta.env.VITE_DASHBOARD_ADMIN_USER || 'admin').toLowerCase();
const DEMO_PASSWORD = import.meta.env.VITE_DASHBOARD_PASSWORD || 'georisk2026';
const DEMO_ADMIN_PASSWORD = import.meta.env.VITE_DASHBOARD_ADMIN_PASSWORD || 'admin2026';

export function homePathForRoles(roles) {
  const list = Array.isArray(roles) ? roles : [];
  if (list.includes('admin')) return '/admin';
  if (list.includes('pemerintah')) return '/dashboard';
  return '/';
}

async function requestJson(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    },
    ...options
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const loadSession = async () => {
      try {
        if (USE_SWA) {
          const payload = await requestJson('/.auth/me');
          const principal = payload?.clientPrincipal;
          if (active && principal) {
            setUser({
              username: principal.userDetails || principal.userId || 'pengguna',
              name: principal.userDetails || principal.userId || 'Pengguna',
              roles: Array.isArray(principal.userRoles) ? principal.userRoles : [],
              provider: principal.identityProvider || 'aad'
            });
          }
        } else {
          const payload = await requestJson('/api/auth/me');
          if (active && payload?.user) setUser(payload.user);
        }
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSession();

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (username, password) => {
    if (USE_SWA) {
      return { ok: false, error: 'Gunakan login Microsoft.' };
    }

    try {
      const payload = await requestJson('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      setUser(payload.user);
      return { ok: true, user: payload.user };
    } catch (error) {
      return { ok: false, error: error.message || 'Username atau password salah.' };
    }
  }, []);

  const register = useCallback(async ({ username, password, name }) => {
    if (USE_SWA) {
      return { ok: false, error: 'Registrasi tidak tersedia pada mode Microsoft.' };
    }

    try {
      const payload = await requestJson('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ username, password, name })
      });
      setUser(payload.user);
      return { ok: true, user: payload.user };
    } catch (error) {
      return { ok: false, error: error.message || 'Gagal mendaftar.' };
    }
  }, []);

  const loginWithSwa = useCallback((from = '/masuk') => {
    if (!USE_SWA) return;
    const target = from && from.startsWith('/') ? from : '/dashboard';
    window.location.assign(
      `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(target)}`
    );
  }, []);

  const logout = useCallback(async () => {
    if (USE_SWA) {
      window.location.assign('/.auth/logout?post_logout_redirect_uri=/');
      return;
    }

    try {
      await requestJson('/api/auth/logout', { method: 'POST' });
    } catch {
      // The local UI should still clear its state even if the request fails.
    }
    setUser(null);
  }, []);

  const hasRole = useCallback(
    roles => {
      if (!user) return false;
      const required = Array.isArray(roles) ? roles : [roles];
      return required.some(role => user.roles?.includes(role));
    },
    [user]
  );

  const value = useMemo(
    () => ({
      user,
      roles: user?.roles || [],
      isAuthenticated: Boolean(user),
      loading,
      authMode: USE_SWA ? 'swa' : 'custom',
      login,
      register,
      loginWithSwa,
      logout,
      hasRole,
      homePath: user ? homePathForRoles(user.roles) : '/masuk',
      demoUser: DEMO_USER,
      demoPassword: DEMO_PASSWORD,
      demoAdminUser: DEMO_ADMIN_USER,
      demoAdminPassword: DEMO_ADMIN_PASSWORD
    }),
    [user, loading, login, register, loginWithSwa, logout, hasRole]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return context;
}
