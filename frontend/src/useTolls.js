import { useCallback, useEffect, useState } from 'react';

export function useTolls(apiBaseUrl = '') {
  const [tolls, setTolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');

    try {
      const response = await fetch(`${apiBaseUrl}/api/tolls/`, {
        credentials: 'include',
        cache: 'no-store',
      });

      if (response.status === 401 || response.status === 403) {
        throw new Error('Your session expired. Please log in again.');
      }

      if (!response.ok) {
        throw new Error('Could not load toll history.');
      }

      const data = await response.json();
      setTolls(Array.isArray(data) ? data : data.results ?? []);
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