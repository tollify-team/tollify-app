import React, { useMemo, useState } from 'react';
import './Dashboard.css';
import './FleetDashboard.css';

import FleetVehiclesPage from './FleetVehiclesPage';
import TollHistoryPage from './TollHistoryPage';
import FleetMembersPage from './FleetMembersPage';
import FleetAnalyticsPage from './FleetAnalyticsPage';
import FleetPayTollsPage from './FleetPayTollsPage';

import { useTolls } from './useTolls';
import { useFleetVehicles } from './useFleetVehicles';
import { useFleetTolls } from './useFleetTolls';
import { useFleetMembers } from './useFleetMembers';
import { useFleetAnalytics } from './useFleetAnalytics';
import { useFleetJoinCode } from './useFleetJoinCode';
import { useFleetInvites } from './useFleetInvites';

const NAV_ITEMS = [
  'Dashboard',
  'My Vehicles',
  'Toll History',
  'Payments',
  'Alerts',
  'Analytics',
  'Members',
];

const PAGE_HEADERS = {
  Payments: {
    title: 'Pay tolls',
    subtitle: 'Pay for yourself, one member, or everyone in your fleet.',
  },
  'My Vehicles': {
    title: 'Fleet vehicles',
    subtitle: 'Add and manage the vehicles in your fleet.',
  },
  'Toll History': {
    title: 'Fleet toll history',
    subtitle: 'Every toll posted across your fleet.',
  },
  Alerts: {
    title: 'Fleet alerts',
    subtitle: 'Payment reminders and toll notices across your fleet.',
  },
  Analytics: {
    title: 'Fleet analytics',
    subtitle: 'See how toll spending trends across your fleet.',
  },
  Members: {
    title: 'Fleet members',
    subtitle: 'View, edit, and manage the drivers in your fleet.',
  },
  Settings: {
    title: 'Settings',
    subtitle: 'Review your fleet account details.',
  },
};

function money(value) {
  return Number(value || 0).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
}

function formatDate(timestamp) {
  if (!timestamp) return '—';

  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function AlertList({ items, loading, loadError }) {
  if (loading) {
    return <p className="page-empty">Loading alerts&hellip;</p>;
  }

  if (loadError) {
    return <p className="page-empty">{loadError}</p>;
  }

  if (items.length === 0) {
    return <p className="page-empty">No alerts right now.</p>;
  }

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

export default function FleetDashboard({
  user,
  onLogout,
  loggingOut,
  logoutError,
  apiBaseUrl = '',
}) {
  const [activePage, setActivePage] = useState('Dashboard');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const firstName = user?.first_name || 'Manager';

  const {
    vehicles,
    loading: vehiclesLoading,
    loadError: vehiclesError,
    reload: reloadVehicles,
    updateVehicle,
  } = useFleetVehicles(apiBaseUrl);

  // Fleet-wide tolls - powers the overview stats below AND the Toll
  // History tab, since both already read from this same `tolls` variable.
  const {
    tolls,
    loading: tollsLoading,
    loadError: tollsError,
    reload: reloadTolls,
  } = useFleetTolls(apiBaseUrl);

  // Alerts stay on the existing personal-scoped hook (unchanged scope -
  // not part of this request, and useTolls.js's internals aren't
  // available here to safely widen).
  const {
    alerts,
    loading: alertsLoading,
    loadError: alertsError,
  } = useTolls(apiBaseUrl);

  const fleetMembers = useFleetMembers(apiBaseUrl);
  const fleetAnalytics = useFleetAnalytics(apiBaseUrl);
  const fleetJoinCode = useFleetJoinCode(apiBaseUrl);
  const fleetInvites = useFleetInvites(apiBaseUrl);

  const activeVehicles = vehicles.filter(
    (vehicle) => vehicle.is_active
  );

  const now = new Date();

  const tollsThisMonth = tolls.filter((toll) => {
    const date = new Date(toll.timestamp);

    return (
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear()
    );
  });

  const totalThisMonth = tollsThisMonth.reduce(
    (sum, toll) => sum + Number(toll.amount || 0),
    0
  );

  const tollsNeedingAttention = tolls.filter(
    (toll) =>
      toll.status === 'unpaid' ||
      toll.status === 'pending'
  );

  const amountDue = tollsNeedingAttention.reduce(
    (sum, toll) => sum + Number(toll.amount || 0),
    0
  );

  const vehicleSummaries = useMemo(() => {
    return vehicles.map((vehicle) => {
      const vehicleTolls = tolls.filter(
        (toll) =>
          toll.vehicle_plate === vehicle.license_plate
      );

      const total = vehicleTolls.reduce(
        (sum, toll) => sum + Number(toll.amount || 0),
        0
      );

      const outstanding = vehicleTolls
        .filter(
          (toll) =>
            toll.status === 'unpaid' ||
            toll.status === 'pending'
        )
        .reduce(
          (sum, toll) => sum + Number(toll.amount || 0),
          0
        );

      return {
        ...vehicle,
        tollCount: vehicleTolls.length,
        total,
        outstanding,
      };
    });
  }, [vehicles, tolls]);

  const filteredTolls = useMemo(() => {
    return tolls
      .filter((toll) => {
        const matchesVehicle =
          vehicleFilter === 'all' ||
          toll.vehicle_plate === vehicleFilter;

        const matchesStatus =
          statusFilter === 'all' ||
          toll.status === statusFilter;

        return matchesVehicle && matchesStatus;
      })
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() -
          new Date(a.timestamp).getTime()
      );
  }, [tolls, vehicleFilter, statusFilter]);

  const recentTolls = filteredTolls.slice(0, 4);
  const recentAlerts = alerts.slice(0, 4);

  function renderFleetOverview() {
    if (vehiclesLoading || tollsLoading) {
      return (
        <p className="page-empty">
          Loading fleet activity&hellip;
        </p>
      );
    }

    if (vehiclesError || tollsError) {
      return (
        <p className="page-empty" role="alert">
          {vehiclesError || tollsError}
        </p>
      );
    }

    return (
      <>
        <section className="stat-grid">
          <article className="stat-card">
            <div className="stat-top">
              <span>Fleet vehicles</span>
              <span className="stat-icon">V</span>
            </div>

            <strong>{vehicles.length}</strong>

            <p>
              {activeVehicles.length} active of {vehicles.length}{' '}
              {vehicles.length === 1 ? 'vehicle' : 'vehicles'}
            </p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Tolls this month</span>
              <span className="stat-icon">$</span>
            </div>

            <strong>{money(totalThisMonth)}</strong>

            <p>
              {tollsThisMonth.length}{' '}
              {tollsThisMonth.length === 1
                ? 'toll transaction'
                : 'toll transactions'}
            </p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Amount due</span>
              <span className="stat-icon stat-icon--yellow">!</span>
            </div>

            <strong>{money(amountDue)}</strong>

            <p>
              {tollsNeedingAttention.length}{' '}
              {tollsNeedingAttention.length === 1
                ? 'toll needs'
                : 'tolls need'}{' '}
              attention
            </p>
          </article>
        </section>

        <section className="fleet-section">
          <div className="section-heading">
            <div>
              <p className="section-kicker">VEHICLE BREAKDOWN</p>
              <h2>Toll activity by vehicle</h2>
            </div>

            <button
              className="text-button"
              onClick={() => setActivePage('My Vehicles')}
            >
              Manage vehicles
            </button>
          </div>

          {vehicleSummaries.length === 0 ? (
            <div className="fleet-empty">
              <p>
                No vehicles have been added to this fleet yet.
              </p>

              <button
                className="fleet-add-button"
                onClick={() => setActivePage('My Vehicles')}
              >
                Add your first vehicle
              </button>
            </div>
          ) : (
            <div className="fleet-vehicle-grid">
              {vehicleSummaries.map((vehicle) => (
                <article
                  className="fleet-vehicle-card"
                  key={vehicle.id}
                >
                  <div className="fleet-vehicle-top">
                    <div>
                      <strong>{vehicle.license_plate}</strong>
                      <span>{vehicle.state}</span>
                    </div>

                    <span
                      className={`fleet-active-badge ${
                        !vehicle.is_active
                          ? 'fleet-active-badge--inactive'
                          : ''
                      }`}
                    >
                      {vehicle.is_active
                        ? 'Active'
                        : 'Inactive'}
                    </span>
                  </div>

                  <p>
                    {[vehicle.make, vehicle.model]
                      .filter(Boolean)
                      .join(' ') || 'Vehicle'}
                  </p>

                  <div className="fleet-vehicle-stats">
                    <div>
                      <span>Tolls</span>
                      <strong>{vehicle.tollCount}</strong>
                    </div>

                    <div>
                      <span>Total</span>
                      <strong>{money(vehicle.total)}</strong>
                    </div>

                    <div>
                      <span>Outstanding</span>
                      <strong>
                        {money(vehicle.outstanding)}
                      </strong>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="fleet-dashboard-content">
          <div className="fleet-section fleet-activity-section">
            <div className="fleet-activity-heading">
              <div>
                <p className="section-kicker">FLEET ACTIVITY</p>
                <h2>Recent tolls</h2>
              </div>

              <div className="fleet-activity-actions">
                <div className="fleet-filters">
                  <select
                    value={vehicleFilter}
                    onChange={(event) =>
                      setVehicleFilter(event.target.value)
                    }
                    aria-label="Filter tolls by vehicle"
                  >
                    <option value="all">All vehicles</option>

                    {vehicles.map((vehicle) => (
                      <option
                        key={vehicle.id}
                        value={vehicle.license_plate}
                      >
                        {vehicle.license_plate}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(event) =>
                      setStatusFilter(event.target.value)
                    }
                    aria-label="Filter tolls by status"
                  >
                    <option value="all">All statuses</option>
                    <option value="paid">Paid</option>
                    <option value="unpaid">Unpaid</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>

                <button
                  className="text-button"
                  onClick={() =>
                    setActivePage('Toll History')
                  }
                >
                  View all
                </button>
              </div>
            </div>

            <div className="fleet-table-wrap">
              <table className="toll-table fleet-table">
                <thead>
                  <tr>
                    <th>Vehicle</th>
                    <th>Agency / Location</th>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredTolls.length === 0 ? (
                    <tr>
                      <td
                        colSpan="5"
                        className="fleet-table-empty"
                      >
                        No toll transactions match these
                        filters.
                      </td>
                    </tr>
                  ) : (
                    recentTolls.map((toll) => (
                      <tr key={toll.id}>
                        <td>
                          <strong>
                            {toll.vehicle_plate || '—'}
                          </strong>
                        </td>

                        <td>
                          <strong>
                            {toll.agency_name ||
                              'Toll agency'}
                          </strong>

                          <span className="fleet-location">
                            {toll.location || '—'}
                          </span>
                        </td>

                        <td>
                          {formatDate(toll.timestamp)}
                        </td>

                        <td className="toll-amount">
                          {money(toll.amount)}
                        </td>

                        <td>
                          <span
                            className={`fleet-status fleet-status--${toll.status}`}
                          >
                            {toll.status
                              ? toll.status
                                  .charAt(0)
                                  .toUpperCase() +
                                toll.status.slice(1)
                              : 'Unknown'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <aside className="alerts-panel fleet-alerts-panel">
            <div className="section-heading">
              <div>
                <p className="section-kicker">
                  NOTIFICATIONS
                </p>
                <h2>Recent alerts</h2>
              </div>
            </div>

            <AlertList
              items={recentAlerts}
              loading={alertsLoading}
              loadError={alertsError}
            />

            <button
              className="alert-button"
              onClick={() => setActivePage('Alerts')}
            >
              View all alerts
            </button>
          </aside>
        </section>
      </>
    );
  }

  function renderPage() {
    switch (activePage) {
      case 'My Vehicles':
        return (
          <FleetVehiclesPage
            vehicles={vehicles}
            loading={vehiclesLoading}
            loadError={vehiclesError}
            onReload={reloadVehicles}
            onUpdate={updateVehicle}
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

      case 'Payments':
        return (
          <FleetPayTollsPage
            apiBaseUrl={apiBaseUrl}
            user={user}
            tolls={tolls}
            vehicles={vehicles}
            members={fleetMembers.members}
            loading={tollsLoading || vehiclesLoading || fleetMembers.loading}
            loadError={tollsError || vehiclesError || fleetMembers.loadError}
            onReload={() => {
              reloadTolls();
              reloadVehicles();
              fleetMembers.reload();
            }}
            onPaid={reloadTolls}
          />
        );

      case 'Alerts':
        return (
          <aside className="alerts-panel alerts-panel--page">
            <div className="section-heading">
              <div>
                <p className="section-kicker">
                  NOTIFICATIONS
                </p>
                <h2>Fleet alerts</h2>
              </div>
            </div>

            <AlertList
              items={alerts}
              loading={alertsLoading}
              loadError={alertsError}
            />
          </aside>
        );

      case 'Analytics':
        return <FleetAnalyticsPage apiBaseUrl={apiBaseUrl} dashboard={fleetAnalytics} />;

      case 'Members':
        return <FleetMembersPage dashboard={fleetMembers} joinCode={fleetJoinCode} invites={fleetInvites} />;

      case 'Settings':
        return <ComingSoonPage name="Settings" />;

      default:
        return renderFleetOverview();
    }
  }

  const pageHeader =
    activePage === 'Dashboard'
      ? {
          eyebrow: 'FLEET OVERVIEW',
          title: `Welcome back, ${firstName}.`,
          subtitle:
            "Here's what's happening across your fleet.",
        }
      : {
          eyebrow: activePage.toUpperCase(),
          ...PAGE_HEADERS[activePage],
        };

  return (
    <div className="dashboard-page">
      <aside className="dashboard-sidebar">
        <div className="dashboard-brand">
          <span className="dashboard-brand__shield">T</span>
          <span>Tollify Fleet</span>
        </div>

        <nav className="dashboard-nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item}
              className={
                activePage === item ? 'active' : ''
              }
              aria-current={
                activePage === item
                  ? 'page'
                  : undefined
              }
              onClick={() => setActivePage(item)}
            >
              <span className="nav-marker" />
              {item}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button
            className={
              activePage === 'Settings' ? 'active' : ''
            }
            aria-current={
              activePage === 'Settings'
                ? 'page'
                : undefined
            }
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
            {loggingOut
              ? 'Logging out...'
              : 'Log out'}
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

      <main className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <p className="dashboard-eyebrow">
              {pageHeader.eyebrow}
            </p>

            <h1>{pageHeader.title}</h1>

            <p className="dashboard-subtitle">
              {pageHeader.subtitle}
            </p>
          </div>

          <div className="header-actions">
            <button
              className="notification-button"
              aria-label="Notifications"
              onClick={() => setActivePage('Alerts')}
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
import React, { useMemo, useState } from 'react';
import './Dashboard.css';
import './FleetDashboard.css';

import FleetVehiclesPage from './FleetVehiclesPage';
import TollHistoryPage from './TollHistoryPage';
import FleetMembersPage from './FleetMembersPage';
import FleetAnalyticsPage from './FleetAnalyticsPage';
import FleetSettingsPage from './FleetSettingsPage';
import PaymentRedirectPage from './PaymentRedirectPage';

import { useTolls } from './useTolls';
import { useFleetVehicles } from './useFleetVehicles.js';
import { useFleetTolls } from './useFleetTolls';
import { useFleetMembers } from './useFleetMembers';
import { useFleetAnalytics } from './useFleetAnalytics';
import { useFleetJoinCode } from './useFleetJoinCode';
import { useFleetInvites } from './useFleetInvites';

import TollApiError from './TollApiError';

const NAV_ITEMS = [
  'Dashboard',
  'My Vehicles',
  'Toll History',
  'Alerts',
  'Analytics',
  'Members',
];

const PAGE_HEADERS = {
  'My Vehicles': {
    title: 'Fleet vehicles',
    subtitle: 'Add and manage the vehicles in your fleet.',
  },
  'Toll History': {
    title: 'Fleet toll history',
    subtitle: 'Every toll posted across your fleet.',
  },
  Alerts: {
    title: 'Fleet alerts',
    subtitle: 'Payment reminders and toll notices across your fleet.',
  },
  Analytics: {
    title: 'Fleet analytics',
    subtitle: 'See how toll spending trends across your fleet.',
  },
  Members: {
    title: 'Fleet members',
    subtitle: 'View, edit, and manage the drivers in your fleet.',
  },
  Settings: {
    title: 'Settings',
    subtitle: 'Review your account and fleet details.',
  },
  'Pay Toll': {
    title: 'Pay toll',
    subtitle: "Finish paying on the agency's website, then confirm here.",
  },
};

function money(value) {
  return Number(value || 0).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
}

function formatDate(timestamp) {
  if (!timestamp) return '—';

  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function AlertList({ items, loading, loadError }) {
  if (loading) {
    return <p className="page-empty">Loading alerts&hellip;</p>;
  }

  if (loadError) {
    return <p className="page-empty">{loadError}</p>;
  }

  if (items.length === 0) {
    return <p className="page-empty">No alerts right now.</p>;
  }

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

export default function FleetDashboard({
  user,
  onLogout,
  loggingOut,
  logoutError,
  apiBaseUrl = '',
}) {
  const [activePage, setActivePage] = useState('Dashboard');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [payingTollId, setPayingTollId] = useState(null);

  const firstName = user?.first_name || 'Manager';

  const {
    vehicles,
    loading: vehiclesLoading,
    loadError: vehiclesError,
    reload: reloadVehicles,
    updateVehicle,
  } = useFleetVehicles(apiBaseUrl);

  // Fleet-wide tolls - powers the overview stats below AND the Toll
  // History tab, since both already read from this same `tolls` variable.
  const {
    tolls,
    loading: tollsLoading,
    loadError: tollsError,
    reload: reloadTolls,
    markPaid: markFleetTollPaid,
    reportToll: reportFleetToll,
  } = useFleetTolls(apiBaseUrl);

  // Alerts stay on the existing personal-scoped hook (unchanged scope -
  // not part of this request, and useTolls.js's internals aren't
  // available here to safely widen).
  const {
    alerts,
    loading: alertsLoading,
    loadError: alertsError,
  } = useTolls(apiBaseUrl);

  const fleetMembers = useFleetMembers(apiBaseUrl);
  const fleetAnalytics = useFleetAnalytics(apiBaseUrl);
  const fleetJoinCode = useFleetJoinCode(apiBaseUrl);
  const fleetInvites = useFleetInvites(apiBaseUrl);

  const activeVehicles = vehicles.filter(
    (vehicle) => vehicle.is_active
  );

  const now = new Date();

  const tollsThisMonth = tolls.filter((toll) => {
    const date = new Date(toll.timestamp);

    return (
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear()
    );
  });

  const totalThisMonth = tollsThisMonth.reduce(
    (sum, toll) => sum + Number(toll.amount || 0),
    0
  );

  const tollsNeedingAttention = tolls.filter(
    (toll) =>
      toll.status === 'unpaid' ||
      toll.status === 'pending'
  );

  const amountDue = tollsNeedingAttention.reduce(
    (sum, toll) => sum + Number(toll.amount || 0),
    0
  );

  const vehicleSummaries = useMemo(() => {
    return vehicles.map((vehicle) => {
      const vehicleTolls = tolls.filter(
        (toll) =>
          toll.vehicle_plate === vehicle.license_plate
      );

      const total = vehicleTolls.reduce(
        (sum, toll) => sum + Number(toll.amount || 0),
        0
      );

      const outstanding = vehicleTolls
        .filter(
          (toll) =>
            toll.status === 'unpaid' ||
            toll.status === 'pending'
        )
        .reduce(
          (sum, toll) => sum + Number(toll.amount || 0),
          0
        );

      return {
        ...vehicle,
        tollCount: vehicleTolls.length,
        total,
        outstanding,
      };
    });
  }, [vehicles, tolls]);

  const filteredTolls = useMemo(() => {
    return tolls
      .filter((toll) => {
        const matchesVehicle =
          vehicleFilter === 'all' ||
          toll.vehicle_plate === vehicleFilter;

        const matchesStatus =
          statusFilter === 'all' ||
          toll.status === statusFilter;

        return matchesVehicle && matchesStatus;
      })
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() -
          new Date(a.timestamp).getTime()
      );
  }, [tolls, vehicleFilter, statusFilter]);

  const recentTolls = filteredTolls.slice(0, 4);
  const recentAlerts = alerts.slice(0, 4);

  function renderFleetOverview() {
    if (vehiclesLoading || tollsLoading) {
      return (
        <p className="page-empty">
          Loading fleet activity&hellip;
        </p>
      );
    }

    if (vehiclesError || tollsError) {
      return (
        <TollApiError
          message={vehiclesError || tollsError}
          onRetry={() => {
            reloadVehicles();
            reloadTolls();
          }}
          retrying={vehiclesLoading || tollsLoading}
        />
      );
    }

    return (
      <>
        <section className="stat-grid">
          <article className="stat-card">
            <div className="stat-top">
              <span>Fleet vehicles</span>
              <span className="stat-icon">V</span>
            </div>

            <strong>{vehicles.length}</strong>

            <p>
              {activeVehicles.length} active of {vehicles.length}{' '}
              {vehicles.length === 1 ? 'vehicle' : 'vehicles'}
            </p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Tolls this month</span>
              <span className="stat-icon">$</span>
            </div>

            <strong>{money(totalThisMonth)}</strong>

            <p>
              {tollsThisMonth.length}{' '}
              {tollsThisMonth.length === 1
                ? 'toll transaction'
                : 'toll transactions'}
            </p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Amount due</span>
              <span className="stat-icon stat-icon--yellow">!</span>
            </div>

            <strong>{money(amountDue)}</strong>

            <p>
              {tollsNeedingAttention.length}{' '}
              {tollsNeedingAttention.length === 1
                ? 'toll needs'
                : 'tolls need'}{' '}
              attention
            </p>
          </article>
        </section>

        <section className="fleet-section">
          <div className="section-heading">
            <div>
              <p className="section-kicker">VEHICLE BREAKDOWN</p>
              <h2>Toll activity by vehicle</h2>
            </div>

            <button
              className="text-button"
              onClick={() => setActivePage('My Vehicles')}
            >
              Manage vehicles
            </button>
          </div>

          {vehicleSummaries.length === 0 ? (
            <div className="fleet-empty">
              <p>
                No vehicles have been added to this fleet yet.
              </p>

              <button
                className="fleet-add-button"
                onClick={() => setActivePage('My Vehicles')}
              >
                Add your first vehicle
              </button>
            </div>
          ) : (
            <div className="fleet-vehicle-grid">
              {vehicleSummaries.map((vehicle) => (
                <article
                  className="fleet-vehicle-card"
                  key={vehicle.id}
                >
                  <div className="fleet-vehicle-top">
                    <div>
                      <strong>{vehicle.license_plate}</strong>
                      <span>{vehicle.state}</span>
                    </div>

                    <span
                      className={`fleet-active-badge ${
                        !vehicle.is_active
                          ? 'fleet-active-badge--inactive'
                          : ''
                      }`}
                    >
                      {vehicle.is_active
                        ? 'Active'
                        : 'Inactive'}
                    </span>
                  </div>

                  <p>
                    {[vehicle.make, vehicle.model]
                      .filter(Boolean)
                      .join(' ') || 'Vehicle'}
                  </p>

                  <div className="fleet-vehicle-stats">
                    <div>
                      <span>Tolls</span>
                      <strong>{vehicle.tollCount}</strong>
                    </div>

                    <div>
                      <span>Total</span>
                      <strong>{money(vehicle.total)}</strong>
                    </div>

                    <div>
                      <span>Outstanding</span>
                      <strong>
                        {money(vehicle.outstanding)}
                      </strong>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="fleet-dashboard-content">
          <div className="fleet-section fleet-activity-section">
            <div className="fleet-activity-heading">
              <div>
                <p className="section-kicker">FLEET ACTIVITY</p>
                <h2>Recent tolls</h2>
              </div>

              <div className="fleet-activity-actions">
                <div className="fleet-filters">
                  <select
                    value={vehicleFilter}
                    onChange={(event) =>
                      setVehicleFilter(event.target.value)
                    }
                    aria-label="Filter tolls by vehicle"
                  >
                    <option value="all">All vehicles</option>

                    {vehicles.map((vehicle) => (
                      <option
                        key={vehicle.id}
                        value={vehicle.license_plate}
                      >
                        {vehicle.license_plate}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(event) =>
                      setStatusFilter(event.target.value)
                    }
                    aria-label="Filter tolls by status"
                  >
                    <option value="all">All statuses</option>
                    <option value="paid">Paid</option>
                    <option value="unpaid">Unpaid</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>

                <button
                  className="text-button"
                  onClick={() =>
                    setActivePage('Toll History')
                  }
                >
                  View all
                </button>
              </div>
            </div>

            <div className="fleet-table-wrap">
              <table className="toll-table fleet-table">
                <thead>
                  <tr>
                    <th>Vehicle</th>
                    <th>Agency / Location</th>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredTolls.length === 0 ? (
                    <tr>
                      <td
                        colSpan="5"
                        className="fleet-table-empty"
                      >
                        No toll transactions match these
                        filters.
                      </td>
                    </tr>
                  ) : (
                    recentTolls.map((toll) => (
                      <tr key={toll.id}>
                        <td>
                          <strong>
                            {toll.vehicle_plate || '—'}
                          </strong>
                        </td>

                        <td>
                          <strong>
                            {toll.agency_name ||
                              'Toll agency'}
                          </strong>

                          <span className="fleet-location">
                            {toll.location || '—'}
                          </span>
                        </td>

                        <td>
                          {formatDate(toll.timestamp)}
                        </td>

                        <td className="toll-amount">
                          {money(toll.amount)}
                        </td>

                        <td>
                          <span
                            className={`fleet-status fleet-status--${toll.status}`}
                          >
                            {toll.status
                              ? toll.status
                                  .charAt(0)
                                  .toUpperCase() +
                                toll.status.slice(1)
                              : 'Unknown'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <aside className="alerts-panel fleet-alerts-panel">
            <div className="section-heading">
              <div>
                <p className="section-kicker">
                  NOTIFICATIONS
                </p>
                <h2>Recent alerts</h2>
              </div>
            </div>

            <AlertList
              items={recentAlerts}
              loading={alertsLoading}
              loadError={alertsError}
            />

            <button
              className="alert-button"
              onClick={() => setActivePage('Alerts')}
            >
              View all alerts
            </button>
          </aside>
        </section>
      </>
    );
  }

  function renderPage() {
    switch (activePage) {
      case 'My Vehicles':
        return (
          <FleetVehiclesPage
            vehicles={vehicles}
            loading={vehiclesLoading}
            loadError={vehiclesError}
            onReload={reloadVehicles}
            onUpdate={updateVehicle}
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
            onPay={(id) => {
              setPayingTollId(id);
              setActivePage('Pay Toll');
            }}
            onReport={reportFleetToll}
          />
        );

      case 'Pay Toll':
        return (
          <PaymentRedirectPage
            toll={tolls.find((t) => t.id === payingTollId)}
            onMarkPaid={markFleetTollPaid}
            onBack={() => setActivePage('Toll History')}
            receiptMessage="A receipt has been emailed."
          />
        );

      case 'Alerts':
        return (
          <aside className="alerts-panel alerts-panel--page">
            <div className="section-heading">
              <div>
                <p className="section-kicker">
                  NOTIFICATIONS
                </p>
                <h2>Fleet alerts</h2>
              </div>
            </div>

            <AlertList
              items={alerts}
              loading={alertsLoading}
              loadError={alertsError}
            />
          </aside>
        );

      case 'Analytics':
        return <FleetAnalyticsPage apiBaseUrl={apiBaseUrl} dashboard={fleetAnalytics} />;

      case 'Members':
        return <FleetMembersPage dashboard={fleetMembers} joinCode={fleetJoinCode} invites={fleetInvites} />;

      case 'Settings':
        return <FleetSettingsPage user={user} joinCode={fleetJoinCode} />;

      default:
        return renderFleetOverview();
    }
  }

  const pageHeader =
    activePage === 'Dashboard'
      ? {
          eyebrow: 'FLEET OVERVIEW',
          title: `Welcome back, ${firstName}.`,
          subtitle:
            "Here's what's happening across your fleet.",
        }
      : {
          eyebrow: activePage.toUpperCase(),
          ...PAGE_HEADERS[activePage],
        };

  return (
    <div className="dashboard-page">
      <aside className="dashboard-sidebar">
        <div className="dashboard-brand">
          <span className="dashboard-brand__shield">T</span>
          <span>Tollify Fleet</span>
        </div>

        <nav className="dashboard-nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item}
              className={
                activePage === item ? 'active' : ''
              }
              aria-current={
                activePage === item
                  ? 'page'
                  : undefined
              }
              onClick={() => setActivePage(item)}
            >
              <span className="nav-marker" />
              {item}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button
            className={
              activePage === 'Settings' ? 'active' : ''
            }
            aria-current={
              activePage === 'Settings'
                ? 'page'
                : undefined
            }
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
            {loggingOut
              ? 'Logging out...'
              : 'Log out'}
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

      <main className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <p className="dashboard-eyebrow">
              {pageHeader.eyebrow}
            </p>

            <h1>{pageHeader.title}</h1>

            <p className="dashboard-subtitle">
              {pageHeader.subtitle}
            </p>
          </div>

          <div className="header-actions">
            <button
              className="notification-button"
              aria-label="Notifications"
              onClick={() => setActivePage('Alerts')}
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
