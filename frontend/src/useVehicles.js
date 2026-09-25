import { useCallback, useEffect, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

const FIELD_MAP = {
  license_plate: 'licensePlate',
  state: 'plateState',
  make: 'make',
  model: 'model',
  vehicle_class: 'vehicleClass',
  is_rental: 'isRental',
};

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

async function request(apiBaseUrl, path = '', { method = 'GET', body } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRFToken'] = await getCsrfToken(apiBaseUrl);

  let res;
  try {
    res = await fetch(`${apiBaseUrl}/api/vehicles/${path}`, {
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
      throw new ApiError('Your session expired. Please log in again.');
    }

    const fieldErrors = {};
    for (const [key, val] of Object.entries(data)) {
      if (FIELD_MAP[key]) {
        fieldErrors[FIELD_MAP[key]] = Array.isArray(val) ? val.join(' ') : String(val);
      }
    }
    const general = data.detail || (data.non_field_errors && data.non_field_errors.join(' '));
    const message =
      general ||
      (Object.keys(fieldErrors).length ? 'Please fix the highlighted fields.' : GENERIC_ERROR);
    throw new ApiError(message, fieldErrors);
  }

  return data;
}

export function useVehicles(apiBaseUrl = '') {
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await request(apiBaseUrl);
      setVehicles(Array.isArray(data) ? data : data.results ?? []);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    load();
  }, [load]);

  const addVehicle = async (payload) => {
    const created = await request(apiBaseUrl, '', { method: 'POST', body: payload });
    setVehicles((list) => [...list, created]);
    return created;
  };

  const updateVehicle = async (id, payload) => {
    const updated = await request(apiBaseUrl, `${id}/`, { method: 'PUT', body: payload });
    setVehicles((list) => list.map((v) => (v.id === id ? updated : v)));
    return updated;
  };

  const deleteVehicle = async (id) => {
    await request(apiBaseUrl, `${id}/`, { method: 'DELETE' });
    setVehicles((list) => list.filter((v) => v.id !== id));
  };

  // Toggle active status without needing to resend every other field.
  // Uses PATCH (partial update) instead of PUT, so the serializer's
  // otherwise-required fields (plate, state, vehicle_class) don't need
  // to be resent just to flip one boolean.
  const toggleActive = async (id, isActive) => {
    const updated = await request(apiBaseUrl, `${id}/`, {
      method: 'PATCH',
      body: { is_active: isActive },
    });
    setVehicles((list) => list.map((v) => (v.id === id ? updated : v)));
    return updated;
  };

  return {
    vehicles,
    loading,
    loadError,
    reload: load,
    addVehicle,
    updateVehicle,
    deleteVehicle,
    toggleActive,
  };
}