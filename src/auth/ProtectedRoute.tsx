/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';

/**
 * A gate in front of pages that need a login.
 *
 * Logged in: shows the page behind it (the <Outlet />).
 * Not logged in: sends the visitor to the login page instead.
 *
 * This only decides what the BROWSER shows. Anyone can still type /f1 and this file still downloads, so it
 * protects nothing by itself. The data is protected by requireLogin on the server (server/server.js).
 */
export default function ProtectedRoute() {
  const { user, loading } = useAuth();

  // Still asking the server "who am I?": show nothing yet. Redirecting now would bounce logged-in people to /login on every reload.
  if (loading) return null;

  if (!user) return <Navigate to="/login" replace />;

  return <Outlet />;
}
