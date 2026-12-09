import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BrainCircuit,
  KeyRound,
  LogOut,
  Map,
  ShieldCheck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const cards = [
  {
    to: '/dashboard',
    icon: BarChart3,
    title: 'Dashboard pemerintah',
    description:
      'Lihat ringkasan nasional, data provinsi, kualitas udara, cuaca, dan gunung api.',
    action: 'Buka dashboard'
  },
  {
    to: '/risiko',
    icon: BrainCircuit,
    title: 'Prediksi manual',
    description:
      'Uji model dengan 34 fitur. Kartu prediksi manual hanya terbuka untuk akun admin.',
    action: 'Buka prediksi'
  },
  {
    to: '/peta',
    icon: Map,
    title: 'Peta risiko',
    description:
      'Periksa sebaran titik panas, kualitas udara, dan kondisi wilayah di peta publik.',
    action: 'Buka peta'
  }
];

export default function AdminPage() {
  const { user, logout, authMode } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    if (authMode !== 'swa') {
      navigate('/masuk', { replace: true, state: { from: null } });
    }
  };

  return (
    <div className="fs-page fs-admin-page">
      <div className="fs-container">
        <header className="fs-page-head">
          <div>
            <span className="fs-eyebrow">Area Admin</span>
            <h1>Kontrol akses dan prediksi</h1>
            <p>
              Akun admin memiliki akses ke dashboard pemerintah dan prediksi manual.
              Pilih pintasan di bawah untuk mulai.
            </p>
          </div>
          <div className="fs-page-head__meta">
            <span className="fs-admin-role">
              <ShieldCheck size={14} /> admin
            </span>
            <span>{user?.name || user?.username || 'Akses Admin'}</span>
            <button type="button" className="fs-admin-logout" onClick={handleLogout}>
              <LogOut size={13} /> Keluar
            </button>
          </div>
        </header>

        <div className="fs-admin-grid">
          {cards.map(({ to, icon: Icon, title, description, action }) => (
            <Link key={to} to={to} className="fs-admin-card">
              <span className="fs-admin-card__icon"><Icon size={22} /></span>
              <h2>{title}</h2>
              <p>{description}</p>
              <span className="fs-admin-card__cta">
                {action} <ArrowRight size={14} />
              </span>
            </Link>
          ))}
        </div>

        <aside className="fs-admin-note">
          <KeyRound size={20} />
          <div>
            <strong>Akses API eksternal</strong>
            <p>
              Konsumen data besar mendaftar lewat <code>/api/ext/register</code> untuk
              mendapat Bearer token yang berlaku 12 jam. Token tidak diberikan lewat
              halaman web ini.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
