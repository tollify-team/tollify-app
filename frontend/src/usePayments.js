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
    const { detail, error, ...rest } = data;
    const fieldErrors = {};
    for (const [key, val] of Object.entries(rest)) {
      fieldErrors[key] = Array.isArray(val) ? val.join(' ') : String(val);
    }
    const message =
      error ||
      detail ||
      (Object.keys(fieldErrors).length ? 'Please check the highlighted details.' : GENERIC_ERROR);
    throw new ApiError(message, fieldErrors);
  }

  return data;
}

/**
 * Everything the "pay tolls" page needs from the server.
 *
 * API contract (proposed - the backend doesn't have these yet):
 *
 *   GET  /api/payments/methods/
 *        -> [{ id, type, provider, last4, is_default, exp_month?, exp_year? }]
 *
 *   POST /api/payments/tokenize/        (MOCK / DEV ONLY - see tokenizeCard)
 *        { name, number, exp_month, exp_year, cvc, zip } -> { token }
 *
 *   POST /api/payments/pay/
 *        { toll_ids: [1, 2], expected_total: "12.40", idempotency_key,
 *          payment_method_id?  |  card_token?, save_card? }
 *        -> { payments: [{ agency_id, agency_name, toll_ids, amount,
 *                          status: 'succeeded' | 'failed',
 *                          reference?, paid_at?, error? }] }
 *        One entry per agency. A declined agency is a 200 with
 *        status 'failed', not an HTTP error, so other agencies can succeed.
 */
export function usePayments(apiBaseUrl = '') {
  const [methods, setMethods] = useState([]);
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [methodsError, setMethodsError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    request(apiBaseUrl, '/api/payments/methods/')
      .then((d) => {
        if (cancelled) return;
        setMethods(Array.isArray(d) ? d : d.results ?? []);
        setMethodsError('');
      })
      .catch((e) => !cancelled && setMethodsError(e.message))
      .finally(() => !cancelled && setMethodsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, reloadKey]);

  const reloadMethods = useCallback(() => {
    setMethodsLoading(true);
    setMethodsError('');
    setReloadKey((k) => k + 1);
  }, []);

  /**
   * Turns raw card details into a one-time token.
   *
   * This posts to a mock endpoint so the flow works in development. Before
   * real money moves, replace the body of this function with your payment
   * processor's client SDK call (for example Stripe.js createPaymentMethod),
   * so card numbers go straight from the browser to the processor and never
   * pass through your Django server. The rest of the page only ever sees the
   * returned token.
   */
  const tokenizeCard = useCallback(
    async (card) => {
      const data = await request(apiBaseUrl, '/api/payments/tokenize/', {
        method: 'POST',
        body: card,
      });
      if (!data.token) throw new ApiError('We couldn\u2019t verify that card. Please try again.');
      return data.token;
    },
    [apiBaseUrl]
  );

  const payTolls = useCallback(
    async (payload) => {
      const data = await request(apiBaseUrl, '/api/payments/pay/', {
        method: 'POST',
        body: payload,
      });
      if (payload.save_card) reloadMethods();
      return data;
    },
    [apiBaseUrl, reloadMethods]
  );

  return { methods, methodsLoading, methodsError, reloadMethods, tokenizeCard, payTolls };
}