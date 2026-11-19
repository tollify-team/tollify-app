import React, { useState } from 'react';
import './Dashboard.css';
import VehiclesPage from './VehiclesPage';
import TollHistoryPage from './TollHistoryPage';
import SettingsPage from './SettingsPage';
import { useVehicles } from './useVehicles';
import { useTolls } from './useTolls';
import AnalyticsPage from './AnalyticsPage';
import { useAnalytics } from './useAnalytics';
import PaymentRedirectPage from './PaymentRedirectPage';
import PaymentHistoryPage from './PaymentHistoryPage';
import PayTollsPage from './PayTollsPage';
import TollApiError from './TollApiError';

const NAV_ITEMS = ['Dashboard', 'My Vehicles', 'Toll History', 'Alerts', 'Analytics', 'Payments', 'Payment History'];


const PAGE_HEADERS = {
    'My Vehicles': {
        title: 'My vehicles',
        subtitle: 'Tollify watches for tolls on every plate you add here.',
    },
    'Toll History': {
        title: 'Toll history',
        subtitle: 'Every toll posted to your vehicles.',
    },
    Analytics: {
        title: 'Analytics',
        subtitle: 'How your toll spending trends over time.',
    },
    Alerts: {
        title: 'Alerts',
        subtitle: 'Payment reminders and new toll notices.',
    },
    Settings: {
        title: 'Settings',
        subtitle: 'Review your account details and manage your account.',
    },
    'Pay Toll': {
        title: 'Pay toll',
        subtitle: 'Finish paying on the agency\'s website, then confirm here.',
    },
      Payments: {
        title: 'Pay tolls',
        subtitle: 'Pay agencies that have joined Tollify without leaving this page.',
    },
        'Payment History': {
        title: 'Payment history',
        subtitle: 'Every toll you\'ve paid, and when.',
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

export default function Dashboard({
    user,
    onLogout,
    loggingOut,
    logoutError,
    apiBaseUrl = '',
    onAccountDeleted,
}) {
    const [activePage, setActivePage] = useState('Dashboard');
    const [payingTollId, setPayingTollId] = useState(null);
    const {
        vehicles,
        loading: vehiclesLoading,
        loadError: vehiclesError,
        reload,
        addVehicle,
        updateVehicle,
        deleteVehicle,
        toggleActive,
    } = useVehicles(apiBaseUrl);

    const {
        tolls,
        alerts,
        loading: tollsLoading,
        loadError: tollsError,
        reload: reloadTolls,
        syncTolls,
        syncing,
        syncError,
        markPaid,
        reportToll,
    } = useTolls(apiBaseUrl);

    const {
        spending,
        loading: analyticsLoading,
        loadError: analyticsError,
        reload: reloadAnalytics,
    } = useAnalytics(apiBaseUrl);

    // Any number of vehicles can be active at once — "active" is a real,
    // persisted field on each vehicle (vehicle.is_active), not a single
    // frontend-only selection.
    const activeVehicles = vehicles.filter((v) => v.is_active);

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
                        onToggleActive={toggleActive}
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
                        onSync={syncTolls}
                        syncing={syncing}
                        syncError={syncError}
                        onPay={(id) => {
                            setPayingTollId(id);
                            setActivePage('Pay Toll');
                        }}
                        onReport={reportToll}
                    />
                );
            case 'Pay Toll':
                return (
                    <PaymentRedirectPage
                        toll={tolls.find((t) => t.id === payingTollId)}
                        onMarkPaid={markPaid}
                        onBack={() => setActivePage('Toll History')}
                    />
                );
             case 'Payments':
                return (
                    <PayTollsPage
                        apiBaseUrl={apiBaseUrl}
                        tolls={tolls}
                        loading={tollsLoading}
                        loadError={tollsError}
                        onReload={reloadTolls}
                        onPaid={reloadTolls}
                        onPayExternally={(id) => {
                            setPayingTollId(id);
                            setActivePage('Pay Toll');
                        }}
                    />
                );
            case 'Payment History':
                return (
                    <PaymentHistoryPage
                        tolls={tolls}
                        loading={tollsLoading}
                        loadError={tollsError}
                        onReload={reloadTolls}
                    />
                );
            case 'Analytics':
                return (
                    <AnalyticsPage
                        spending={spending}
                        tolls={tolls}
                        vehicles={vehicles}
                        loading={analyticsLoading || tollsLoading || vehiclesLoading}
                        loadError={analyticsError || tollsError || vehiclesError}
                        onReload={() => {
                            reloadAnalytics();
                            reloadTolls();
                            reload();
                        }}
                    />
                );
            case 'Alerts':
                return (
                    <aside className="alerts-panel alerts-panel--page">
                        <div className="section-heading">
                            <div>
                                <p className="section-kicker">NOTIFICATIONS</p>
                                <h2>All alerts</h2>
                            </div>
                        </div>
                        <AlertList items={alerts} loading={tollsLoading} loadError={tollsError} />
                    </aside>
                );

            case 'Settings':
                return (
                    <SettingsPage
                        user={user}
                        apiBaseUrl={apiBaseUrl}
                        onAccountDeleted={onAccountDeleted}
                    />
                );

            default:
                if (tollsLoading) {
                    return (
                        <p className="page-empty">
                            Loading toll information...
                        </p>
                    );
                }

                if (tollsError) {
                    return null;
                }
                return (
                    <>
                        <section className="vehicle-bar">

                            <div>
                                <span className="vehicle-label">ACTIVE VEHICLES</span>
                                {activeVehicles.length > 0 ? (
                                    activeVehicles.map((v) => (
                                        <span
                                            key={v.id}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '0.4rem',
                                                marginRight: '0.6rem',
                                            }}
                                        >
                                            <strong>{v.license_plate}</strong>
                                            <span className="vehicle-state">{v.state}</span>
                                        </span>
                                    ))
                                ) : (
                                    <strong>No active vehicles</strong>
                                )}
                            </div>

                            <button onClick={() => setActivePage('My Vehicles')}>
                                {vehicles.length ? 'Manage vehicles' : 'Add vehicle'}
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
                                    {activeVehicles.length} active of {vehicles.length}{' '}
                                    {vehicles.length === 1 ? 'vehicle' : 'vehicles'}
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

                                <AlertList items={alerts} loading={tollsLoading} loadError={tollsError} />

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

                {tollsError && !tollsLoading && activePage === 'Dashboard' && (
                    <TollApiError
                        message={tollsError}
                        onRetry={reloadTolls}
                        retrying={tollsLoading}
                    />
                )}

                {renderPage()}

            </main>

        </div>
    );
}