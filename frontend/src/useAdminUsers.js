import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

class ApiError extends Error {}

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

async function request(apiBaseUrl, path = '', { method = 'GET' } = {}) {
  const headers = {};
  if (method !== 'GET') headers['X-CSRFToken'] = await getCsrfToken(apiBaseUrl);

  let res;
  try {
    res = await fetch(`${apiBaseUrl}/api/admin/users/${path}`, {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.');
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    // 401, or a 403 from the permission/CSRF layer, means the session is gone.
    // Our own deliberate refusals (e.g. "can't delete an admin") carry a `code`.
    if (res.status === 401 || (res.status === 403 && !data.code)) {
      throw new ApiError('Your session expired. Please log in again.');
    }
    throw new ApiError(data.detail || GENERIC_ERROR);
  }

  return data;
}

export function useAdminUsers(apiBaseUrl = '') {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await request(apiBaseUrl);
      setUsers(Array.isArray(data) ? data : data.results ?? []);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    load();
  }, [load]);

  const fetchUser = useCallback(
    (id) => request(apiBaseUrl, `${id}/`),
    [apiBaseUrl]
  );

  const deleteUser = async (id) => {
    await request(apiBaseUrl, `${id}/`, { method: 'DELETE' });
    setUsers((list) => list.filter((u) => u.id !== id));
  };

  return {
    users,
    loading,
    loadError,
    reload: load,
    fetchUser,
    deleteUser,
  };
}