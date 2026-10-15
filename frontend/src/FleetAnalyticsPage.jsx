//import React from 'react';
import './FleetAnalyticsPage.css';

function money(value) {
  return Number(value || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export default function FleetAnalyticsPage({dashboard }) {
  const { analytics, loading, loadError, reload } = dashboard;

  if (loading) return <p className="page-empty">Loading fleet analytics&hellip;</p>;

  if (loadError) { 
    return (
      <div className="page-empty" role="alert">
        <p>{loadError}</p>
        <button type="button" className="text-button" onClick={reload}>Try again</button>
      </div>
    );
  }

  if (!analytics) return null;

  const maxMonthly = Math.max(1, ...analytics.monthly.map((m) => m.total));
  const statusEntries = Object.entries(analytics.by_status);

  return (
    <>
      <section className="stat-grid">
        <article className="stat-card">
          <div className="stat-top"><span>Total spend</span><span className="stat-icon">$</span></div>
          <strong>{money(analytics.total_spend)}</strong>
          <p>pooled across the fleet</p>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Unpaid</span><span className="stat-icon stat-icon--yellow">!</span></div>
          <strong>{money(analytics.by_status.unpaid?.total)}</strong>
          <p>{analytics.by_status.unpaid?.count || 0} tolls need attention</p>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Vehicles</span><span className="stat-icon">V</span></div>
          <strong>{analytics.vehicle_count}</strong>
          <p>tracked fleet-wide</p>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>Members</span><span className="stat-icon">M</span></div>
          <strong>{analytics.member_count}</strong>
          <p>in this fleet</p>
        </article>
      </section>

      <section className="fleet-section">
        <div className="section-heading">
          <div><p className="section-kicker">TRENDS</p><h2>Spend by month</h2></div>
        </div>
        {analytics.monthly.length === 0 ? (
          <p className="page-empty">No toll activity yet.</p>
        ) : (
          <div className="fa-bar-chart">
            {analytics.monthly.map((m) => (
              <div className="fa-bar-row" key={m.month}>
                <span className="fa-bar-label">{m.month}</span>
                <div className="fa-bar-track">
                  <div className="fa-bar-fill" style={{ width: `${(m.total / maxMonthly) * 100}%` }} />
                </div>
                <span className="fa-bar-value">{money(m.total)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="fleet-dashboard-content">
        <div className="fleet-section fleet-activity-section">
          <div className="section-heading">
            <div><p className="section-kicker">BREAKDOWN</p><h2>Spend by member</h2></div>
          </div>
          {analytics.by_member.length === 0 ? (
            <p className="page-empty">No toll activity yet.</p>
          ) : (
            <div className="fleet-table-wrap">
              <table className="toll-table fleet-table">
                <thead><tr><th>Member</th><th>Tolls</th><th>Total</th></tr></thead>
                <tbody>
                  {analytics.by_member.map((m) => (
                    <tr key={m.user_id}>
                      <td><strong>{m.name}</strong></td>
                      <td>{m.count}</td>
                      <td className="toll-amount">{money(m.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="fleet-section fa-status-panel">
          <div className="section-heading">
            <div><p className="section-kicker">BY STATUS</p><h2>Toll status</h2></div>
          </div>
          {statusEntries.length === 0 ? (
            <p className="page-empty">No toll activity yet.</p>
          ) : (
            <div className="fa-status-list">
              {statusEntries.map(([status, d]) => (
                <div className="fa-status-row" key={status}>
                  <span className={`fleet-status fleet-status--${status}`}>
                    {status.charAt(0).toUpperCase() + status.slice(1)}
                  </span>
                  <span className="fa-status-count">{d.count}</span>
                  <strong className="fa-status-total">{money(d.total)}</strong>
                </div>
              ))}
            </div>
          )}
        </aside>
      </section>
    </>
  );
}