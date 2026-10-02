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
    throw new Error('Could not load analytics.');
  }

  return response.json();
}

export function useAnalytics(apiBaseUrl = '') {
  const [spending, setSpending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchJson(apiBaseUrl, '/analytics/spending/');
      setSpending(Array.isArray(data) ? data : []);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    load();
  }, [load]);

  return { spending, loading, loadError, reload: load };
}