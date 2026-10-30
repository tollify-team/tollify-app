import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

class ApiError extends Error {
  constructor(message, fieldErrors = {}) {
    super(message);
    this.fieldErrors = fieldErrors;
  }
}

async function getCsrfToken(apiBaseUrl) {
  const response = await fetch(`${apiBaseUrl}/api/auth/csrf/`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!response.ok) throw new ApiError('Could not initialize the request.');
  const data = await response.json();
  if (!data.csrfToken) throw new ApiError('Missing CSRF token.');
  return data.csrfToken;
}

async function getJson(apiBaseUrl, path) {
  const res = await fetch(`${apiBaseUrl}${path}`, { credentials: 'include', cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || data.detail || GENERIC_ERROR);
  return data;
}

/** Just the agency list + the create call. The user list and a user's
 * vehicles both already exist via useAdminUsers (users, fetchUser) -
 * no need to duplicate those fetches here. */
export function useAdminTestToll(apiBaseUrl = '') {
  const [agencies, setAgencies] = useState([]);

  useEffect(() => {
    let cancelled = false;
    getJson(apiBaseUrl, '/api/admin/toll-agencies/')
      .then((d) => !cancelled && setAgencies(Array.isArray(d) ? d : d.results ?? []))
      .catch(() => {}); // a convenience dropdown, not required for the form to work
    return () => { cancelled = true; };
  }, [apiBaseUrl]);

  const createTestToll = useCallback(
    async (payload) => {
      const csrfToken = await getCsrfToken(apiBaseUrl);
      let res;
      try {
        res = await fetch(`${apiBaseUrl}/api/admin/tolls/create-test/`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
          body: JSON.stringify(payload),
        });
      } catch {
        throw new ApiError('Could not reach the server. Check your connection and try again.');
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new ApiError(data.error || 'You don\u2019t have admin access.');
        }
        const { detail, error, ...rest } = data;
        const fieldErrors = {};
        for (const [key, val] of Object.entries(rest)) {
          fieldErrors[key] = Array.isArray(val) ? val.join(' ') : String(val);
        }
        const message =
          error || detail ||
          (Object.keys(fieldErrors).length ? 'Please fix the highlighted fields.' : GENERIC_ERROR);
        throw new ApiError(message, fieldErrors);
      }

      return data;
    },
    [apiBaseUrl]
  );

  return { agencies, createTestToll };
}