import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound
} from 'lucide-react';
import { homePathForRoles, useAuth } from '../context/AuthContext';

const SHOW_DEMO =
  import.meta.env.DEV ||
  String(import.meta.env.VITE_SHOW_DEMO_LOGIN || '').toLowerCase() === 'true';

export default function LoginPage() {
  const {
    user,
    isAuthenticated,
    loading,
    authMode,
    login,
    loginWithSwa,
    demoUser,
    demoPassword,
    demoAdminUser,
    demoAdminPassword
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const requestedFrom = location.state?.from || null;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const targetForUser = nextUser => {
    const home = homePathForRoles(nextUser?.roles);
    if (!requestedFrom) return home;

    const roles = nextUser?.roles || [];
    const isAdmin = roles.includes('admin');
    const isGovernment = roles.includes('pemerintah');

    if (isAdmin) {
      return requestedFrom.startsWith('/admin') ? requestedFrom : home;
    }
    if (isGovernment) {
      return requestedFrom.startsWith('/admin') ? home : requestedFrom;
    }
    return requestedFrom.startsWith('/admin') || requestedFrom.startsWith('/dashboard')
      ? home
      : requestedFrom;
  };

  if (isAuthenticated) {
    return <Navigate to={targetForUser(user)} replace />;
  }

  if (loading) {
    return (
      <div className="fs-auth">
        <main className="fs-auth__stage">
          <section className="fs-auth__card">
            <div className="fs-auth__panel-head">
              <span className="fs-auth__eyebrow">Akses Web GeoRisk</span>
              <h2>Memeriksa sesi…</h2>
              <p>Menghubungkan ke server GeoRisk.</p>
            </div>
          </section>
        </main>
      </div>
    );
  }

  const handleSubmit = async event => {
    event.preventDefault();
    setError('');
    setBusy(true);
    const result = await login(username, password);
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate(targetForUser(result.user), { replace: true });
  };

  const fillDemo = () => {
    setUsername(demoUser);
    setPassword(demoPassword);
    setError('');
  };

  const fillAdmin = () => {
    setUsername(demoAdminUser);
    setPassword(demoAdminPassword);
    setError('');
  };

  if (authMode === 'swa') {
    return (
      <div className="fs-auth">
        <main className="fs-auth__stage">
          <section className="fs-auth__card">
            <div className="fs-auth__panel-head">
              <span className="fs-auth__eyebrow">Akses Web GeoRisk</span>
              <h2>Masuk ke GeoRisk</h2>
              <p>Gunakan akun Microsoft yang sudah diberi role pemerintah atau admin.</p>
            </div>

            <button
              type="button"
              className="fs-auth__submit"
              onClick={() => loginWithSwa(requestedFrom || '/masuk')}
            >
              Masuk dengan Microsoft <ArrowRight size={15} />
            </button>

            <p className="fs-auth__note">
              Login dan role dikelola oleh Azure Static Web Apps. Pemerintah masuk
              ke dashboard, admin masuk ke area admin.
            </p>

            <Link to="/" className="fs-auth__back">
              <ArrowLeft size={13} /> Kembali ke beranda
            </Link>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="fs-auth">
      <main className="fs-auth__stage">
        <section className="fs-auth__card">
          <div className="fs-auth__panel-head">
            <span className="fs-auth__eyebrow">Akses Web GeoRisk</span>
            <h2>Masuk ke GeoRisk</h2>
            <p>Masuk dengan akun pemerintah atau admin yang sudah terdaftar.</p>
          </div>

          <form onSubmit={handleSubmit} className="fs-auth__form">
            <label className="fs-auth__field" htmlFor="login-username">
              <span>Username</span>
              <div className="fs-auth__control">
                <UserRound size={15} />
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={event => { setUsername(event.target.value); setError(''); }}
                  placeholder="Masukkan username"
                  autoComplete="username"
                  required
                />
              </div>
            </label>

            <label className="fs-auth__field" htmlFor="login-password">
              <span>Password</span>
              <div className="fs-auth__control">
                <LockKeyhole size={15} />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={event => { setPassword(event.target.value); setError(''); }}
                  placeholder="Masukkan password"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="fs-auth__peek"
                  onClick={() => setShowPassword(value => !value)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            {error && <div className="fs-auth__error">{error}</div>}

            <button type="submit" className="fs-auth__submit" disabled={busy}>
              {busy ? 'Memproses…' : 'Masuk ke GeoRisk'} <ArrowRight size={15} />
            </button>
          </form>

          {SHOW_DEMO && (
            <div className="fs-auth__demo">
              <div className="fs-auth__demo-head">
                <span>
                  {import.meta.env.DEV
                    ? 'Akun demo lokal'
                    : 'Akun demo untuk penilaian'}
                </span>
                <div className="fs-auth__demo-actions">
                  <button type="button" onClick={fillDemo}>Pemerintah</button>
                  <button type="button" onClick={fillAdmin}>Admin</button>
                </div>
              </div>
              <div className="fs-auth__demo-row">
                <span>Akun pemerintah</span>
                <code>{demoUser}</code>
              </div>
              <div className="fs-auth__demo-row">
                <span>Password</span>
                <code>{demoPassword}</code>
              </div>
              <div className="fs-auth__demo-row">
                <span>Akun admin</span>
                <code>{demoAdminUser}</code>
              </div>
              <div className="fs-auth__demo-row">
                <span>Password admin</span>
                <code>{demoAdminPassword}</code>
              </div>
              <p className="fs-auth__demo-note">
                {import.meta.env.DEV
                  ? 'Akun pemerintah dan admin memakai password berbeda.'
                  : 'Kartu ini tampil untuk penilaian. Ganti password setelah demo selesai.'}
              </p>
            </div>
          )}

          <Link to="/" className="fs-auth__back">
            <ArrowLeft size={13} /> Kembali ke beranda
          </Link>
        </section>
      </main>
    </div>
  );
}
