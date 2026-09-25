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

function formatNotification(n) {
  return {
    id: n.id,
    type: n.type === 'payment_due' ? 'warning' : 'new',
    title: n.type === 'payment_due' ? 'Payment due soon' : 'New toll detected',
    message: n.message,
  };
}

export function useTolls(apiBaseUrl = '') {
  // tolls stay in their raw backend shape (timestamp, agency_name,
  // vehicle_plate, lowercase status like 'paid'/'unpaid'/'pending') so
  // both Dashboard's own TollTable and TollHistoryPage can each format
  // or filter them however they need, rather than one hook baking in
  // a single display format.
  const [tolls, setTolls] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');

    try {
      const [tollData, notifData] = await Promise.all([
        fetchJson(apiBaseUrl, '/tolls/'),
        fetchJson(apiBaseUrl, '/notifications/'),
      ]);

      setTolls(Array.isArray(tollData) ? tollData : tollData.results ?? []);

      const notifList = Array.isArray(notifData) ? notifData : notifData.results ?? [];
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

  return {
    tolls,
    alerts,
    loading,
    loadError,
    reload: load,
  };
}