import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

const REQUEST_TIMEOUT_MS = 10000;
const SIMULATION_KEY = 'tollify:toll-api-simulation';

function simulatedFailure(path) {
  if (!import.meta.env.DEV || path !== '/api/fleet/tolls/') {
    return '';
  }

  try {
    return sessionStorage.getItem(SIMULATION_KEY) || '';
  } catch {
    return '';
  }
}

function errorForStatus(status) {
  if (status === 401 || status === 403) {
    return "You don't have access to fleet data.";
  }

  if (status === 429) {
    return 'The toll service is receiving too many requests. Please try again shortly.';
  }

  if (status >= 500) {
    return 'The toll service is temporarily unavailable. Fleet toll information may be out of date. Please try again.';
  }

  return GENERIC_ERROR;
}



async function getJson(apiBaseUrl, path) {
  const simulation = simulatedFailure(path);

  if (simulation === '500') {
    throw new Error(errorForStatus(503));
  }

  if (simulation === 'network') {
    throw new Error(
      'Cannot connect to the toll service. Check your connection and try again.'
    );
  }

  if (simulation === 'timeout') {
    throw new Error(
      'The toll service took too long to respond. Please try again.'
    );
  }

  if (simulation === 'invalid') {
    throw new Error(
      'The toll service returned invalid information. We are not displaying potentially incorrect fleet toll data.'
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

  let res;

  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(
        'The toll service took too long to respond. Please try again.'
      );
    }

    throw new Error(
      'Cannot connect to the toll service. Check your connection and try again.'
    );
  } finally {
    clearTimeout(timeout);
  }

  let data;

  try {
    data = await res.json();
  } catch {
    throw new Error(
      'The toll service returned an unreadable response. Please try again.'
    );
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        data?.error || errorForStatus(res.status)
      );
    }

    // Use a clear message for service outages.
    if (res.status >= 500 || res.status === 429) {
      throw new Error(errorForStatus(res.status));
    }

    throw new Error(
      data?.error || data?.detail || GENERIC_ERROR
    );
  }

  const rows = Array.isArray(data)
    ? data
    : data?.results;

  const valid =
    Array.isArray(rows) &&
    rows.every((toll) =>
      toll &&
      typeof toll === 'object' &&
      toll.id != null &&
      typeof toll.timestamp === 'string' &&
      !Number.isNaN(Date.parse(toll.timestamp)) &&
      toll.amount != null &&
      toll.amount !== '' &&
      Number.isFinite(Number(toll.amount)) &&
      Number(toll.amount) >= 0 &&
      ['paid', 'unpaid', 'pending'].includes(toll.status)
    );

  if (!valid) {
    throw new Error(
      'The toll service returned invalid information. We are not displaying potentially incorrect fleet toll data.'
    );
  }

  return rows;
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

// Turns the server's answer to POST .../report/ into a message for the dialog.
function reportErrorMessage(status, data) {
  if (status === 401 || status === 403) {
    return 'You don\u2019t have permission to report this toll. Try logging in again.';
  }
  if (status === 404) return 'We could not find that toll.';
  if (status === 409) {
    return (data && data.error) || 'This toll already has an open report.';
  }
  if (status === 400) {
    const first = data && Object.values(data).flat()[0];
    return typeof first === 'string' ? first : 'Please check your report and try again.';
  }
  return 'Could not send your report. Please try again.';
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

    // Prevent old data from appearing during a new request.
    setTolls([]);

    getJson(apiBaseUrl, '/api/fleet/tolls/')
      .then((data) => {
        if (cancelled) return;

        setTolls(data);
        setLoadError('');
      })
      .catch((error) => {
        if (cancelled) return;

        setTolls([]);
        setLoadError(
          error.message || 'Could not load fleet toll information.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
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

  // A fleet manager telling Tollify that a toll on any fleet vehicle looks wrong.
  const reportToll = useCallback(async (id, payload) => {
    const csrfToken = await getCsrfToken(apiBaseUrl);
    const response = await fetch(`${apiBaseUrl}/api/fleet/tolls/${id}/report/`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(reportErrorMessage(response.status, data));

    setTolls((list) => list.map((t) => (t.id === id ? { ...t, dispute_status: 'open' } : t)));
    return data;
  }, [apiBaseUrl]);

  return { tolls, loading, loadError, reload, markPaid, reportToll };
}