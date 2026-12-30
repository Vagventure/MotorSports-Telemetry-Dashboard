/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import Avatar from './Avatar';

/**
 * The account corner of the navbar.
 *
 * Logged out: a "Sign in" link.
 * Logged in: the avatar; clicking it opens a small menu with the email and "Sign out".
 * Later this is the place for "Profile", "Favourites" and similar entries.
 */
export default function AccountMenu({ isDark }: { isDark: boolean }) {
  const { user, loading, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // While the menu is open: a click anywhere outside it, or the Escape key, closes it.
  useEffect(() => {
    if (!open) return;
    const onClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  // Nothing while we are still asking the server who is logged in, so the corner does not flash "Sign in".
  if (loading) return null;

  if (!user) {
    return (
      <Link
        to="/login"
        title="Sign in"
        className={`flex items-center gap-2 px-3 py-1.5 rounded border transition-all ${
          isDark
            ? 'bg-[#181820] border-[#30303C] text-[#E2E8F0] hover:border-[#E10600]'
            : 'bg-[#F0F0F4] border-[#D4D4DC] text-[#1A1A22] hover:border-[#E10600]'
        }`}
      >
        <span className="material-symbols-outlined text-[18px]">account_circle</span>
        <span className="hidden sm:inline font-f1-sans text-[11px] font-bold uppercase tracking-wider">Sign in</span>
      </Link>
    );
  }

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((isOpen) => !isOpen)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className={`rounded-full ring-2 ring-offset-2 transition-all ${
          open ? 'ring-[#E10600]' : 'ring-transparent hover:ring-[#E10600]/60'
        } ${isDark ? 'ring-offset-[#0E0E12]' : 'ring-offset-white'}`}
      >
        <Avatar email={user.email} imageUrl={user.avatarUrl} size={34} />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute right-0 mt-3 w-64 rounded-lg border shadow-2xl overflow-hidden z-50 ${
            isDark ? 'bg-[#141418] border-[#24242C] text-white' : 'bg-white border-[#E2E2E8] text-[#111115]'
          }`}
        >
          <div className={`px-4 py-3 border-b ${isDark ? 'border-[#24242C]' : 'border-[#E2E2E8]'}`}>
            <p className="text-[10px] uppercase tracking-[0.18em] font-bold text-[#888899]">Signed in as</p>
            <p className="text-sm font-bold truncate" title={user.email}>
              {user.email}
            </p>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              logout();
            }}
            className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-left transition-colors ${
              isDark ? 'hover:bg-[#1C1C24]' : 'hover:bg-[#F0F0F4]'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
