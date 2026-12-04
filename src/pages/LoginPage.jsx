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
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { isAuthenticated, login, demoUser, demoPassword } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const from = location.state?.from || '/dashboard';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

  const fillDemo = () => {
    setUsername(demoUser);
    setPassword(demoPassword);
    setError('');
  };

  return (
    <div className="fs-auth">
      <main className="fs-auth__stage">
        <section className="fs-auth__card">
          <div className="fs-auth__panel-head">
            <span className="fs-auth__eyebrow">Dashboard Pemerintah</span>
            <h2>Masuk ke dashboard</h2>
            <p>Pantau titik panas, kualitas udara, dan risiko karhutla dalam satu tampilan.</p>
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

            <button type="submit" className="fs-auth__submit">
              Masuk ke dashboard <ArrowRight size={15} />
            </button>
          </form>

          <div className="fs-auth__demo">
            <div className="fs-auth__demo-head">
              <span>Akun demo</span>
              <button type="button" onClick={fillDemo}>Isi otomatis</button>
            </div>
            <div className="fs-auth__demo-row">
              <span>Username</span>
              <code>{demoUser}</code>
            </div>
            <div className="fs-auth__demo-row">
              <span>Password</span>
              <code>{demoPassword}</code>
            </div>
          </div>

          <Link to="/" className="fs-auth__back">
            <ArrowLeft size={13} /> Kembali ke beranda
          </Link>
        </section>
      </main>
    </div>
  );
}
