import React, { useState } from 'react';
import './SettingsPage.css';

async function getCsrfToken(apiBaseUrl) {
  const response = await fetch(`${apiBaseUrl}/api/auth/csrf/`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Could not initialize the request.');
  const data = await response.json();
  if (!data.csrfToken) throw new Error('Missing CSRF token.');
  return data.csrfToken;
}

export default function SettingsPage({ user, apiBaseUrl = '', onAccountDeleted }) {
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const name = [user?.first_name, user?.last_name].filter(Boolean).join(' ');

  function cancel() {
    setConfirming(false);
    setPassword('');
    setError('');
  }

  async function handleDelete(e) {
    e.preventDefault();
    if (deleting) return;

    if (!password) {
      setError('Enter your password to confirm.');
      return;
    }

    setDeleting(true);
    setError('');

    try {
      const csrfToken = await getCsrfToken(apiBaseUrl);

      const res = await fetch(`${apiBaseUrl}/api/auth/delete-account/`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify({ password }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401) {
          setError('Your session expired. Please log in again.');
        } else {
          setError(data.error || 'Something went wrong. Please try again.');
        }
        return;
      }

      // The backend has deleted the account and ended the session.
      onAccountDeleted?.();
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="settings-page">
      <section className="toll-section settings-panel">
        <div className="section-heading">
          <div>
            <p className="section-kicker">ACCOUNT</p>
            <h2>Your details</h2>
          </div>
        </div>

        <dl className="settings-list">
          <div>
            <dt>Name</dt>
            <dd>{name || '—'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{user?.email || '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="toll-section settings-panel settings-danger">
        <div className="section-heading">
          <div>
            <p className="section-kicker">DANGER ZONE</p>
            <h2>Delete account</h2>
          </div>
        </div>

        {!confirming ? (
          <div className="settings-danger__body">
            <p>
              Permanently deletes your account and everything attached to it: your
              vehicles, toll history and alerts. This can&rsquo;t be undone.
            </p>
            <button
              type="button"
              className="settings-delete-button"
              onClick={() => setConfirming(true)}
            >
              Delete my account
            </button>
          </div>
        ) : (
          <form className="settings-danger__body" onSubmit={handleDelete} noValidate>
            <p>
              This will permanently delete your account, vehicles, toll history and
              alerts. We&rsquo;ll email you a confirmation.
            </p>

            <label htmlFor="delete-password" className="settings-label">
              Enter your password to confirm
            </label>
            <input
              id="delete-password"
              className="settings-input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={deleting}
            />

            {error && (
              <p className="settings-danger__error" role="alert">
                {error}
              </p>
            )}

            <div className="settings-danger__actions">
              <button
                type="submit"
                className="settings-delete-button"
                disabled={!password || deleting}
              >
                {deleting ? 'Deleting…' : 'Delete permanently'}
              </button>
              <button
                type="button"
                className="text-button"
                onClick={cancel}
                disabled={deleting}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}