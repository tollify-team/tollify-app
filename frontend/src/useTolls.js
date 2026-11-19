import { useCallback, useEffect, useState } from 'react';


const REQUEST_TIMEOUT_MS = 10000;
const SIMULATION_KEY = 'tollify:toll-api-simulation';

// enable when running the dev server
function simulatedFailure(path) {
  if (!import.meta.env.DEV || path !== '/tolls/') {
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
    return 'Your session expired. Please log in again.';
  }

  if (status === 429) {
    return 'The toll service is receiving too many requests. Please try again shortly.';
  }

  if (status >= 500) {
    return 'The toll service is temporarily unavailable. Your toll information may be out of date. Please try again.';
  }

  return 'Could not retrieve toll information. Please try again.';
}



async function fetchJson(
  apiBaseUrl,
  path,
  { validateTolls = false } = {}
) {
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
      'The toll service returned invalid information. We are not displaying potentially incorrect toll data.'
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

  let response;

  try {
    response = await fetch(`${apiBaseUrl}/api${path}`, {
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

  if (!response.ok) {
    throw new Error(errorForStatus(response.status));
  }

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error(
      'The toll service returned an unreadable response. Please try again.'
    );
  }

  if (validateTolls) {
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
        'The toll service returned invalid information. We are not displaying potentially incorrect toll data.'
      );
    }

    return rows;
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

const NOTIFICATION_TITLES = {
  payment_due: 'Payment due soon',
  payment_overdue: 'Payment overdue',
  payment_confirmed: 'Payment confirmed',
  new_toll: 'New toll detected',
  dispute_update: 'Toll report update',
};

function formatNotification(n) {
  const isWarning = n.type === 'payment_due' || n.type === 'payment_overdue';
  return {
    id: n.id,
    type: isWarning ? 'warning' : 'new',
    title: NOTIFICATION_TITLES[n.type] || 'New toll detected',
    message: n.message,
  };
}

export function useTolls(apiBaseUrl = '') {
  const [tolls, setTolls] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');


  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');

    // Clear previous data so stale tolls are not displayed.
    setTolls([]);
    setAlerts([]);

    try {
      const tollData = await fetchJson(
        apiBaseUrl,
        '/tolls/',
        { validateTolls: true }
      );

      setTolls(tollData);

      // A notification failure should not hide valid toll data.
      try {
        const notifData = await fetchJson(
          apiBaseUrl,
          '/notifications/'
        );

        const notifList = Array.isArray(notifData)
          ? notifData
          : notifData?.results;

        setAlerts(
          Array.isArray(notifList)
            ? notifList.map(formatNotification)
            : []
        );
      } catch {
        setAlerts([]);
      }
    } catch (err) {
      setTolls([]);
      setLoadError(
        err.message || 'Could not load toll information.'
      );
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);


  useEffect(() => {
    load();
  }, [load]);

  const syncTolls = useCallback(async () => {
    setSyncing(true);
    setSyncError('');
    try {
      const csrfToken = await getCsrfToken(apiBaseUrl);
      const response = await fetch(`${apiBaseUrl}/api/tolls/sync/`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify({}),
      });

      if (!response.ok) {
        throw new Error(errorForStatus(response.status));
      }

      const data = await response.json();
      await load();
      return data.new_tolls;
    } catch (err) {
      setSyncError(err.message);
      throw err;
    } finally {
      setSyncing(false);
    }
  }, [apiBaseUrl, load]);
  const markPaid = useCallback(async (id) => {
    const csrfToken = await getCsrfToken(apiBaseUrl);
    const response = await fetch(`${apiBaseUrl}/api/tolls/${id}/mark-paid/`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRFToken': csrfToken },
    });

    if (!response.ok) {
      throw new Error(errorForStatus(response.status));
    }

    // The server also says whether it emailed a receipt (receipt_emailed).
    const data = await response.json().catch(() => ({}));
    await load();
    return data;
  }, [apiBaseUrl, load]);

  // Tell Tollify a toll looks wrong. Resolves with the new report; throws an
  // Error with a readable message otherwise.
  const reportToll = useCallback(async (id, payload) => {
    const csrfToken = await getCsrfToken(apiBaseUrl);
    const response = await fetch(`${apiBaseUrl}/api/tolls/${id}/report/`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(reportErrorMessage(response.status, data));

    // Show the "Reported" badge right away, without the page's loading state.
    setTolls((list) => list.map((t) => (t.id === id ? { ...t, dispute_status: 'open' } : t)));

    // The server also created an in-app alert; refresh alerts quietly.
    fetchJson(apiBaseUrl, '/notifications/')
      .then((notifData) => {
        const list = Array.isArray(notifData) ? notifData : notifData?.results;
        if (Array.isArray(list)) setAlerts(list.map(formatNotification));
      })
      .catch(() => {});

    return data;
  }, [apiBaseUrl]);

  return {
    tolls,
    alerts,
    loading,
    loadError,
    reload: load,
    syncTolls,
    syncing,
    syncError,
    markPaid,
    reportToll,
  };
}