import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

class ApiError extends Error {}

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

async function request(apiBaseUrl, path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRFToken'] = await getCsrfToken(apiBaseUrl);

  let res;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.');
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new ApiError(data.error || 'Your session expired. Please log in again.');
    }
    throw new ApiError(data.error || data.detail || GENERIC_ERROR);
  }

  return data;
}

/**
 * For drivers who belong to someone else's fleet: lets them ask the fleet
 * manager to pay a toll. The manager gets an email.
 *
 * API contract (proposed - the backend doesn't have these yet):
 *
 *   GET  /api/fleet/mine/
 *        -> { fleet_name, manager_name }       when the caller is a fleet driver
 *        -> 404                                when they aren't in a fleet
 *
 *   POST /api/fleet/pay-requests/
 *        { toll_ids: [1, 2] }  -> { requested: [1, 2] }
 *        The server should only accept tolls on the caller's own vehicles,
 *        send the manager one email per request, and ignore tolls that were
 *        already requested.
 *
 *   Optional: include `pay_requested_at` on a toll once a request exists, so
 *   the button still reads "Requested" after a page reload.
 *
 * Any failure on the first call (404, network, expired session) just means
 * "no request feature": the buttons stay hidden and nothing else breaks.
 *
 * Pass enabled=false (fleet managers, who pay directly) to skip the lookup.
 */
export function useFleetPayRequests(apiBaseUrl = '', enabled = true) {
  const [fleet, setFleet] = useState(null);

  useEffect(() => {
    if (!enabled) return undefined;

    let cancelled = false;
    request(apiBaseUrl, '/api/fleet/mine/')
      .then((data) => {
        if (cancelled) return;
        setFleet(data && (data.fleet_name || data.manager_name) ? data : null);
      })
      .catch(() => {
        if (!cancelled) setFleet(null);
      });

    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, enabled]);

  const requestPay = useCallback(
    (tollIds) =>
      request(apiBaseUrl, '/api/fleet/pay-requests/', {
        method: 'POST',
        body: { toll_ids: tollIds },
      }),
    [apiBaseUrl]
  );

  return { fleet: enabled ? fleet : null, requestPay };
}