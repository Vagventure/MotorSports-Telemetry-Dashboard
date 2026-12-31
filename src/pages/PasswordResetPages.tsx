/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { API_URL } from '../data/apiUrl';
import { Field } from './AuthPage';

/**
 * The two "forgot password" screens.
 *
 *   /forgot-password           type your email -> the server emails a link (POST /api/auth/forgot-password)
 *   /reset-password?token=...  the link in that email: choose a new password (POST /api/auth/reset-password)
 *
 * The token is a secret that lives only in the link. It is read from the address bar and sent to the server in the
 * request body (never in a URL we call), and then it is used up.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

// The same card as the login page: logo on top, a form card below, a link back at the bottom.
function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#0A0A0C] text-white font-f1-sans flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <Link to="/f1" className="flex items-center justify-center gap-3 mb-6 select-none group">
          <div className="bg-[#E10600] text-white font-f1-title font-black text-2xl tracking-tighter px-3 py-0.5 rounded-[3px] shadow-[0_2px_10px_rgba(225,6,0,0.4)] group-hover:bg-[#FF1801] transition-colors">
            MS
          </div>
          <span className="font-f1-title text-2xl font-black tracking-tight leading-none">TELEMETRY</span>
        </Link>

        <div className="bg-[#141418] border border-[#24242C] rounded-lg overflow-hidden">
          <div className="h-1 w-full bg-gradient-to-r from-[#E10600] via-[#FF2A1A] to-[#990000]"></div>
          <div className="p-6 md:p-8">
            <h1 className="font-f1-title text-3xl uppercase tracking-wide">{title}</h1>
            <p className="text-sm text-[#9A9AA8] mt-1 mb-6">{subtitle}</p>
            {children}
            <p className="mt-6 text-sm text-[#9A9AA8] text-center">
              <Link to="/login" className="text-[#E10600] hover:text-[#FF1801] font-bold">
                Back to sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

const submitClass =
  'w-full bg-[#E10600] hover:bg-[#FF1801] active:scale-[0.98] disabled:opacity-60 disabled:cursor-wait text-white font-bold uppercase tracking-[0.18em] text-xs py-3 rounded shadow-[0_2px_12px_rgba(225,6,0,0.4)] transition-all';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    setError('');
    if (!EMAIL_PATTERN.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }

    setSending(true);
    try {
      const response = await fetch(`${API_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) setDone(true);
      else if (response.status === 429) setError(body.error ?? 'Too many requests. Please try again later.');
      else setError(body.error ?? 'Something went wrong on the server. Please try again.');
    } catch {
      setError('Cannot reach the server. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Shell title="Forgot password" subtitle="Enter your email and we will send you a link to choose a new one.">
      {done ? (
        // The wording is the server's own: it says the same thing whether or not the account exists.
        <p role="status" className="text-sm rounded border border-[#1F6F3F] bg-[#0F2A1B] text-[#7BE0A3] px-3 py-3">
          If that email has an account, we have sent a link to reset the password. It works once and expires in 30 minutes.
        </p>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <Field
            id="email"
            label="Email"
            type="email"
            value={email}
            onChange={(value) => {
              setEmail(value);
              setError('');
            }}
            autoComplete="email"
            placeholder="name@example.com"
          />
          {error && (
            <p role="alert" className="text-xs rounded border border-[#E10600] bg-[#2A0F0E] text-[#FF6B63] px-3 py-2.5">
              {error}
            </p>
          )}
          <button type="submit" disabled={sending} className={submitClass}>
            {sending ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
    </Shell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    setFormError('');

    const found: { password?: string; confirm?: string } = {};
    if (password.length < MIN_PASSWORD_LENGTH) found.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    else if (confirm !== password) found.confirm = 'The two passwords do not match.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    try {
      const response = await fetch(`${API_URL}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        setDone(true);
        setPassword('');
        setConfirm('');
      } else if (body.errors?.password) {
        setErrors({ password: body.errors.password });
      } else if (response.status === 429) {
        setFormError(body.error ?? 'Too many attempts. Please try again later.');
      } else {
        // Wrong, used or expired link (400), or a server problem.
        setFormError(body.error ?? 'Something went wrong on the server. Please try again.');
      }
    } catch {
      setFormError('Cannot reach the server. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  // Opened without a token at all (typed by hand): nothing to do here but ask for a new link.
  if (!token) {
    return (
      <Shell title="Reset password" subtitle="This page needs the link from the reset email.">
        <Link to="/forgot-password" className={`${submitClass} block text-center`}>
          Request a new link
        </Link>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell title="Password changed" subtitle="You can now sign in with your new password.">
        <Link to="/login" className={`${submitClass} block text-center`}>
          Go to sign in
        </Link>
      </Shell>
    );
  }

  return (
    <Shell title="New password" subtitle="Choose a new password for your account.">
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <Field
          id="password"
          label="New password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(value) => {
            setPassword(value);
            setFormError('');
          }}
          autoComplete="new-password"
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          error={errors.password}
          trailing={
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="w-8 h-8 flex items-center justify-center rounded text-[#9A9AA8] hover:text-white"
            >
              <span className="material-symbols-outlined text-[20px]">{showPassword ? 'visibility_off' : 'visibility'}</span>
            </button>
          }
        />
        <Field
          id="confirm"
          label="Confirm password"
          type={showPassword ? 'text' : 'password'}
          value={confirm}
          onChange={(value) => {
            setConfirm(value);
            setFormError('');
          }}
          autoComplete="new-password"
          placeholder="Type it again"
          error={errors.confirm}
        />

        {formError && (
          <div role="alert" className="text-xs rounded border border-[#E10600] bg-[#2A0F0E] text-[#FF6B63] px-3 py-2.5">
            {formError}{' '}
            <Link to="/forgot-password" className="underline font-bold">
              Request a new link
            </Link>
          </div>
        )}

        <button type="submit" disabled={sending} className={submitClass}>
          {sending ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </Shell>
  );
}
