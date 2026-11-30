import React, { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';

export default function SiteLayout() {
  const { pathname, hash } = useLocation();
  const isMapPage = pathname === '/peta';

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.replace('#', ''));
      if (target) {
        const timer = setTimeout(() => target.scrollIntoView({ behavior: 'auto', block: 'start' }), 900);
        return () => clearTimeout(timer);
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname, hash]);

  return (
    <div className="fs-app">
      <Navbar />
      <main className="fs-main">
        <Outlet />
      </main>
      {!isMapPage && <Footer />}
    </div>
  );
}
