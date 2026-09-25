import { useCallback, useEffect, useState } from 'react';

async function fetchJson(apiBaseUrl, path) {
  const res = await fetch(`${apiBaseUrl}/api${path}`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('Could not load toll data.');
  return res.json();
}

function formatTollRow(txn) {
  const date = new Date(txn.timestamp);
  const statusLabel =
    txn.status === 'paid' ? 'Paid' : txn.status === 'unpaid' ? 'Unpaid' : 'Due Soon';

  return {
    id: txn.id,
    date: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
    time: date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
    location: txn.location,
    agency: txn.agency_name,
    vehicle: txn.vehicle_plate,
    amount: parseFloat(txn.amount),
    status: statusLabel,
  };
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

      const tollList = Array.isArray(tollData) ? tollData : tollData.results ?? [];
      const notifList = Array.isArray(notifData) ? notifData : notifData.results ?? [];

      setTolls(tollList.map(formatTollRow));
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

  return { tolls, alerts, loading, loadError, reload: load };
}