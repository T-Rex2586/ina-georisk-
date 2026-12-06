import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function RequireAuth({ children, roles = [] }) {
  const { isAuthenticated, loading, hasRole } = useAuth();
  const location = useLocation();
  const required = Array.isArray(roles) ? roles : roles ? [roles] : [];

  if (loading) {
    return (
      <div className="fs-page">
        <div className="fs-container">
          <p className="fs-prediction-empty">Memeriksa akses…</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/masuk" replace state={{ from: location.pathname }} />;
  }

  if (required.length > 0 && !hasRole(required)) {
    return (
      <div className="fs-page">
        <div className="fs-container">
          <section className="fs-prediction-empty">
            <div className="fs-prediction-empty__icon"><ShieldAlert size={30} /></div>
            <div>
              <h2>Akses terbatas</h2>
              <p>
                Akun ini belum memiliki role <strong>{required.join(' / ')}</strong>.
                Hubungi admin untuk mendapatkan akses.
              </p>
              <Link to="/" className="fs-text-link">
                Kembali ke beranda
              </Link>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return children;
}
