/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import GoogleButton from '../auth/GoogleButton';
import { API_URL } from '../data/apiUrl';

/**
 * Login and registration form (the screen only).
 *
 * Register: checks the values in the browser, then sends them to our server (POST /api/auth/register).
 * Login: checks the values, then asks the server to log in (POST /api/auth/login, through useAuth). On success the
 * server sets the login cookie and we go to the dashboard.
 */

type Mode = 'login' | 'register';

// A loose "something@something.something" check. The server will check again later: never trust the browser alone.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

interface FieldErrors {
  email?: string;
  password?: string;
  confirm?: string;
}

// Returns an object with one message per broken field. An empty object means everything is fine.
function validate(mode: Mode, email: string, password: string, confirm: string): FieldErrors {
  const errors: FieldErrors = {};

  if (!email.trim()) errors.email = 'Enter your email address.';
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'That does not look like an email address.';

  if (!password) errors.password = 'Enter your password.';
  // The length rule applies to new passwords only: someone logging in may have an older, shorter one.
  else if (mode === 'register' && password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (mode === 'register' && password && confirm !== password) errors.confirm = 'The two passwords do not match.';

  return errors;
}

interface FieldProps {
  id: string;
  label: string;
  type: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  error?: string;
  placeholder?: string;
  /** Something to show inside the right end of the box (the show/hide password button). */
  trailing?: React.ReactNode;
}

// One label + input + error message. Written once so the three fields below stay short.
export function Field({ id, label, type, value, onChange, autoComplete, error, placeholder, trailing }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-[11px] font-bold uppercase tracking-[0.18em] text-[#9A9AA8] mb-1.5">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`w-full bg-[#0E0E12] text-white text-sm rounded border px-3 py-2.5 outline-none transition-colors placeholder:text-[#555566] focus:border-[#E10600] ${
            error ? 'border-[#E10600]' : 'border-[#30303C]'
          } ${trailing ? 'pr-11' : ''}`}
        />
        {trailing && <div className="absolute inset-y-0 right-0 flex items-center pr-2">{trailing}</div>}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-[#FF6B63]">
          {error}
        </p>
      )}
    </div>
  );
}

function AuthForm({ mode }: { mode: Mode }) {
  const isRegister = mode === 'register';

  // What the person has typed so far. React keeps these in step with the boxes on screen.
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const { login, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const [sending, setSending] = useState(false); // true while we wait for the server's answer
  const [created, setCreated] = useState(false); // register only: the server created the account
  const [formError, setFormError] = useState(''); // a problem that belongs to no single field (server down, rate limit, ...)

  // Typing again hides the old green notice.
  const edited = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setCreated(false);
    setFormError('');
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); // stop the browser from reloading the page, which is what a form does by default
    if (sending) return; // ignore a second click while the first request is still running

    setCreated(false);
    setFormError('');
    const found = validate(mode, email, password, confirm);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSending(true);

    if (!isRegister) {
      const result = await login(email, password); // the cookie is set by the server's reply
      if (result.ok) {
        navigate('/');
      } else {
        setFormError(result.error ?? 'Something went wrong. Please try again.');
        setSending(false);
      }
      return;
    }

    // Register. The checks above are only for convenience: the server checks everything again.
    try {
      const response = await fetch(`${API_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The confirm box is not sent: the server only needs the password once.
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = await response.json().catch(() => ({}));

      if (response.ok) {
        setCreated(true);
        setPassword('');
        setConfirm('');
      } else if (body.errors) {
        // 400 / 409: the server named the broken fields, so show each message under its box.
        setErrors({ email: body.errors.email, password: body.errors.password });
      } else if (response.status === 429) {
        setFormError(body.error ?? 'Too many attempts. Please try again later.');
      } else {
        setFormError('Something went wrong on the server. Please try again.');
      }
    } catch {
      // fetch itself failed: the server is off or the network is down
      setFormError('Cannot reach the server. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <Field
        id="email"
        label="Email"
        type="email"
        value={email}
        onChange={edited(setEmail)}
        autoComplete="email"
        placeholder="name@example.com"
        error={errors.email}
      />

      <Field
        id="password"
        label="Password"
        type={showPassword ? 'text' : 'password'}
        value={password}
        onChange={edited(setPassword)}
        autoComplete={isRegister ? 'new-password' : 'current-password'}
        placeholder={isRegister ? `At least ${MIN_PASSWORD_LENGTH} characters` : 'Your password'}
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

      {!isRegister && (
        <div className="-mt-2 text-right">
          <Link to="/forgot-password" className="text-xs text-[#9A9AA8] hover:text-white">
            Forgot password?
          </Link>
        </div>
      )}

      {isRegister && (
        <Field
          id="confirm"
          label="Confirm password"
          type={showPassword ? 'text' : 'password'}
          value={confirm}
          onChange={edited(setConfirm)}
          autoComplete="new-password"
          placeholder="Type it again"
          error={errors.confirm}
        />
      )}

      <button
        type="submit"
        disabled={sending}
        className="w-full bg-[#E10600] hover:bg-[#FF1801] active:scale-[0.98] disabled:opacity-60 disabled:cursor-wait text-white font-bold uppercase tracking-[0.18em] text-xs py-3 rounded shadow-[0_2px_12px_rgba(225,6,0,0.4)] transition-all"
      >
        {sending ? (isRegister ? 'Creating…' : 'Signing in…') : isRegister ? 'Create account' : 'Sign in'}
      </button>

      {/* Sent here because the login ran out of time (not because they signed out) */}
      {!isRegister && sessionExpired && !formError && (
        <p role="status" className="text-xs rounded border border-[#8A6D00] bg-[#2A230A] text-[#E8C547] px-3 py-2.5">
          Your session expired. Please sign in again.
        </p>
      )}

      {/* Hidden by itself when the server has no GOOGLE_CLIENT_ID. A Google failure shows in the same red box. */}
      <GoogleButton mode={mode} onError={setFormError} />

      {formError && (
        <p role="alert" className="text-xs rounded border border-[#E10600] bg-[#2A0F0E] text-[#FF6B63] px-3 py-2.5">
          {formError}
        </p>
      )}

      {created && (
        <p role="status" className="text-xs rounded border border-[#1F6F3F] bg-[#0F2A1B] text-[#7BE0A3] px-3 py-2.5">
          Account created. Signing in comes in the next step.
        </p>
      )}

    </form>
  );
}

export default function AuthPage({ mode }: { mode: Mode }) {
  const isRegister = mode === 'register';
  const { user } = useAuth();

  // Already logged in: there is nothing to do on these pages, so go to the home page.
  if (user) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-white font-f1-sans flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        {/* Brand, linking back to the dashboard */}
        <Link to="/f1" className="flex items-center justify-center gap-3 mb-6 select-none group">
          <div className="bg-[#E10600] text-white font-f1-title font-black text-2xl tracking-tighter px-3 py-0.5 rounded-[3px] shadow-[0_2px_10px_rgba(225,6,0,0.4)] group-hover:bg-[#FF1801] transition-colors">
            MS
          </div>
          <span className="font-f1-title text-2xl font-black tracking-tight leading-none">TELEMETRY</span>
        </Link>

        <div className="bg-[#141418] border border-[#24242C] rounded-lg overflow-hidden">
          <div className="h-1 w-full bg-gradient-to-r from-[#E10600] via-[#FF2A1A] to-[#990000]"></div>

          <div className="p-6 md:p-8">
            <h1 className="font-f1-title text-3xl uppercase tracking-wide">{isRegister ? 'Create account' : 'Sign in'}</h1>
            <p className="text-sm text-[#9A9AA8] mt-1 mb-6">
              {isRegister ? 'Save favourites and settings across visits.' : 'Welcome back to the paddock.'}
            </p>

            {/* key={mode} gives each mode its own fresh form, so typed values never carry over between the two pages */}
            <React.Fragment key={mode}>
              <AuthForm mode={mode} />
            </React.Fragment>

            <p className="mt-6 text-sm text-[#9A9AA8] text-center">
              {isRegister ? 'Already have an account? ' : 'New here? '}
              <Link to={isRegister ? '/login' : '/register'} className="text-[#E10600] hover:text-[#FF1801] font-bold">
                {isRegister ? 'Sign in' : 'Create an account'}
              </Link>
            </p>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-[#666677]">
          <Link to="/f1" className="hover:text-white">
            Back to the dashboard
          </Link>
        </p>
      </div>
    </div>
  );
}
