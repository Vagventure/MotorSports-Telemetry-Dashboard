/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import F1Section from './pages/F1Section';
import MotoGPSection from './pages/MotoGPSection';
import SeriesSection from './pages/SeriesSection';
import AuthPage from './pages/AuthPage';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordResetPages';
import HomePage from './pages/HomePage';
import ProtectedRoute from './auth/ProtectedRoute';


export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />                    {/* bare localhost:3000 → the home page */}
      {/* The dashboards need a login: ProtectedRoute shows them to logged-in visitors and sends everyone else to /login */}
      <Route element={<ProtectedRoute />}>
        <Route path="/f1/*" element={<F1Section />} />               {/* everything you have today */}
        <Route path="/motogp/*" element={<MotoGPSection sport="MotoGP" />} />
        <Route path="/gt3/*" element={<SeriesSection sport="gt3" />} />
        <Route path="/formulae/*" element={<SeriesSection sport="formulae" />} />
      </Route>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="*" element={<Navigate to="/f1" replace />} />    unknown URL
    </Routes>
  )

}
