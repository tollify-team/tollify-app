import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

class ApiError extends Error {}

async function getJson(apiBaseUrl, path) {
  let res;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, { credentials: 'include', cache: 'no-store' });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.');
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new ApiError(data.error || 'You don\u2019t have access to fleet data.');
    }
    throw new ApiError(data.error || data.detail || GENERIC_ERROR);
  }

  return data;
}

export function useFleetAnalytics(apiBaseUrl = '') {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getJson(apiBaseUrl, '/api/fleet/analytics/')
      .then((d) => {
        if (cancelled) return;
        setAnalytics(d);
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

  return { analytics, loading, loadError, reload };
}