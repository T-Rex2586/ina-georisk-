import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

const AuthContext = createContext(null);
const STORAGE_KEY = 'firesense_dashboard_session';

const DEMO_USER = import.meta.env.VITE_DASHBOARD_USER || 'pemerintah';
const DEMO_PASSWORD = import.meta.env.VITE_DASHBOARD_PASSWORD || 'firesense2026';

function readSession() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.user || null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readSession);

  const login = useCallback((username, password) => {
    const isValid = username.trim() === DEMO_USER && password === DEMO_PASSWORD;
    if (!isValid) {
      return { ok: false, error: 'Username atau password salah.' };
    }
    const nextUser = { username: DEMO_USER, name: 'Akses Pemerintah' };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ user: nextUser, at: Date.now() }));
    setUser(nextUser);
    return { ok: true };
  }, []);

  const logout = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      login,
      logout,
      demoUser: DEMO_USER,
      demoPassword: DEMO_PASSWORD
    }),
    [user, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return context;
}
