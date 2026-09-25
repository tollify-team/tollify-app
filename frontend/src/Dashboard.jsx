import React, { useState } from 'react';
import './Dashboard.css';
import VehiclesPage from './VehiclesPage';
import { useVehicles } from './useVehicles';
import TollHistoryPage from './TollHistoryPage';
import { useTolls } from './useTolls';


const alerts = [
    {
        id: 1,
        type: 'warning',
        title: 'Payment due soon',
        message: '$6.25 toll on Indiana Toll Road is due Sep 20.',
    },
    {
        id: 2,
        type: 'new',
        title: 'New toll detected',
        message: 'A $4.75 toll was posted from I-294 / Touhy Ave.',
    },
];

const NAV_ITEMS = ['Dashboard', 'My Vehicles', 'Toll History', 'Alerts'];

const PAGE_HEADERS = {
    'My Vehicles': {
        title: 'My vehicles',
        subtitle: 'Tollify watches for tolls on every plate you add here.',
    },
    'Toll History': {
        title: 'Toll history',
        subtitle: 'Every toll posted to your vehicles.',
    },
    Alerts: {
        title: 'Alerts',
        subtitle: 'Payment reminders and new toll notices.',
    },
    Settings: {
        title: 'Settings',
        subtitle: 'Review your account details.',
    },
};

function StatusBadge({ status }) {
    const className = status.toLowerCase().replace(' ', '-');

    return (
        <span className={`status-badge status-${className}`}>
            {status}
        </span>
    );
}

function TollTable({ rows }) {
  return (
    <div className="toll-table-wrapper">
      <table className="toll-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Location</th>
            <th>Vehicle</th>
            <th>Amount</th>
            <th>Status</th>
          </tr>
        </thead>

        <tbody>
          {rows.map((toll) => {
            const date = new Date(toll.timestamp);

            const formattedDate = date.toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });

            const formattedTime = date.toLocaleTimeString(undefined, {
              hour: 'numeric',
              minute: '2-digit',
            });

            const status =
              toll.status.charAt(0).toUpperCase() + toll.status.slice(1);

            return (
              <tr key={toll.id}>
                <td>
                  <strong>{formattedDate}</strong>
                  <span>{formattedTime}</span>
                </td>

                <td>
                  <strong>{toll.location}</strong>
                  <span>{toll.agency_name}</span>
                </td>

                <td>{toll.vehicle_plate}</td>

                <td className="toll-amount">
                  ${Number(toll.amount).toFixed(2)}
                </td>

                <td>
                  <StatusBadge status={status} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AlertList({ items }) {
    return (
        <div className="alert-list">
            {items.map((alert) => (
                <article
                    key={alert.id}
                    className={`alert-item alert-${alert.type}`}
                >
                    <span className="alert-indicator">
                        {alert.type === 'warning' ? '!' : '✓'}
                    </span>

                    <div>
                        <strong>{alert.title}</strong>
                        <p>{alert.message}</p>
                    </div>
                </article>
            ))}
        </div>
    );
}

function ComingSoonPage({ name }) {
    return (
        <div className="toll-section">
            <div className="section-heading">
                <h2>Coming soon</h2>
            </div>

            <p className="page-empty">
                {name} isn't available yet. We're still working on it.
            </p>
        </div>
    );
}

export default function Dashboard({
  user,
  onLogout,
  loggingOut,
  logoutError,
  apiBaseUrl = '',
}) {
    const [activePage, setActivePage] = useState('Dashboard');
    const [activeVehicleId, setActiveVehicleId] = useState(null);

    const {
        vehicles,
        loading: vehiclesLoading,
        loadError: vehiclesError,
        reload,
        addVehicle,
        updateVehicle,
        deleteVehicle,
    } = useVehicles(apiBaseUrl);

    const {
        tolls,
        loading: tollsLoading,
        loadError: tollsError,
        reload: reloadTolls,
    } = useTolls(apiBaseUrl);

    const activeVehicle =
        vehicles.find((v) => v.id === activeVehicleId) ?? vehicles[0] ?? null;

    const now = new Date();

const tollsThisMonth = tolls.filter((toll) => {
  const tollDate = new Date(toll.timestamp);

  return (
    tollDate.getMonth() === now.getMonth() &&
    tollDate.getFullYear() === now.getFullYear()
  );
});

const totalThisMonth = tollsThisMonth.reduce(
  (total, toll) => total + Number(toll.amount),
  0
);

const unpaidTolls = tolls.filter(
  (toll) => toll.status === 'unpaid' || toll.status === 'pending'
);

const amountDue = unpaidTolls.reduce(
  (total, toll) => total + Number(toll.amount),
  0
);

const recentTolls = tolls.slice(0, 4);

    const firstName = user?.first_name || 'Driver';

    function renderPage() {
        switch (activePage) {
            case 'My Vehicles':
                return (
                    <VehiclesPage
                        vehicles={vehicles}
                        loading={vehiclesLoading}
                        loadError={vehiclesError}
                        onReload={reload}
                        onAdd={addVehicle}
                        onUpdate={updateVehicle}
                        onDelete={deleteVehicle}
                        activeVehicleId={activeVehicle?.id ?? null}
                        onSelectActive={setActiveVehicleId}
                    />
                );

            case 'Toll History':
                return (
                    <TollHistoryPage
                        tolls={tolls}
                        vehicles={vehicles}
                        loading={tollsLoading}
                        loadError={tollsError}
                        onReload={reloadTolls}
                    />
                );

            case 'Alerts':
                return <ComingSoonPage name="Alerts" />;

            case 'Settings':
                return <ComingSoonPage name="Settings" />;

            default:
                return (
                    <>
                        <section className="vehicle-bar">

                            <div>
                                <span className="vehicle-label">ACTIVE VEHICLE</span>
                                {activeVehicle ? (
                                    <>
                                        <strong>{activeVehicle.license_plate}</strong>
                                        <span className="vehicle-state">{activeVehicle.state}</span>
                                    </>
                                ) : (
                                    <strong>No vehicle yet</strong>
                                )}
                            </div>

                            <button onClick={() => setActivePage('My Vehicles')}>
                                {vehicles.length ? 'Change vehicle' : 'Add vehicle'}
                            </button>

                        </section>

                        <section className="stat-grid">

                            <article className="stat-card">
                                <div className="stat-top">
                                    <span>Tolls this month</span>
                                    <span className="stat-icon">$</span>
                                </div>

                                <strong>${totalThisMonth.toFixed(2)}</strong>
                                <p>
                                    {tollsThisMonth.length}{' '}
                                    {tollsThisMonth.length === 1 ? 'toll transaction' : 'toll transactions'}
                                </p>
                            </article>

                            <article className="stat-card">
                                <div className="stat-top">
                                    <span>Amount due</span>
                                    <span className="stat-icon stat-icon--yellow">!</span>
                                </div>

                                <strong>${amountDue.toFixed(2)}</strong>
                                <p>{unpaidTolls.length} tolls need attention</p>
                            </article>

                            <article className="stat-card">
                                <div className="stat-top">
                                    <span>Vehicles</span>
                                    <span className="stat-icon">V</span>
                                </div>

                                <strong>{vehicles.length}</strong>
                                <p>
                                    {vehicles.length === 1 ? 'vehicle' : 'vehicles'} currently tracked
                                </p>
                            </article>

                        </section>

                        <section className="dashboard-content">

                            <div className="toll-section">

                                <div className="section-heading">
                                    <div>
                                        <p className="section-kicker">ACTIVITY</p>
                                        <h2>Recent tolls</h2>
                                    </div>

                                    <button
                                        className="text-button"
                                        onClick={() => setActivePage('Toll History')}
                                    >
                                        View all
                                    </button>
                                </div>

                                <TollTable rows={recentTolls} />

                            </div>

                            <aside className="alerts-panel">

                                <div className="section-heading">
                                    <div>
                                        <p className="section-kicker">NOTIFICATIONS</p>
                                        <h2>Recent alerts</h2>
                                    </div>
                                </div>

                                <AlertList items={alerts} />

                                <button
                                    className="alert-button"
                                >
                                    View all alerts
                                </button>

                            </aside>

                        </section>
                    </>
                );
        }
    }

    const eyebrow = activePage === 'Dashboard' ? 'OVERVIEW' : activePage.toUpperCase();

    const pageHeader =
        activePage === 'Dashboard'
            ? {
                  title: `Welcome back, ${firstName}.`,
                  subtitle: "Here's what's happening with your toll activity.",
              }
            : PAGE_HEADERS[activePage];

    return (
        <div className="dashboard-page">

            <aside className="dashboard-sidebar">

                <div className="dashboard-brand">
                    <span className="dashboard-brand__shield">T</span>
                    <span>Tollify</span>
                </div>

                <nav className="dashboard-nav">

                    {NAV_ITEMS.map((item) => (
                        <button
                            key={item}
                            className={activePage === item ? 'active' : ''}
                            aria-current={activePage === item ? 'page' : undefined}
                            onClick={() => setActivePage(item)}
                        >
                            <span className="nav-marker" />
                            {item}
                        </button>
                    ))}

                </nav>

                <div className="sidebar-bottom">
                    <button
                        className={activePage === 'Settings' ? 'active' : ''}
                        aria-current={activePage === 'Settings' ? 'page' : undefined}
                        onClick={() => setActivePage('Settings')}
                    >
                        <span className="nav-marker" />
                        Settings
                    </button>

                    <button
                        className="logout-nav"
                        onClick={onLogout}
                        disabled={loggingOut}
                    >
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

                    <p>Toll awareness across every road.</p>
                </div>

            </aside>

            <main className="dashboard-main">

                <header className="dashboard-header">

                    <div>
                        <p className="dashboard-eyebrow">{eyebrow}</p>
                        <h1>{pageHeader.title}</h1>
                        <p className="dashboard-subtitle">{pageHeader.subtitle}</p>
                    </div>

                    <div className="header-actions">

                        <button
                            className="notification-button"
                            aria-label="Notifications"
                        >
                            <span className="notification-dot" />
                            ♢
                        </button>

                        <div className="user-avatar">
                            {firstName.charAt(0).toUpperCase()}
                        </div>

                    </div>

                </header>

                {renderPage()}

            </main>

        </div>
    );
}