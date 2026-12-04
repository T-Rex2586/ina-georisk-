import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Menu, X, LockKeyhole } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const links = [
  { to: '/', label: 'Beranda', end: true },
  { to: '/peta', label: 'Peta' },
  { to: '/risiko', label: 'Prediksi' },
  { to: '/dashboard', label: 'Dashboard', restricted: true },
  { to: '/admin', label: 'Admin', adminOnly: true }
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { isAuthenticated, hasRole } = useAuth();
  const overHero = pathname === '/';
  const canDashboard = isAuthenticated && hasRole(['pemerintah', 'admin']);
  const canAdmin = isAuthenticated && hasRole('admin');
  const visibleLinks = links.filter(link => !link.adminOnly || canAdmin);

  return (
    <header className={`fs-nav fs-nav--pills ${overHero ? 'fs-nav--hero' : 'fs-nav--solid'}`}>
      <div className="fs-nav__inner">
        <nav className="fs-nav__links" aria-label="Navigasi utama">
          {visibleLinks.map(link => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => `fs-nav__link ${isActive ? 'is-active' : ''}`}
            >
              {link.label}
              {link.restricted && !canDashboard && (
                <LockKeyhole size={11} aria-label="Perlu login" />
              )}
            </NavLink>
          ))}
        </nav>

        <div className="fs-nav__actions">
          <button
            className="fs-nav__toggle"
            aria-label={open ? 'Tutup menu' : 'Buka menu'}
            onClick={() => setOpen(value => !value)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="fs-nav__mobile">
          {visibleLinks.map(link => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => `fs-nav__mobile-link ${isActive ? 'is-active' : ''}`}
              onClick={() => setOpen(false)}
            >
              {link.label}
              {link.restricted && !canDashboard && (
                <LockKeyhole size={12} aria-label="Perlu login" />
              )}
            </NavLink>
          ))}
        </div>
      )}
    </header>
  );
}
