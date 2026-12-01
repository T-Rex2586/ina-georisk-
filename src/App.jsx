import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { EnvironmentProvider } from './context/EnvironmentContext';
import { AuthProvider } from './context/AuthContext';
import SiteLayout from './layouts/SiteLayout';
import DashboardLayout from './layouts/DashboardLayout';
import RequireAuth from './components/RequireAuth';
import HomePage from './pages/HomePage';
import MapPage from './pages/MapPage';
import DataPage from './pages/DataPage';
import RegionsPage from './pages/RegionsPage';
import RiskPage from './pages/RiskPage';
import AboutPage from './pages/AboutPage';
import LoginPage from './pages/LoginPage';
import DashboardHomePage from './pages/DashboardHomePage';
import DashboardDataPage from './pages/DashboardDataPage';

export default function App() {
  return (
    <EnvironmentProvider>
      <AuthProvider>
        <Routes>
          <Route element={<SiteLayout />}>
            <Route index element={<HomePage />} />
            <Route path="peta" element={<MapPage />} />
            <Route path="risiko" element={<RiskPage />} />
            <Route path="wilayah" element={<RegionsPage />} />
            <Route path="data" element={<Navigate to="/risiko" replace />} />
            <Route path="prediksi" element={<Navigate to="/risiko" replace />} />
            <Route path="tentang" element={<AboutPage />} />
          </Route>

          <Route path="masuk" element={<LoginPage />} />

          <Route
            path="dashboard"
            element={
              <RequireAuth>
                <DashboardLayout />
              </RequireAuth>
            }
          >
            <Route index element={<DashboardHomePage />} />
            <Route path="peta" element={<Navigate to="/dashboard" replace />} />
            <Route path="data" element={<DashboardDataPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </EnvironmentProvider>
  );
}
