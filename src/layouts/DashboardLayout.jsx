import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Flame,
  LayoutDashboard,
  Map,
  Table2,
  LogOut,
  ShieldCheck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useEnvironment } from '../context/EnvironmentContext';

const links = [
  { to: '/dashboard', label: 'Ringkasan', icon: LayoutDashboard, end: true },
  { to: '/dashboard/peta', label: 'Peta', icon: Map },
  { to: '/dashboard/data', label: 'Data', icon: Table2 }
];

function formatTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(value);
}

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const { lastUpdated, isAzure } = useEnvironment();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const title = pathname.endsWith('/peta')
    ? 'Peta pemantauan'
    : pathname.endsWith('/data')
      ? 'Data lingkungan'
      : 'Ringkasan lingkungan';

  const handleLogout = () => {
    logout();
    navigate('/masuk', { replace: true });
  };

  return (
    <div className="fs-dash">
      <aside className="fs-dash__sidebar">
        <div className="fs-dash__brand">
          <span className="fs-brand__mark"><Flame size={18} /></span>
          <div>
            <strong>Fire<span>Sense</span></strong>
            <small>DASHBOARD PEMERINTAH</small>
          </div>
        </div>

        <nav className="fs-dash__nav">
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `fs-dash__nav-link ${isActive ? 'is-active' : ''}`}
            >
              <Icon size={16} />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="fs-dash__sidebar-note">
          <ShieldCheck size={15} />
          <span>Akses terbatas · demo</span>
        </div>

        <div className="fs-dash__user">
          <div>
            <strong>{user?.name || 'Akses Pemerintah'}</strong>
            <small>{user?.username || 'pemerintah'}</small>
          </div>
          <button type="button" onClick={handleLogout} aria-label="Keluar dari dashboard">
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <div className="fs-dash__body">
        <header className="fs-dash__topbar">
          <div>
            <span className="fs-eyebrow">DASHBOARD PEMERINTAH</span>
            <h1>{title}</h1>
          </div>
          <div className="fs-dash__meta">
            <span className={`fs-data-tag ${isAzure ? 'is-live' : 'is-demo'}`}>
              {isAzure ? 'Azure Gold' : 'Azure belum tersedia'}
            </span>
            <span>Diperbarui {formatTime(lastUpdated)}</span>
          </div>
        </header>

        <main className="fs-dash__main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
