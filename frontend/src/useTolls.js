import { useCallback, useEffect, useState } from 'react';

async function fetchJson(apiBaseUrl, path) {
  const response = await fetch(`${apiBaseUrl}/api${path}`, {
    credentials: 'include',
    cache: 'no-store',
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('Your session expired. Please log in again.');
  }
  if (!response.ok) {
    throw new Error('Could not load data.');
  }

  return response.json();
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

const NOTIFICATION_TITLES = {
  payment_due: 'Payment due soon',
  payment_overdue: 'Payment overdue',
  payment_confirmed: 'Payment confirmed',
  new_toll: 'New toll detected',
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

    try {
      const [tollData, notifData] = await Promise.all([
        fetchJson(apiBaseUrl, '/tolls/'),
        fetchJson(apiBaseUrl, '/notifications/'),
      ]);

      setTolls(Array.isArray(tollData) ? tollData : tollData.results ?? []);

      const notifList = Array.isArray(notifData)
        ? notifData
        : notifData.results ?? [];
      setAlerts(notifList.map(formatNotification));
    } catch (err) {
      setLoadError(err.message);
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

      if (response.status === 401 || response.status === 403) {
        throw new Error('Your session expired. Please log in again.');
      }
      if (!response.ok) {
        throw new Error('Could not sync tolls.');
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
    const response = await fetch(
      `${apiBaseUrl}/api/tolls/${id}/mark-paid/`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRFToken': csrfToken },
      }
    );

    if (response.status === 401 || response.status === 403) {
      throw new Error('Your session expired. Please log in again.');
    }
    if (!response.ok) {
      throw new Error('Could not mark this toll as paid.');
    }

    await load();
  }, [apiBaseUrl, load]);

  const markPaidBulk = useCallback(async (ids) => {
    const csrfToken = await getCsrfToken(apiBaseUrl);
    const response = await fetch(
      `${apiBaseUrl}/api/tolls/bulk-mark-paid/`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken,
        },
        body: JSON.stringify({ ids }),
      }
    );

    if (response.status === 401 || response.status === 403) {
      throw new Error('Your session expired. Please log in again.');
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Could not mark these tolls as paid.');
    }

    await load();
  }, [apiBaseUrl, load]);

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
    markPaidBulk,
  };
}