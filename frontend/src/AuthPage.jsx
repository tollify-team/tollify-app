import React, { useEffect, useState } from 'react';
import './AuthPage.css';

/**
 * AuthPage — login + account creation + password reset
 *
 * Talks to a Django backend over...
 *   POST /api/auth/login/
 *   POST /api/auth/register/
 *   POST /api/auth/password-reset/           (forgot password: send the email)
 *   POST /api/auth/password-reset/confirm/   (set the new password)
 *
 * Both are expected to set Django's session cookie on success and return
 * JSON like { user: {...} } on success or { detail: "..." } /
 * { errors: { field: "..." } } on failure.
 *
 * Registration creates an inactive account and emails a verification link.
 * The link opens /api/auth/verify/ on the backend, which redirects back here
 * with ?verified=1 (success) or ?verified=0 (invalid/expired link).
 *
 * Registration also supports three account types: an individual driver, a
 * new fleet (the signer-up becomes its manager), or joining an existing
 * fleet with a join code.
 *
 * Password reset: "Forgot password?" asks for an email and the backend mails
 * a link back to this page with ?reset_uid=...&reset_token=... . Those two
 * values open the "choose a new password" screen and are removed from the
 * address bar straight away.
 */

async function getCsrfToken(apiBaseUrl) {
  const response = await fetch(`${apiBaseUrl}/api/auth/csrf/`, {
    credentials: 'include',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error('Could not initialize authentication.');
  }

  const data = await response.json();

  if (!data.csrfToken) {
    throw new Error('Missing CSRF token.');
  }

  return data.csrfToken;
}

const PLATE_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID',
  'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO',
  'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
];

const VEHICLE_CLASSES = [
  { value: 'passenger', label: 'Passenger car or SUV' },
  { value: 'pickup', label: 'Pickup truck' },
  { value: 'van', label: 'Van' },
  { value: 'motorcycle', label: 'Motorcycle' },
  { value: 'rv', label: 'RV or motorhome' },
  { value: 'truck', label: 'Commercial truck' },
];

// The `value`s are what the backend receives as `account_type`; only the
// labels and descriptions are user-facing.
const ACCOUNT_TYPES = [
  {
    value: 'individual',
    label: 'Individual',
    description: 'Track tolls for your own vehicles.',
  },
  {
    value: 'create_fleet',
    label: 'Fleet manager',
    description: 'Create a fleet, add vehicles, and invite your drivers.',
  },
  {
    value: 'join_fleet',
    label: 'Fleet driver',
    description: 'Join your company\u2019s fleet using a join code.',
  },
];

// Heading + subheading for each screen.
const HEADINGS = {
  login: ['Welcome back', 'Log in to see your recent tolls and alerts.'],
  signup: ['Set up Tollify', 'Takes about a minute. Add a vehicle now or later.'],
  forgot: [
    'Reset your password',
    'Enter the email on your account and we\u2019ll send you a link to choose a new one.',
  ],
  reset: ['Choose a new password', 'Pick a new password for your Tollify account.'],
};

// Backend (snake_case) error keys -> the camelCase keys used by this form.
const SERVER_FIELD_MAP = {
  first_name: 'firstName',
  last_name: 'lastName',
  license_plate: 'licensePlate',
  plate_state: 'plateState',
  vehicle_class: 'vehicleClass',
  account_type: 'accountType',
  fleet_name: 'fleetName',
  join_code: 'joinCode',
};

function mapServerErrors(errors) {
  const mapped = {};
  Object.entries(errors || {}).forEach(([key, value]) => {
    mapped[SERVER_FIELD_MAP[key] || key] = Array.isArray(value)
      ? value.join(' ')
      : String(value);
  });
  return mapped;
}

const EMPTY_LOGIN = { email: '', password: '' };
const EMPTY_RESET = { password: '', confirmPassword: '' };
const EMPTY_SIGNUP = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  accountType: 'individual',
  fleetName: '',
  joinCode: '',
  licensePlate: '',
  plateState: '',
  vehicleClass: 'passenger',
  password: '',
  confirmPassword: '',
  agreeToTerms: false,
};

// Red asterisk marking a required field. Hidden from screen readers because
// the inputs carry aria-required instead.
function Req() {
  return (
    <span className="req" aria-hidden="true">
      {' '}*
    </span>
  );
}

// Reads ?verified=1 / ?verified=0 left by the backend's verification redirect.
function readVerifiedFlag() {
  const v = new URLSearchParams(window.location.search).get('verified');
  if (v === '1') return { ok: true, message: 'Email verified! You can log in now.' };
  if (v === '0') {
    return { ok: false, message: 'That verification link is invalid or has expired.' };
  }
  return null;
}

// Reads ?reset_uid=...&reset_token=... from the link in the reset email.
function readResetParams() {
  const params = new URLSearchParams(window.location.search);
  const uid = params.get('reset_uid');
  const token = params.get('reset_token');
  return uid && token ? { uid, token } : null;
}

export default function AuthPage({ apiBaseUrl = '', onAuthSuccess }) {
  const verifiedFlag = readVerifiedFlag();

  // Captured once on first render; the URL is cleaned right after (see effect).
  const [resetParams, setResetParams] = useState(readResetParams);

  const [mode, setMode] = useState(() =>
    readResetParams() ? 'reset' : 'login'
  ); // 'login' | 'signup' | 'forgot' | 'reset'
  const [login, setLogin] = useState(EMPTY_LOGIN);
  const [signup, setSignup] = useState(EMPTY_SIGNUP);
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetForm, setResetForm] = useState(EMPTY_RESET);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(
    verifiedFlag && !verifiedFlag.ok ? verifiedFlag.message : ''
  );
  const [successMessage, setSuccessMessage] = useState(
    verifiedFlag && verifiedFlag.ok ? verifiedFlag.message : ''
  );
  const [submitting, setSubmitting] = useState(false);

  // Clean ?verified=... and the reset link values out of the address bar so a
  // refresh doesn't repeat them and the token doesn't linger in the history.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (['verified', 'reset_uid', 'reset_token'].some((key) => params.has(key))) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  function switchMode(nextMode) {
    if (submitting) return;
    setMode(nextMode);
    setFieldErrors({});
    setServerError('');
    setSuccessMessage('');
    setResetForm(EMPTY_RESET);
  }

  function validateLogin() {
    const errors = {};
    if (!login.email.trim()) errors.email = 'Enter the email on your account.';
    else if (!/\S+@\S+\.\S+/.test(login.email)) errors.email = 'That email doesn\u2019t look right.';
    if (!login.password) errors.password = 'Enter your password.';
    return errors;
  }

  function validateSignup() {
    const errors = {};
    if (!signup.firstName.trim()) errors.firstName = 'Enter your first name.';
    if (!signup.lastName.trim()) errors.lastName = 'Enter your last name.';
    if (!signup.email.trim()) errors.email = 'Enter an email address.';
    else if (!/\S+@\S+\.\S+/.test(signup.email)) errors.email = 'That email doesn\u2019t look right.';

    if (signup.accountType === 'create_fleet' && !signup.fleetName.trim()) {
      errors.fleetName = 'Enter a name for your fleet.';
    }
    if (signup.accountType === 'join_fleet' && !signup.joinCode.trim()) {
      errors.joinCode = 'Enter your fleet\u2019s join code.';
    }

    if (!signup.password) errors.password = 'Choose a password.';
    else if (signup.password.length < 8) errors.password = 'Use at least 8 characters.';
    if (signup.confirmPassword !== signup.password) {
      errors.confirmPassword = 'Passwords don\u2019t match.';
    }
    if (signup.licensePlate.trim() && !signup.plateState) {
      errors.plateState = 'Pick the issuing state.';
    }
    if (!signup.agreeToTerms) errors.agreeToTerms = 'You need to accept the terms to continue.';
    return errors;
  }

  async function submit(e) {
    e.preventDefault();
    if (submitting) return;

    setServerError('');
    setSuccessMessage('');

    const errors = mode === 'login' ? validateLogin() : validateSignup();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const endpoint =
      mode === 'login' ? `${apiBaseUrl}/api/auth/login/` : `${apiBaseUrl}/api/auth/register/`;

    const payload =
      mode === 'login'
        ? { email: login.email.trim(), password: login.password }
        : {
            first_name: signup.firstName.trim(),
            last_name: signup.lastName.trim(),
            email: signup.email.trim(),
            phone: signup.phone.trim() || null,
            account_type: signup.accountType,
            fleet_name: signup.accountType === 'create_fleet' ? signup.fleetName.trim() : null,
            join_code: signup.accountType === 'join_fleet' ? signup.joinCode.trim().toUpperCase() : null,
            license_plate: signup.licensePlate.trim() || null,
            plate_state: signup.licensePlate.trim() ? signup.plateState : null,
            vehicle_class: signup.licensePlate.trim() ? signup.vehicleClass : null,
            password: signup.confirmPassword,
          };

    setSubmitting(true);
    try {
      const csrfToken = await getCsrfToken(apiBaseUrl);

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data.errors) setFieldErrors(mapServerErrors(data.errors));

        setServerError(
          data.error ||
          data.detail ||
          'Something went wrong. Please try again.'
        );
        return;
      }

      // Registration creates an inactive account that must be verified by
      // email first, so it never logs the user in. Send them to the login tab.
      if (mode === 'signup') {
        setLogin({ email: signup.email.trim(), password: '' });
        setSignup(EMPTY_SIGNUP);
        setMode('login');
        setSuccessMessage(
          'Account created. Check your email (and spam folder) for a verification link, then log in.'
        );
        return;
      }

      // Login: verify the session before showing the authenticated screen.
      const sessionResponse = await fetch(
        `${apiBaseUrl}/api/auth/me/`,
        {
          credentials: 'include',
          cache: 'no-store',
        }
      );

      if (!sessionResponse.ok) {
        throw new Error('Could not verify your session.');
      }

      const sessionData = await sessionResponse.json();

      if (!sessionData.user) {
        throw new Error('Missing user information.');
      }

      setLogin(EMPTY_LOGIN);
      setSignup(EMPTY_SIGNUP);
      onAuthSuccess?.(sessionData, mode);
    } catch {
      setServerError(
        'Could not complete authentication. Check your connection and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  // "Forgot password?" -> ask the backend to email a reset link.
  async function submitForgot(e) {
    e.preventDefault();
    if (submitting) return;

    setServerError('');
    setSuccessMessage('');

    const errors = {};
    if (!forgotEmail.trim()) errors.email = 'Enter the email on your account.';
    else if (!/\S+@\S+\.\S+/.test(forgotEmail)) errors.email = 'That email doesn\u2019t look right.';
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const csrfToken = await getCsrfToken(apiBaseUrl);

      const res = await fetch(`${apiBaseUrl}/api/auth/password-reset/`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setServerError(data.error || 'Something went wrong. Please try again.');
        return;
      }

      // The backend gives the same answer whether or not the email has an
      // account, so we just show its message and go back to the login tab.
      setLogin({ email: forgotEmail.trim(), password: '' });
      setForgotEmail('');
      setMode('login');
      setSuccessMessage(
        data.message ||
          'If an account exists for that email, we\u2019ve sent a password reset link. Check your inbox and spam folder.'
      );
    } catch {
      setServerError('Could not send the reset email. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  // Reset screen (opened from the emailed link) -> save the new password.
  async function submitReset(e) {
    e.preventDefault();
    if (submitting) return;

    setServerError('');
    setSuccessMessage('');

    const errors = {};
    if (!resetForm.password) errors.password = 'Choose a new password.';
    else if (resetForm.password.length < 8) errors.password = 'Use at least 8 characters.';
    if (resetForm.confirmPassword !== resetForm.password) {
      errors.confirmPassword = 'Passwords don\u2019t match.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    if (!resetParams) {
      setServerError('This reset link is invalid or has expired. Please request a new one.');
      return;
    }

    setSubmitting(true);
    try {
      const csrfToken = await getCsrfToken(apiBaseUrl);

      const res = await fetch(`${apiBaseUrl}/api/auth/password-reset/confirm/`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify({
          uid: resetParams.uid,
          token: resetParams.token,
          password: resetForm.password,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data.errors) setFieldErrors(mapServerErrors(data.errors));
        setServerError(data.error || 'Something went wrong. Please try again.');
        return;
      }

      setResetParams(null);
      setResetForm(EMPTY_RESET);
      setLogin({ email: login.email, password: '' });
      setMode('login');
      setSuccessMessage('Password updated. Log in with your new password.');
    } catch {
      setServerError('Could not update your password. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const plateEntered = Boolean(signup.licensePlate.trim());
  const [heading, subheading] = HEADINGS[mode];
  const onSubmit =
    mode === 'forgot' ? submitForgot : mode === 'reset' ? submitReset : submit;

  let submitLabel;
  if (mode === 'login') submitLabel = submitting ? 'Logging in\u2026' : 'Log in';
  else if (mode === 'signup') submitLabel = submitting ? 'Creating account\u2026' : 'Create account';
  else if (mode === 'forgot') submitLabel = submitting ? 'Sending\u2026' : 'Send reset link';
  else submitLabel = submitting ? 'Saving\u2026' : 'Set new password';

  return (
    <div className="auth-page">
      <aside className="auth-hero">
        <div className="auth-hero__mark">
          <span className="auth-hero__shield">T</span>
          Tollify
        </div>

        <div className="auth-hero__road" aria-hidden="true">
          <svg className="toll-gantry" viewBox="0 0 200 60" xmlns="http://www.w3.org/2000/svg">
            <rect x="8" y="6" width="6" height="48" fill="#3a444c" />
            <rect x="186" y="6" width="6" height="48" fill="#3a444c" />
            <rect x="8" y="6" width="184" height="8" rx="2" fill="#3a444c" />
            <rect className="sensor" x="60" y="18" width="14" height="8" rx="2" fill="#1f6f54" />
            <rect className="sensor" x="126" y="18" width="14" height="8" rx="2" fill="#1f6f54" />
          </svg>
          <div className="lane-line">
            <span /><span /><span /><span /><span /><span /><span /><span />
          </div>
        </div>

        <div className="auth-hero__copy">
          <h1>Know before the bill does.</h1>
          <p>
            Tollify tracks every toll camera your plate passes and texts or
            emails you the moment a toll posts - no surprise
            statements, no missed invoices.
          </p>
        </div>

        <div className="auth-hero__stats">
          <div className="auth-hero__stat">
            <b>One Stop Shop</b>
            <span>all your toll needs in one place</span>
          </div>
          <div className="auth-hero__stat">
            <b>Multi-plate</b>
            <span>track your whole household or fleet</span>
          </div>
        </div>
      </aside>

      <div className="auth-form-panel">
        <div className="auth-card">
          {(mode === 'login' || mode === 'signup') && (
            <div className="auth-toggle" role="tablist" aria-label="Choose login or account creation">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={mode === 'login' ? 'is-active' : ''}
                onClick={() => switchMode('login')}
              >
                Log in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={mode === 'signup' ? 'is-active' : ''}
                onClick={() => switchMode('signup')}
              >
                Create account
              </button>
            </div>
          )}

          <h2>{heading}</h2>
          <p className="auth-sub">{subheading}</p>

          {serverError && <div className="auth-banner is-error">{serverError}</div>}
          {successMessage && <div className="auth-banner is-success">{successMessage}</div>}

          <form onSubmit={onSubmit} noValidate>
            {mode === 'login' && (
              <>
                <div className="field">
                  <label htmlFor="login-email">Email</label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    className={fieldErrors.email ? 'has-error' : ''}
                    value={login.email}
                    onChange={(e) => setLogin({ ...login, email: e.target.value })}
                  />
                  {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
                </div>

                <div className="field">
                  <label htmlFor="login-password">Password</label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    className={fieldErrors.password ? 'has-error' : ''}
                    value={login.password}
                    onChange={(e) => setLogin({ ...login, password: e.target.value })}
                  />
                  {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
                </div>

                <div className="auth-row-between">
                  <span />
                  <a
                    href="/password-reset"
                    onClick={(e) => {
                      e.preventDefault();
                      setForgotEmail(login.email);
                      switchMode('forgot');
                    }}
                  >
                    Forgot password?
                  </a>
                </div>
              </>
            )}

            {mode === 'signup' && (
              <>
                <p className="auth-required-note">
                  <span className="req" aria-hidden="true">*</span> Required field
                </p>

                {/* Account type first: it decides which other fields appear. */}
                <fieldset className="account-type">
                  <legend>
                    I&rsquo;m signing up as <Req />
                  </legend>
                  <div className="account-type__options">
                    {ACCOUNT_TYPES.map(({ value, label, description }) => {
                      const selected = signup.accountType === value;
                      return (
                        <label
                          key={value}
                          htmlFor={`account-type-${value}`}
                          className={`account-type__option${selected ? ' is-selected' : ''}`}
                        >
                          <input
                            id={`account-type-${value}`}
                            type="radio"
                            name="accountType"
                            value={value}
                            checked={selected}
                            onChange={() => setSignup({ ...signup, accountType: value })}
                          />
                          <span className="account-type__radio" aria-hidden="true" />
                          <span className="account-type__text">
                            <span className="account-type__title">{label}</span>
                            <span className="account-type__desc">{description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                {signup.accountType === 'create_fleet' && (
                  <div className="field">
                    <label htmlFor="signup-fleet-name">
                      Fleet name <Req />
                    </label>
                    <input
                      id="signup-fleet-name"
                      type="text"
                      aria-required="true"
                      placeholder="e.g. TL Logistics"
                      className={fieldErrors.fleetName ? 'has-error' : ''}
                      value={signup.fleetName}
                      onChange={(e) => setSignup({ ...signup, fleetName: e.target.value })}
                    />
                    {fieldErrors.fleetName && <span className="field-error">{fieldErrors.fleetName}</span>}
                    <span className="field-hint">
                      You&rsquo;ll get a join code afterward to invite your drivers.
                    </span>
                  </div>
                )}

                {signup.accountType === 'join_fleet' && (
                  <div className="field">
                    <label htmlFor="signup-join-code">
                      Fleet join code <Req />
                    </label>
                    <input
                      id="signup-join-code"
                      type="text"
                      aria-required="true"
                      placeholder="e.g. 7F3A9C2B"
                      className={fieldErrors.joinCode ? 'has-error' : ''}
                      value={signup.joinCode}
                      onChange={(e) =>
                        setSignup({ ...signup, joinCode: e.target.value.toUpperCase() })
                      }
                    />
                    {fieldErrors.joinCode && <span className="field-error">{fieldErrors.joinCode}</span>}
                    <span className="field-hint">
                      Get this code from your fleet manager.
                    </span>
                  </div>
                )}

                <div className="field-row">
                  <div className="field">
                    <label htmlFor="signup-first">
                      First name <Req />
                    </label>
                    <input
                      id="signup-first"
                      type="text"
                      autoComplete="given-name"
                      aria-required="true"
                      className={fieldErrors.firstName ? 'has-error' : ''}
                      value={signup.firstName}
                      onChange={(e) => setSignup({ ...signup, firstName: e.target.value })}
                    />
                    {fieldErrors.firstName && <span className="field-error">{fieldErrors.firstName}</span>}
                  </div>

                  <div className="field">
                    <label htmlFor="signup-last">
                      Last name <Req />
                    </label>
                    <input
                      id="signup-last"
                      type="text"
                      autoComplete="family-name"
                      aria-required="true"
                      className={fieldErrors.lastName ? 'has-error' : ''}
                      value={signup.lastName}
                      onChange={(e) => setSignup({ ...signup, lastName: e.target.value })}
                    />
                    {fieldErrors.lastName && <span className="field-error">{fieldErrors.lastName}</span>}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="signup-email">
                    Email <Req />
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    aria-required="true"
                    className={fieldErrors.email ? 'has-error' : ''}
                    value={signup.email}
                    onChange={(e) => setSignup({ ...signup, email: e.target.value })}
                  />
                  {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
                </div>

                <div className="field">
                  <label htmlFor="signup-phone">Phone number (optional)</label>
                  <input
                    id="signup-phone"
                    type="tel"
                    autoComplete="tel"
                    className={fieldErrors.phone ? 'has-error' : ''}
                    value={signup.phone}
                    onChange={(e) => setSignup({ ...signup, phone: e.target.value })}
                  />
                  {fieldErrors.phone && <span className="field-error">{fieldErrors.phone}</span>}
                </div>

                <div className="field-row field-row--plate">
                  <div className="field">
                    <label htmlFor="signup-plate">License plate (optional)</label>
                    <input
                      id="signup-plate"
                      type="text"
                      placeholder="e.g. 7ABC123"
                      className={fieldErrors.licensePlate ? 'has-error' : ''}
                      value={signup.licensePlate}
                      onChange={(e) =>
                        setSignup({ ...signup, licensePlate: e.target.value.toUpperCase() })
                      }
                    />
                    {fieldErrors.licensePlate && (
                      <span className="field-error">{fieldErrors.licensePlate}</span>
                    )}
                  </div>

                  <div className="field field--state">
                    <label htmlFor="signup-plate-state">
                      State{plateEntered && <Req />}
                    </label>
                    <select
                      id="signup-plate-state"
                      aria-required={plateEntered ? 'true' : undefined}
                      className={fieldErrors.plateState ? 'has-error' : ''}
                      value={signup.plateState}
                      onChange={(e) => setSignup({ ...signup, plateState: e.target.value })}
                    >
                      <option value="">--</option>
                      {PLATE_STATES.map((abbr) => (
                        <option key={abbr} value={abbr}>
                          {abbr}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.plateState && (
                      <span className="field-error">{fieldErrors.plateState}</span>
                    )}
                  </div>
                </div>

                {plateEntered && (
                  <div className="field">
                    <label htmlFor="signup-vehicle-class">Vehicle type</label>
                    <select
                      id="signup-vehicle-class"
                      value={signup.vehicleClass}
                      onChange={(e) => setSignup({ ...signup, vehicleClass: e.target.value })}
                    >
                      {VEHICLE_CLASSES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <span className="field-hint field-hint--plate">
                  You can add more vehicles after signing up.
                </span>

                <div className="field-row">
                  <div className="field">
                    <label htmlFor="signup-password">
                      Password <Req />
                    </label>
                    <input
                      id="signup-password"
                      type="password"
                      autoComplete="new-password"
                      aria-required="true"
                      className={fieldErrors.password ? 'has-error' : ''}
                      value={signup.password}
                      onChange={(e) => setSignup({ ...signup, password: e.target.value })}
                    />
                    {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
                  </div>

                  <div className="field">
                    <label htmlFor="signup-confirm">
                      Confirm <Req />
                    </label>
                    <input
                      id="signup-confirm"
                      type="password"
                      autoComplete="new-password"
                      aria-required="true"
                      className={fieldErrors.confirmPassword ? 'has-error' : ''}
                      value={signup.confirmPassword}
                      onChange={(e) => setSignup({ ...signup, confirmPassword: e.target.value })}
                    />
                    {fieldErrors.confirmPassword && (
                      <span className="field-error">{fieldErrors.confirmPassword}</span>
                    )}
                  </div>
                </div>

                <div className="field-check">
                  <input
                    id="signup-terms"
                    type="checkbox"
                    aria-required="true"
                    checked={signup.agreeToTerms}
                    onChange={(e) => setSignup({ ...signup, agreeToTerms: e.target.checked })}
                  />
                  <label htmlFor="signup-terms" style={{ margin: 0 }}>
                    I agree to the terms of service and privacy policy.
                    <Req />
                    {fieldErrors.agreeToTerms && (
                      <span className="field-error">{fieldErrors.agreeToTerms}</span>
                    )}
                  </label>
                </div>
              </>
            )}

            {mode === 'forgot' && (
              <div className="field">
                <label htmlFor="forgot-email">
                  Email <Req />
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  aria-required="true"
                  className={fieldErrors.email ? 'has-error' : ''}
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                />
                {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
              </div>
            )}

            {mode === 'reset' && (
              <>
                <div className="field">
                  <label htmlFor="reset-password">
                    New password <Req />
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    autoComplete="new-password"
                    aria-required="true"
                    className={fieldErrors.password ? 'has-error' : ''}
                    value={resetForm.password}
                    onChange={(e) => setResetForm({ ...resetForm, password: e.target.value })}
                  />
                  {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
                </div>

                <div className="field">
                  <label htmlFor="reset-confirm">
                    Confirm new password <Req />
                  </label>
                  <input
                    id="reset-confirm"
                    type="password"
                    autoComplete="new-password"
                    aria-required="true"
                    className={fieldErrors.confirmPassword ? 'has-error' : ''}
                    value={resetForm.confirmPassword}
                    onChange={(e) =>
                      setResetForm({ ...resetForm, confirmPassword: e.target.value })
                    }
                  />
                  {fieldErrors.confirmPassword && (
                    <span className="field-error">{fieldErrors.confirmPassword}</span>
                  )}
                </div>
              </>
            )}

            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitLabel}
            </button>
          </form>

          <div className="auth-switch">
            {mode === 'login' && (
              <>
                New to Tollify?{' '}
                <button type="button" onClick={() => switchMode('signup')}>
                  Create an account
                </button>
              </>
            )}
            {mode === 'signup' && (
              <>
                Already have an account?{' '}
                <button type="button" onClick={() => switchMode('login')}>
                  Log in
                </button>
              </>
            )}
            {mode === 'forgot' && (
              <>
                Remembered it?{' '}
                <button type="button" onClick={() => switchMode('login')}>
                  Back to log in
                </button>
              </>
            )}
            {mode === 'reset' && (
              <>
                Link not working?{' '}
                <button type="button" onClick={() => switchMode('forgot')}>
                  Request a new one
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}