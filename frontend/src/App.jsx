import { useEffect, useState } from 'react';
import './App.css';
import AuthPage from './AuthPage';
import Dashboard from './Dashboard';
import FleetDashboard from './FleetDashboard';
import AdminDashboard from './AdminDashboard';
import PasswordResetPage from './PasswordResetPage';

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'
).replace(/\/+$/, '');

// Forgot-password screens: /password-reset, or the emailed link's ?reset_uid&reset_token.
function readResetRoute() {
  const q = new URLSearchParams(window.location.search);
  const uid = q.get('reset_uid');
  const token = q.get('reset_token');
  const onResetPath = window.location.pathname.replace(/\/+$/, '') === '/password-reset';
  return uid && token ? { uid, token } : onResetPath ? { uid: '', token: '' } : null;
}

function App() {
  const resetRoute = readResetRoute();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function restoreSession() {
      try {
        const response = await fetch(
          `${API_BASE_URL}/api/auth/me/`,
          {
            credentials: 'include',
            cache: 'no-store',
            signal: controller.signal,
          }
        );

        if (response.status === 401) {
          setUser(null);
          return;
        }

        if (!response.ok) {
          throw new Error('Session check failed.');
        }

        const data = await response.json();

        if (!data.user) {
          throw new Error('Missing user information.');
        }

        setUser(data.user);
      } catch {
        if (!controller.signal.aborted) {
          setSessionError(
            'Could not check your session. Make sure the backend is running.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    restoreSession();

    return () => controller.abort();
  }, []);

  async function handleLogout() {
    if (loggingOut) return;

    setLoggingOut(true);
    setLogoutError('');

    try {
      const csrfResponse = await fetch(
        `${API_BASE_URL}/api/auth/csrf/`,
        {
          credentials: 'include',
          cache: 'no-store',
        }
      );

      if (!csrfResponse.ok) {
        throw new Error('CSRF request failed.');
      }

      const { csrfToken } = await csrfResponse.json();

      if (!csrfToken) {
        throw new Error('Missing CSRF token.');
      }

      const response = await fetch(
        `${API_BASE_URL}/api/auth/logout/`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-CSRFToken': csrfToken,
          },
        }
      );

      if (!response.ok) {
        throw new Error('Logout failed.');
      }

      setUser(null);
    } catch {
      setLogoutError('Could not log out. Please try again.');
    } finally {
      setLoggingOut(false);
    }
  }

  if (loading) {
    return <p role="status">Checking your session...</p>;
  }

  if (sessionError) {
    return (
      <main>
        <p role="alert">{sessionError}</p>
        <button onClick={() => window.location.reload()}>
          Retry
        </button>
      </main>
    );
  }

  if (!user && resetRoute) {
    return <PasswordResetPage apiBaseUrl={API_BASE_URL} uid={resetRoute.uid} token={resetRoute.token} />;
  }

  if (!user) {
    return (
      <AuthPage
        apiBaseUrl={API_BASE_URL}
        onAuthSuccess={(data) => {
          setLogoutError('');
          setUser(data.user);
        }}
      />
    );
  }

  const DASHBOARDS = {
    admin: AdminDashboard,
    fleet_manager: FleetDashboard,
  };
  const DashboardComponent = DASHBOARDS[user.role] || Dashboard;

  return (
    <DashboardComponent
      user={user}
      onLogout={handleLogout}
      loggingOut={loggingOut}
      logoutError={logoutError}
      apiBaseUrl={API_BASE_URL}
      onAccountDeleted={() => {
        setLogoutError('');
        setUser(null);
      }}
    />
  );
}

export default App;