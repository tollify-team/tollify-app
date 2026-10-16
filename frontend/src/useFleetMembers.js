import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

class ApiError extends Error {
  constructor(message, fieldErrors = {}) {
    super(message);
    this.fieldErrors = fieldErrors;
  }
}

async function getCsrfToken(apiBaseUrl) {
  const response = await fetch(`${apiBaseUrl}/api/auth/csrf/`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!response.ok) throw new ApiError('Could not initialize the request.');
  const data = await response.json();
  if (!data.csrfToken) throw new ApiError('Missing CSRF token.');
  return data.csrfToken;
}

async function request(apiBaseUrl, path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRFToken'] = await getCsrfToken(apiBaseUrl);

  let res;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.');
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new ApiError(data.error || 'You don\u2019t have access to fleet data.');
    }
    // DRF's default error shape: top-level {field: [msg, ...]}, or {detail/error: "..."}.
    const { detail, error, ...rest } = data;
    const fieldErrors = {};
    for (const [key, val] of Object.entries(rest)) {
      fieldErrors[key] = Array.isArray(val) ? val.join(' ') : String(val);
    }
    const message =
      error || detail ||
      (Object.keys(fieldErrors).length ? 'Please fix the highlighted fields.' : GENERIC_ERROR);
    throw new ApiError(message, fieldErrors);
  }

  return data;
}

export function useFleetMembers(apiBaseUrl = '') {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    request(apiBaseUrl, '/api/fleet/members/')
      .then((d) => {
        if (cancelled) return;
        setMembers(Array.isArray(d) ? d : d.results ?? []);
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

  const fetchMemberDetail = useCallback(
    (userId) => request(apiBaseUrl, `/api/fleet/members/${userId}/`),
    [apiBaseUrl]
  );

  const updateMember = useCallback(
    async (userId, payload) => {
      const updated = await request(apiBaseUrl, `/api/fleet/members/${userId}/`, {
        method: 'PATCH',
        body: payload,
      });
      setMembers((list) => list.map((m) => (m.id === userId ? updated : m)));
      return updated;
    },
    [apiBaseUrl]
  );

  const removeMember = useCallback(
    async (userId) => {
      await request(apiBaseUrl, `/api/fleet/members/${userId}/`, { method: 'DELETE' });
      setMembers((list) => list.filter((m) => m.id !== userId));
    },
    [apiBaseUrl]
  );

  const updateMemberVehicle = useCallback(
    async (vehicleId, payload) =>
      request(apiBaseUrl, `/api/fleet/vehicles/${vehicleId}/`, { method: 'PATCH', body: payload }),
    [apiBaseUrl]
  );

  return {
    members,
    loading,
    loadError,
    reload,
    fetchMemberDetail,
    updateMember,
    removeMember,
    updateMemberVehicle,
  };
}