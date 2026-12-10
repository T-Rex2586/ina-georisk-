import React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Flame,
  LayoutDashboard,
  Map,
  Table2,
  LogOut
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const links = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/dashboard/peta', label: 'Peta', icon: Map },
  { to: '/dashboard/data', label: 'Data', icon: Table2 }
];

function getInitials(name) {
  const parts = String(name || 'Akses Pemerintah')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function DashboardLayout() {
  const { user, logout, authMode } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const title = pathname.endsWith('/peta')
    ? 'Peta pemantauan'
    : pathname.endsWith('/data')
      ? 'Data'
      : 'Ringkasan';
  const userName = user?.name || 'Akses Pemerintah';

  const handleLogout = async () => {
    await logout();
    if (authMode !== 'swa') {
      navigate('/masuk', { replace: true, state: { from: null } });
    }
  };

  return (
    <div className="fs-dash">
      <aside className="fs-dash__sidebar">
        <div className="fs-dash__brand">
          <span className="fs-brand__mark"><Flame size={18} /></span>
          <div>
            <strong>Geo<span>Risk</span></strong>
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
      </aside>

      <div className="fs-dash__body">
        <header className="fs-dash__topbar">
          <div className="fs-dash__topbar-left">
            <span className="fs-dash__breadcrumb">Dashboard</span>
            <span className="fs-dash__crumb-sep">/</span>
            <strong>{title}</strong>
          </div>

          <div className="fs-dash__topbar-right">
            <div className="fs-dash__user">
              <span className="fs-dash__avatar">{getInitials(userName)}</span>
              <div>
                <strong>{userName}</strong>
                <small>{user?.username || 'pemerintah'}</small>
              </div>
              <button type="button" onClick={handleLogout} aria-label="Keluar dari dashboard">
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>

        <main className="fs-dash__main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
