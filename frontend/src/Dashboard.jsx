import React, { useState } from 'react';
import './Dashboard.css';

const tolls = [
    {
        id: 1,
        date: 'Sep 16, 2026',
        time: '4:32 PM',
        location: 'I-294 / Touhy Ave',
        agency: 'Illinois Tollway',
        vehicle: 'ABC-1234',
        amount: 4.75,
        status: 'Unpaid',
    },
    {
        id: 2,
        date: 'Sep 12, 2026',
        time: '11:18 AM',
        location: 'I-90 / Jane Addams',
        agency: 'Illinois Tollway',
        vehicle: 'ABC-1234',
        amount: 3.80,
        status: 'Paid',
    },
    {
        id: 3,
        date: 'Sep 8, 2026',
        time: '7:46 PM',
        location: 'Indiana Toll Road',
        agency: 'ITRCC',
        vehicle: 'ABC-1234',
        amount: 6.25,
        status: 'Due Soon',
    },
    {
        id: 4,
        date: 'Sep 2, 2026',
        time: '2:05 PM',
        location: 'Chicago Skyway',
        agency: 'Skyway',
        vehicle: 'ABC-1234',
        amount: 7.20,
        status: 'Paid',
    },
];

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

function StatusBadge({ status }) {
    const className = status.toLowerCase().replace(' ', '-');

    return (
        <span className={`status-badge status-${className}`}>
            {status}
        </span>
    );
}

export default function Dashboard({
  user,
  onLogout,
  loggingOut,
  logoutError,
}) {
    const [activePage, setActivePage] = useState('Dashboard');

    const totalThisMonth = tolls.reduce(
        (total, toll) => total + toll.amount,
        0
    );

    const unpaidTolls = tolls.filter(
        (toll) => toll.status === 'Unpaid' || toll.status === 'Due Soon'
    );

    const amountDue = unpaidTolls.reduce(
        (total, toll) => total + toll.amount,
        0
    );

    const firstName = user?.first_name || 'Driver';

    return (
        <div className="dashboard-page">

            <aside className="dashboard-sidebar">

                <div className="dashboard-brand">
                    <span className="dashboard-brand__shield">T</span>
                    <span>Tollify</span>
                </div>

                <nav className="dashboard-nav">

                    {['Dashboard', 'My Vehicles', 'Toll History', 'Alerts'].map(
                        (item) => (
                            <button
                                key={item}
                                className={activePage === item ? 'active' : ''}
                                onClick={() => setActivePage(item)}
                            >
                                <span className="nav-marker" />
                                {item}
                            </button>
                        )
                    )}

                </nav>

                <div className="sidebar-bottom">
                    <button
                        className={activePage === 'Settings' ? 'active' : ''}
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
                        <p className="dashboard-eyebrow">OVERVIEW</p>
                        <h1>Welcome back, {firstName}.</h1>
                        <p className="dashboard-subtitle">
                            Here's what's happening with your toll activity.
                        </p>
                    </div>

                    <div className="header-actions">

                        <button className="notification-button" aria-label="Notifications">
                            <span className="notification-dot" />
                            ♢
                        </button>

                        <div className="user-avatar">
                            {firstName.charAt(0).toUpperCase()}
                        </div>

                    </div>

                </header>

                <section className="vehicle-bar">

                    <div>
                        <span className="vehicle-label">ACTIVE VEHICLE</span>
                        <strong>ABC-1234</strong>
                        <span className="vehicle-state">WI</span>
                    </div>

                    <button>Change vehicle</button>

                </section>

                <section className="stat-grid">

                    <article className="stat-card">
                        <div className="stat-top">
                            <span>Tolls this month</span>
                            <span className="stat-icon">$</span>
                        </div>

                        <strong>${totalThisMonth.toFixed(2)}</strong>
                        <p>{tolls.length} toll transactions</p>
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

                        <strong>1</strong>
                        <p>vehicle currently tracked</p>
                    </article>

                </section>

                <section className="dashboard-content">

                    <div className="toll-section">

                        <div className="section-heading">
                            <div>
                                <p className="section-kicker">ACTIVITY</p>
                                <h2>Recent tolls</h2>
                            </div>

                            <button className="text-button">
                                View all
                            </button>
                        </div>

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
                                    {tolls.map((toll) => (
                                        <tr key={toll.id}>
                                            <td>
                                                <strong>{toll.date}</strong>
                                                <span>{toll.time}</span>
                                            </td>

                                            <td>
                                                <strong>{toll.location}</strong>
                                                <span>{toll.agency}</span>
                                            </td>

                                            <td>{toll.vehicle}</td>

                                            <td className="toll-amount">
                                                ${toll.amount.toFixed(2)}
                                            </td>

                                            <td>
                                                <StatusBadge status={toll.status} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                        </div>

                    </div>

                    <aside className="alerts-panel">

                        <div className="section-heading">
                            <div>
                                <p className="section-kicker">NOTIFICATIONS</p>
                                <h2>Recent alerts</h2>
                            </div>
                        </div>

                        <div className="alert-list">

                            {alerts.map((alert) => (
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

                        <button className="alert-button">
                            View all alerts
                        </button>

                    </aside>

                </section>

            </main>

        </div>
    );
}