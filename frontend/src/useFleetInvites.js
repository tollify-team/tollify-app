import { useCallback } from 'react';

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


export function useFleetInvites(apiBaseUrl = '') {
  const sendInvites = useCallback(
    async (emails) => {
      const csrfToken = await getCsrfToken(apiBaseUrl);
      let res;
      try {
        res = await fetch(`${apiBaseUrl}/api/fleet/invites/`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': csrfToken,
          },
          body: JSON.stringify({ emails }),
        });
      } catch {
        throw new ApiError('Could not reach the server. Check your connection and try again.');
      }

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new ApiError(data.error || 'You don\u2019t have access to fleet data.');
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

      return data; // [{ email, status: 'sent'|'error', message }]
    },
    [apiBaseUrl]
  );

  return { sendInvites };
}