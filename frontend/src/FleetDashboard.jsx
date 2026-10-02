import React from 'react';
import './Dashboard.css';
import './FleetDashboard.css';

export default function FleetDashboard({ user, onLogout, loggingOut, logoutError }) {
  const firstName = user?.first_name || 'Manager';

  return (
    <div className="dashboard-page">
      <aside className="dashboard-sidebar">
        <div className="dashboard-brand">
          <span className="dashboard-brand__shield">T</span>
          <span>Tollify Fleet</span>
        </div>

        <div className="sidebar-bottom">
          <button className="logout-nav" onClick={onLogout} disabled={loggingOut}>
            <span className="nav-marker" />
            {loggingOut ? 'Logging out...' : 'Log out'}
          </button>

          {logoutError && (
            <p className="logout-error" role="alert">
              {logoutError}
            </p>
          )}

          <div className="sidebar-road">
            <span />
            <span />
            <span />
          </div>

          <p>Fleet-wide toll awareness.</p>
        </div>
      </aside>

      <main className="dashboard-main fleet-placeholder">
        <h1>Fleet manager dashboard</h1>
        <p className="dashboard-subtitle">Welcome, {firstName}. More tools are coming soon.</p>
      </main>
    </div>
  );
}