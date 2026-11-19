import React, { useState } from 'react';
import './AuthPage.css';

/**
 * Forgot-password screens. App.jsx shows this when logged out and either
 * the path is /password-reset (request form) or the URL carries
 * ?reset_uid=...&reset_token=... from the emailed link (new-password form).
 *
 *   request  -> POST /api/auth/password-reset/ {email}
 *   confirm  -> POST /api/auth/password-reset/confirm/ {uid, token, password}
 */

async function post(apiBaseUrl, path, body) {
  const csrf = await fetch(`${apiBaseUrl}/api/auth/csrf/`, { credentials: 'include', cache: 'no-store' });
  if (!csrf.ok) throw new Error('Could not initialize the request.');
  const { csrfToken } = await csrf.json();

  let res;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(data.password) ? data.password.join(' ') : data.password;
    throw new Error(data.error || detail || 'Something went wrong. Please try again.');
  }
  return data;
}

export default function PasswordResetPage({ apiBaseUrl = '', uid, token }) {
  const mode = uid && token ? 'confirm' : 'request';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [finished, setFinished] = useState(false);

  function backToLogin() {
    window.location.assign('/');
  }

  async function submit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');

    if (mode === 'request') {
      if (!/\S+@\S+\.\S+/.test(email)) return setError('Enter the email you signed up with.');
    } else {
      if (!password) return setError('Choose a new password.');
      if (password !== confirm) return setError('The passwords don’t match.');
    }

    setSubmitting(true);
    try {
      if (mode === 'request') {
        const data = await post(apiBaseUrl, '/api/auth/password-reset/', { email: email.trim() });
        setMessage(data.message || 'If an account exists for that email, we’ve sent a reset link. Check your inbox and spam folder.');
      } else {
        await post(apiBaseUrl, '/api/auth/password-reset/confirm/', { uid, token, password });
        setMessage('Your password has been changed. You can log in now.');
      }
      setFinished(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-form-panel" style={{ margin: '0 auto' }}>
        <div className="auth-card">
          <h2>{mode === 'request' ? 'Forgot your password?' : 'Choose a new password'}</h2>
          <p className="auth-sub">
            {mode === 'request'
              ? 'Enter your email and we’ll send you a link to reset it.'
              : 'Pick something you haven’t used before.'}
          </p>

          {error && <div className="auth-banner is-error">{error}</div>}
          {message && <div className="auth-banner is-success">{message}</div>}

          {!finished && (
            <form onSubmit={submit} noValidate>
              {mode === 'request' ? (
                <div className="field">
                  <label htmlFor="reset-email">Email</label>
                  <input id="reset-email" type="email" autoComplete="email" value={email}
                    onChange={(e) => setEmail(e.target.value)} />
                </div>
              ) : (
                <>
                  <div className="field">
                    <label htmlFor="reset-password">New password</label>
                    <input id="reset-password" type="password" autoComplete="new-password" value={password}
                      onChange={(e) => setPassword(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="reset-confirm">Confirm new password</label>
                    <input id="reset-confirm" type="password" autoComplete="new-password" value={confirm}
                      onChange={(e) => setConfirm(e.target.value)} />
                  </div>
                </>
              )}
              <button type="submit" className="auth-submit" disabled={submitting}>
                {submitting ? 'Please wait…' : mode === 'request' ? 'Send reset link' : 'Change password'}
              </button>
            </form>
          )}

          <div className="auth-switch">
            <button type="button" onClick={backToLogin}>Back to log in</button>
          </div>
        </div>
      </div>
    </div>
  );
}