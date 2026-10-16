import React from 'react';
import { AnalyticsOverview } from './AnalyticsPage';
import './FleetAnalyticsPage.css';

function money(value) {
  return Number(value || 0).toLocaleString('en-US', {
    style: 'currency', currency: 'USD',
  });
}

export default function FleetAnalyticsPage({ dashboard, tolls = [], vehicles = [], tollsLoading = false, tollsError = '', vehiclesLoading = false, vehiclesError = '', onReloadTolls, onReloadVehicles }) {
  const { analytics, loading, loadError, reload } = dashboard;

  if (loading || tollsLoading || vehiclesLoading) {
    return <div className="toll-section"><p className="page-empty">Loading fleet analytics…</p></div>;
  }
  if (loadError || tollsError || vehiclesError) {
    return (
      <div className="toll-section" role="alert">
        <p>{loadError || tollsError || vehiclesError}</p>
        <button className="text-button" onClick={() => {
          reload();
          onReloadTolls?.();
          onReloadVehicles?.();
        }}>Try again</button>
      </div>
    );
  }
  if (!analytics) return <div className="toll-section"><p className="page-empty">No fleet analytics available.</p></div>;

  return (
    <>
      <AnalyticsOverview tolls={tolls} vehicles={vehicles} fleet />
      <section className="toll-section ae-panel ae-members">
        <div className="section-heading">
          <div>
            <p className="section-kicker">FLEET MEMBERS</p>
            <h2>Charges by member</h2>
          </div>
          <span className="ae-note">All-time fleet totals</span>
        </div>
        <p className="ae-muted">
          Member totals come from the fleet analytics API and are not affected by the filters above.
        </p>
        {analytics.by_member?.length ? (
          <div className="fleet-table-wrap">
            <table className="toll-table fleet-table">
              <thead>
                <tr><th>Member</th><th>Tolls</th><th>Total</th></tr>
              </thead>
              <tbody>
                {analytics.by_member.map((member) => (
                  <tr key={member.user_id}>
                    <td><strong>{member.name}</strong></td>
                    <td>{member.count}</td>
                    <td className="toll-amount">{money(member.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="page-empty">No member toll activity yet.</p>
        )}
        <p className="ae-muted">
          {analytics.member_count ?? 0} members · {analytics.vehicle_count ?? 0} vehicles reported by the fleet API
        </p>
      </section>
    </>
  );
}