import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Flame, LockKeyhole, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { isAuthenticated, login, demoUser, demoPassword } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const from = location.state?.from || '/dashboard';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  if (isAuthenticated) {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = event => {
    event.preventDefault();
    const result = login(username, password);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate(from, { replace: true });
  };

  return (
    <div className="fs-login">
      <div className="fs-login__bg" />
      <header className="fs-login__top">
        <Link to="/" className="fs-brand">
          <span className="fs-brand__mark"><Flame size={18} /></span>
          <span className="fs-brand__text">Fire<span>Sense</span></span>
        </Link>
        <Link to="/" className="fs-login__back">
          <ArrowLeft size={14} /> Kembali ke beranda
        </Link>
      </header>

      <main className="fs-login__main">
        <div className="fs-login__card">
          <div className="fs-login__icon"><LockKeyhole size={24} /></div>
          <span className="fs-eyebrow">AKSES TERBATAS</span>
          <h1>Dashboard Pemerintah</h1>
          <p>
            Area ini disiapkan untuk pemantauan internal. Publik tetap dapat menggunakan
            halaman Peta dan Data tanpa login.
          </p>

          <form onSubmit={handleSubmit} className="fs-login__form">
            <label htmlFor="login-username">
              Username
              <input
                id="login-username"
                type="text"
                value={username}
                onChange={event => { setUsername(event.target.value); setError(''); }}
                autoComplete="username"
                required
              />
            </label>
            <label htmlFor="login-password">
              Password
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={event => { setPassword(event.target.value); setError(''); }}
                autoComplete="current-password"
                required
              />
            </label>
            {error && <div className="fs-login__error">{error}</div>}
            <button type="submit" className="fs-btn">Masuk ke Dashboard</button>
          </form>

          <div className="fs-login__demo">
            <strong>Akun demo</strong>
            <span>Username: <code>{demoUser}</code></span>
            <span>Password: <code>{demoPassword}</code></span>
          </div>

          <div className="fs-login__note">
            <ShieldCheck size={15} />
            <p>
              Login ini adalah gerbang demo, bukan keamanan produksi. Untuk akses pemerintah
              yang sebenarnya, gunakan Microsoft Entra ID dan role-based access di Azure.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
