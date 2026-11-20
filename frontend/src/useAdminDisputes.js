import { useCallback, useEffect, useMemo, useState } from 'react';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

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

/** Admin-only: every toll report, plus a way to decide one.
 *  GET   /api/admin/disputes/        -> list
 *  PATCH /api/admin/disputes/<id>/   -> { status: 'resolved'|'rejected', admin_response, void_toll? } */
export function useAdminDisputes(apiBaseUrl = '') {
  const [disputes, setDisputes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    fetch(`${apiBaseUrl}/api/admin/disputes/`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) {
          throw new Error("You don't have access to toll reports.");
        }
        if (!response.ok) throw new Error('Could not load toll reports. Please try again.');
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error('The server returned unexpected data.');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setDisputes(data);
        setLoadError('');
      })
      .catch((error) => {
        if (cancelled) return;
        setDisputes([]);
        setLoadError(error.message || GENERIC_ERROR);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, reloadKey]);

  const reload = useCallback(() => {
    setLoading(true);
    setLoadError('');
    setReloadKey((k) => k + 1);
  }, []);

  const decide = useCallback(
    async (id, status, adminResponse, voidToll = false) => {
      const csrfToken = await getCsrfToken(apiBaseUrl);
      const response = await fetch(`${apiBaseUrl}/api/admin/disputes/${id}/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
        body: JSON.stringify({ status, admin_response: adminResponse, void_toll: voidToll }),
      });
      const data = await response.json().catch(() => ({}));

      if (response.status === 409 && data.code === 'not_voidable') {
        // The toll got paid (or voided) meanwhile. The report is still open.
        reload();
        throw new Error(
          'This toll is already paid or voided, so it can\u2019t be voided. Resolve it without voiding.',
        );
      }
      if (response.status === 409) {
        // Someone else decided it first: show the current state.
        reload();
        throw new Error('This report was already decided. The list has been refreshed.');
      }
      if (response.status === 400) {
        const first = Object.values(data).flat()[0];
        throw new Error(typeof first === 'string' ? first : 'Please check your answer.');
      }
      if (!response.ok) throw new Error(GENERIC_ERROR);

      setDisputes((list) => list.map((d) => (d.id === id ? data : d)));
      return data;
    },
    [apiBaseUrl, reload],
  );

  const openCount = useMemo(
    () => disputes.filter((d) => d.status === 'open').length,
    [disputes],
  );

  return { disputes, loading, loadError, reload, decide, openCount };
}