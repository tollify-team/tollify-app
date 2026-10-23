import React, { useEffect, useState } from 'react';
import './AuthPage.css';

/**
 * AuthPage — login + account creation
 *
 * Talks to a Django backend over...
 *   POST /api/auth/login/
 *   POST /api/auth/register/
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
 * fleet with a join code. A link can prefill the join code (see
 * readJoinCodeParam below) so a driver invited by email doesn't have to
 * type it in manually.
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

const ACCOUNT_TYPES = [
  { value: 'individual', label: 'Individual' },
  { value: 'create_fleet', label: 'Create a fleet' },
  { value: 'join_fleet', label: 'Join a fleet' },
];

const EMPTY_LOGIN = { email: '', password: '' };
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

// Reads ?verified=1 / ?verified=0 left by the backend's verification redirect.
function readVerifiedFlag() {
  const v = new URLSearchParams(window.location.search).get('verified');
  if (v === '1') return { ok: true, message: 'Email verified! You can log in now.' };
  if (v === '0') {
    return { ok: false, message: 'That verification link is invalid or has expired.' };
  }
  return null;
}

// Reads ?join_code=XXXX, e.g. from an invite email's link, so the
// "Join a fleet" form can be prefilled instead of making the person
// copy-paste the code by hand. Not a lock - just a convenience default.
function readJoinCodeParam() {
  const code = new URLSearchParams(window.location.search).get('join_code');
  return code ? code.trim().toUpperCase() : '';
}

export default function AuthPage({ apiBaseUrl = '', onAuthSuccess }) {
  const verifiedFlag = readVerifiedFlag();
  const prefillJoinCode = readJoinCodeParam();

  const [mode, setMode] = useState(prefillJoinCode ? 'signup' : 'login'); // 'login' | 'signup'
  const [login, setLogin] = useState(EMPTY_LOGIN);
  const [signup, setSignup] = useState(
    prefillJoinCode
      ? { ...EMPTY_SIGNUP, accountType: 'join_fleet', joinCode: prefillJoinCode }
      : EMPTY_SIGNUP
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState(
    verifiedFlag && !verifiedFlag.ok ? verifiedFlag.message : ''
  );
  const [successMessage, setSuccessMessage] = useState(
    verifiedFlag && verifiedFlag.ok ? verifiedFlag.message : ''
  );
  const [submitting, setSubmitting] = useState(false);

  // Clean ?verified=... and ?join_code=... out of the address bar so a
  // refresh doesn't repeat them.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('verified') || params.has('join_code')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  function switchMode(nextMode) {
    if (submitting) return;
    setMode(nextMode);
    setFieldErrors({});
    setServerError('');
    setSuccessMessage('');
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
    else if (/^\d+$/.test(signup.password)) errors.password = 'Password can\u2019t be all numbers.';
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
        if (data.errors) setFieldErrors(data.errors);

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

          {mode === 'login' ? (
            <>
              <h2>Welcome back</h2>
              <p className="auth-sub">Log in to see your recent tolls and alerts.</p>
            </>
          ) : (
            <>
              <h2>Set up Tollify</h2>
              <p className="auth-sub">
                {prefillJoinCode
                  ? "We've filled in your fleet's join code below."
                  : 'Takes about a minute. Add a vehicle now or later.'}
              </p>
            </>
          )}

          {serverError && <div className="auth-banner is-error">{serverError}</div>}
          {successMessage && <div className="auth-banner is-success">{successMessage}</div>}

          <form onSubmit={submit} noValidate>
            {mode === 'login' ? (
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
                  <a href="/password-reset">Forgot password?</a>
                </div>
              </>
            ) : (
              <>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="signup-first">First name</label>
                    <input
                      id="signup-first"
                      type="text"
                      autoComplete="given-name"
                      className={fieldErrors.firstName ? 'has-error' : ''}
                      value={signup.firstName}
                      onChange={(e) => setSignup({ ...signup, firstName: e.target.value })}
                    />
                    {fieldErrors.firstName && <span className="field-error">{fieldErrors.firstName}</span>}
                  </div>

                  <div className="field">
                    <label htmlFor="signup-last">Last name</label>
                    <input
                      id="signup-last"
                      type="text"
                      autoComplete="family-name"
                      className={fieldErrors.lastName ? 'has-error' : ''}
                      value={signup.lastName}
                      onChange={(e) => setSignup({ ...signup, lastName: e.target.value })}
                    />
                    {fieldErrors.lastName && <span className="field-error">{fieldErrors.lastName}</span>}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="signup-email">Email</label>
                  <input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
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

                <div className="field">
                  <label>Account type</label>
                  <div className="account-type-row" role="group" aria-label="Choose account type">
                    {ACCOUNT_TYPES.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        className={signup.accountType === value ? 'is-selected' : ''}
                        aria-pressed={signup.accountType === value}
                        onClick={() => setSignup({ ...signup, accountType: value })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {signup.accountType === 'create_fleet' && (
                  <div className="field">
                    <label htmlFor="signup-fleet-name">Fleet name</label>
                    <input
                      id="signup-fleet-name"
                      type="text"
                      placeholder="e.g. TL Logistics"
                      className={fieldErrors.fleetName ? 'has-error' : ''}
                      value={signup.fleetName}
                      onChange={(e) => setSignup({ ...signup, fleetName: e.target.value })}
                    />
                    {fieldErrors.fleetName && <span className="field-error">{fieldErrors.fleetName}</span>}
                    <span className="field-hint">
                      You'll get a join code afterward to invite your drivers.
                    </span>
                  </div>
                )}

                {signup.accountType === 'join_fleet' && (
                  <div className="field">
                    <label htmlFor="signup-join-code">Fleet join code</label>
                    <input
                      id="signup-join-code"
                      type="text"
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

                <div className="field-row field-row--plate">
                  <div className="field">
                    <label htmlFor="signup-plate">License plate (optional)</label>
                    <input
                      id="signup-plate"
                      type="text"
                      placeholder="e.g. 7ABC123"
                      value={signup.licensePlate}
                      onChange={(e) =>
                        setSignup({ ...signup, licensePlate: e.target.value.toUpperCase() })
                      }
                    />
                  </div>

                  <div className="field field--state">
                    <label htmlFor="signup-plate-state">State</label>
                    <select
                      id="signup-plate-state"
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

                {signup.licensePlate.trim() && (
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
                    <label htmlFor="signup-password">Password</label>
                    <input
                      id="signup-password"
                      type="password"
                      autoComplete="new-password"
                      className={fieldErrors.password ? 'has-error' : ''}
                      value={signup.password}
                      onChange={(e) => setSignup({ ...signup, password: e.target.value })}
                    />
                    {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
                  </div>

                  <div className="field">
                    <label htmlFor="signup-confirm">Confirm</label>
                    <input
                      id="signup-confirm"
                      type="password"
                      autoComplete="new-password"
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
                    checked={signup.agreeToTerms}
                    onChange={(e) => setSignup({ ...signup, agreeToTerms: e.target.checked })}
                  />
                  <label htmlFor="signup-terms" style={{ margin: 0 }}>
                    I agree to the terms of service and privacy policy.
                    {fieldErrors.agreeToTerms && (
                      <span className="field-error">{fieldErrors.agreeToTerms}</span>
                    )}
                  </label>
                </div>
              </>
            )}

            <button type="submit" className="auth-submit" disabled={submitting}>
              {submitting
                ? mode === 'login'
                  ? 'Logging in\u2026'
                  : 'Creating account\u2026'
                : mode === 'login'
                ? 'Log in'
                : 'Create account'}
            </button>
          </form>

          <div className="auth-switch">
            {mode === 'login' ? (
              <>
                New to Tollify?{' '}
                <button type="button" onClick={() => switchMode('signup')}>
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button type="button" onClick={() => switchMode('login')}>
                  Log in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}