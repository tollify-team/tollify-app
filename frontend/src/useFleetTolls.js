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

  return { tolls, loading, loadError, reload };
}