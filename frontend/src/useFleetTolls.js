import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

async function getJson(apiBaseUrl, path) {
  let res;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, { credentials: 'include', cache: 'no-store' });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(data.error || 'You don\u2019t have access to fleet data.');
    }
    throw new Error(data.error || data.detail || GENERIC_ERROR);
  }

  return data;
}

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

/** Every toll across the fleet - not just the manager's own. Shape
 * matches your existing TollTransactionSerializer, so TollHistoryPage
 * works unmodified when fed this instead of the personal-scoped hook. */
export function useFleetTolls(apiBaseUrl = '') {
  const [tolls, setTolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getJson(apiBaseUrl, '/api/fleet/tolls/')
      .then((d) => {
        if (cancelled) return;
        setTolls(Array.isArray(d) ? d : d.results ?? []);
        setLoadError('');
      })
      .catch((e) => !cancelled && setLoadError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [apiBaseUrl, reloadKey]);

  const reload = useCallback(() => {
    setLoading(true);
    setLoadError('');
    setReloadKey((k) => k + 1);
  }, []);

  // A fleet manager confirming that a toll on any fleet vehicle was paid.
  const markPaid = useCallback(async (id) => {
    const csrfToken = await getCsrfToken(apiBaseUrl);
    const response = await fetch(`${apiBaseUrl}/api/fleet/tolls/${id}/mark-paid/`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRFToken': csrfToken },
    });

    if (response.status === 401 || response.status === 403) {
      throw new Error('You don\u2019t have permission to pay this toll.');
    }
    if (response.status === 404) {
      throw new Error('That toll is not part of your fleet.');
    }
    if (!response.ok) {
      throw new Error('Could not mark this toll as paid.');
    }

    // The server also says whether it emailed a receipt (receipt_emailed).
    const data = await response.json().catch(() => ({}));

    // Show the new status right away, without flashing the page's loading state.
    const updated = { ...data };
    delete updated.receipt_emailed;
    setTolls((list) => list.map((t) => (t.id === id ? { ...t, ...updated } : t)));

    return data;
  }, [apiBaseUrl]);

  return { tolls, loading, loadError, reload, markPaid };
}