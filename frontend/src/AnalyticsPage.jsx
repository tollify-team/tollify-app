import React, { useMemo, useState } from 'react';
import './AnalyticsEnhanced.css';

const money = (value) => Number(value || 0).toLocaleString('en-US', {
  style: 'currency', currency: 'USD',
});

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'short', year: '2-digit',
  });
}

function matchesVehicle(toll, vehicle) {
  // The toll API supplies vehicle IDs and license plates in different fields.
  return String(toll.vehicle) === String(vehicle.id) ||
    (toll.vehicle_plate && toll.vehicle_plate === vehicle.license_plate);
}

// Shared UI for regular drivers and fleet managers; uses existing toll/vehicle APIs.
export function AnalyticsOverview({ tolls = [], vehicles = [], fleet = false }) {
  const [period, setPeriod] = useState('6');
  const [vehicleId, setVehicleId] = useState('all');
  const [status, setStatus] = useState('all');

  const now = new Date();
  const currentMonth = monthKey(now);
  const start = period === 'all'
    ? null
    : new Date(now.getFullYear(), now.getMonth() - Number(period) + 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const selectedVehicle = vehicles.find((v) => String(v.id) === vehicleId);

  const filteredTolls = useMemo(() => tolls.filter((toll) => {
    const date = new Date(toll.timestamp);
    return !Number.isNaN(date.getTime()) &&
      (!start || date >= start) && date < end &&
      (!selectedVehicle || matchesVehicle(toll, selectedVehicle)) &&
      (status === 'all' || toll.status === status);
  }), [tolls, period, vehicleId, status, vehicles]);

  const total = filteredTolls.reduce((sum, toll) => sum + Number(toll.amount || 0), 0);
  const outstanding = filteredTolls
    .filter((toll) => toll.status === 'unpaid' || toll.status === 'pending')
    .reduce((sum, toll) => sum + Number(toll.amount || 0), 0);
  const thisMonth = filteredTolls
    .filter((toll) => monthKey(new Date(toll.timestamp)) === currentMonth)
    .reduce((sum, toll) => sum + Number(toll.amount || 0), 0);

  const monthly = new Map();
  if (period !== 'all') {
    for (let i = Number(period) - 1; i >= 0; i--) {
      monthly.set(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)), 0);
    }
  }
  filteredTolls.forEach((toll) => {
    const key = monthKey(new Date(toll.timestamp));
    monthly.set(key, (monthly.get(key) || 0) + Number(toll.amount || 0));
  });
  const months = [...monthly.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, amount]) => ({ month, amount }));
  const maxMonth = Math.max(1, ...months.map((m) => m.amount));

  const vehicleTotals = vehicles.map((vehicle) => {
    const rows = filteredTolls.filter((toll) => matchesVehicle(toll, vehicle));
    return {
      ...vehicle,
      count: rows.length,
      total: rows.reduce((sum, toll) => sum + Number(toll.amount || 0), 0),
    };
  }).sort((a, b) => b.total - a.total);
  const maxVehicle = Math.max(1, ...vehicleTotals.map((v) => v.total));
  const statusTotals = ['paid', 'unpaid', 'pending'].map((key) => {
    const rows = filteredTolls.filter((toll) => toll.status === key);
    return {
      key,
      count: rows.length,
      total: rows.reduce((sum, toll) => sum + Number(toll.amount || 0), 0),
    };
  });

  const cards = [
    ['Total toll charges', money(total), `${filteredTolls.length} transactions`],
    ['This month', money(thisMonth), 'Within selected filters'],
    fleet
      ? ['Average per vehicle', money(vehicles.length ? total / vehicles.length : 0), `${vehicles.length} fleet vehicles`]
      : ['Monthly average', money(months.length ? total / months.length : 0), `${months.length} calendar months`],
    ['Outstanding', money(outstanding), 'Unpaid + pending'],
  ];

  return (
    <div className="ae-page">
      <section className="toll-section ae-controls">
        <div>
          <p className="section-kicker">{fleet ? 'FLEET INSIGHTS' : 'SPENDING INSIGHTS'}</p>
          <h2>Analyze toll expenses</h2>
        </div>
        <div className="ae-filters">
          <label>
            Period
            <select value={period} onChange={(event) => setPeriod(event.target.value)}>
              <option value="3">Last 3 months</option>
              <option value="6">Last 6 months</option>
              <option value="12">Last 12 months</option>
              <option value="all">All time</option>
            </select>
          </label>
          <label>
            Vehicle
            <select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}>
              <option value="all">All vehicles</option>
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={String(vehicle.id)}>
                  {vehicle.license_plate} — {vehicle.state}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
              <option value="pending">Pending</option>
            </select>
          </label>
        </div>
      </section>

      <section className="ae-stats">
        {cards.map(([label, value, detail]) => (
          <article className="stat-card" key={label}>
            <div className="stat-top"><span>{label}</span></div>
            <strong>{value}</strong>
            <p>{detail}</p>
          </article>
        ))}
      </section>

      <section className="toll-section ae-panel">
        <div className="section-heading">
          <div><p className="section-kicker">TRENDS</p><h2>Monthly toll charges</h2></div>
        </div>
        {months.length === 0 ? (
          <p className="page-empty">No transactions for this period.</p>
        ) : (
          <div className="ae-chart" aria-label="Monthly toll charges">
            {months.map((month) => (
              <div className="ae-chart-col" key={month.month}>
                <span className="ae-chart-value">{money(month.amount)}</span>
                <div className="ae-chart-track">
                  <div className="ae-chart-fill" style={{ height: `${(month.amount / maxMonth) * 100}%` }} />
                </div>
                <span className="ae-chart-label">{monthLabel(month.month)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="ae-bottom">
        <section className="toll-section ae-panel">
          <div className="section-heading">
            <div><p className="section-kicker">VEHICLES</p><h2>Charges by vehicle</h2></div>
          </div>
          {vehicleTotals.length === 0 ? (
            <p className="page-empty">No vehicles added yet.</p>
          ) : (
            <div className="ae-breakdown">
              {vehicleTotals.map((vehicle) => (
                <div className="ae-breakdown-row" key={vehicle.id}>
                  <div className="ae-breakdown-label">
                    <strong>{vehicle.license_plate}</strong>
                    <span>{[vehicle.make, vehicle.model].filter(Boolean).join(' ')} · {vehicle.count} tolls</span>
                  </div>
                  <div className="ae-track">
                    <div style={{ width: `${(vehicle.total / maxVehicle) * 100}%` }} />
                  </div>
                  <strong>{money(vehicle.total)}</strong>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="toll-section ae-panel">
          <div className="section-heading">
            <div><p className="section-kicker">BY STATUS</p><h2>Toll status</h2></div>
          </div>
          <div className="ae-status-list">
            {statusTotals.map((entry) => (
              <div className="ae-status-row" key={entry.key}>
                <span className={`status-badge status-${entry.key}`}>
                  {entry.key.charAt(0).toUpperCase() + entry.key.slice(1)}
                </span>
                <span>{entry.count} tolls</span>
                <strong>{money(entry.total)}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function AnalyticsPage({
  spending = [], tolls = [], vehicles = [], loading, loadError, onReload,
}) {
  if (loading) return <div className="toll-section"><p className="page-empty">Loading analytics…</p></div>;
  if (loadError) {
    return (
      <div className="toll-section" role="alert">
        <p>{loadError}</p>
        <button className="text-button" onClick={onReload}>Try again</button>
      </div>
    );
  }
  return (
    <>
      <AnalyticsOverview tolls={tolls} vehicles={vehicles} />
      {spending.length > 0 && tolls.length === 0 && (
        <p className="page-empty">Monthly spending is available, but detailed toll records were not returned.</p>
      )}
    </>
  );
}
