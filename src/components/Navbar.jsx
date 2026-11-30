import React, { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Flame, Menu, X, LockKeyhole } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const links = [
  { to: '/', label: 'Beranda', end: true },
  { to: '/peta', label: 'Peta' },
  { to: '/data', label: 'Data' },
  { to: '/dashboard', label: 'Dashboard', restricted: true }
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { isAuthenticated } = useAuth();
  const overHero = pathname === '/';

  return (
    <header className={`fs-nav ${overHero ? 'fs-nav--hero' : 'fs-nav--solid'}`}>
      <div className="fs-nav__inner">
        <Link to="/" className="fs-brand" onClick={() => setOpen(false)}>
          <span className="fs-brand__mark">
            <Flame size={18} strokeWidth={2.2} />
          </span>
          <span className="fs-brand__text">
            Fire<span>Sense</span>
          </span>
        </Link>

        <nav className="fs-nav__links" aria-label="Navigasi utama">
          {links.map(link => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => `fs-nav__link ${isActive ? 'is-active' : ''}`}
            >
              {link.label}
              {link.restricted && !isAuthenticated && (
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
          {links.map(link => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => `fs-nav__mobile-link ${isActive ? 'is-active' : ''}`}
              onClick={() => setOpen(false)}
            >
              {link.label}
              {link.restricted && !isAuthenticated && (
                <LockKeyhole size={12} aria-label="Perlu login" />
              )}
            </NavLink>
          ))}
        </div>
      )}
    </header>
  );
}
