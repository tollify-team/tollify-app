import React, { useMemo, useState } from 'react';
import './AnalyticsEnhanced.css';

const money = (value) => Number(value || 0).toLocaleString('en-US', {
  style: 'currency', currency: 'USD',
});
const number = (value) => Number(value || 0).toLocaleString('en-US');
const percent = (value) => `${Number(value || 0).toFixed(1)}%`;

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}
function amountOf(toll) {
  const amount = Number(toll.amount);
  return Number.isFinite(amount) ? amount : 0;
}
function isOutstanding(toll) {
  return ['unpaid', 'pending'].includes(String(toll.status || '').toLowerCase());
}
// Agency IDs currently used by Tollify's seeded agency table.
// Prefer names returned by the API; this mapping resolves numeric foreign keys.
const AGENCY_NAMES = {
  1: 'Illinois Tollway',
  2: 'Indiana Toll Road',
  3: 'Chicago Skyway',
  4: 'Indiana Toll Road (ITRCC)',
  5: 'E-ZPass',
  6: 'SunPass',
};
function agencyOf(toll) {
  const raw = toll.agency_name ?? toll.toll_agency_name ?? toll.agency ??
    toll.toll_agency ?? toll.agency_id ?? toll.toll_agency_id ?? toll.authority_name ?? toll.authority;
  if (raw && typeof raw === 'object') {
    return String(raw.name ?? raw.agency_name ?? raw.title ?? AGENCY_NAMES[raw.id] ?? 'Unknown agency').trim();
  }
  const value = String(raw ?? '').trim();
  return AGENCY_NAMES[value] || value || 'Unknown agency';
}
function matchesVehicle(toll, vehicle) {
  const tollId = toll.vehicle_id ?? (typeof toll.vehicle === 'object' ? toll.vehicle?.id : toll.vehicle);
  const tollPlate = toll.vehicle_plate ?? toll.license_plate ?? toll.vehicle?.license_plate;
  return (tollId != null && String(tollId) === String(vehicle.id)) ||
    (tollPlate && String(tollPlate).trim().toUpperCase() ===
      String(vehicle.license_plate || '').trim().toUpperCase());
}
function vehicleLabel(vehicle) {
  return vehicle.license_plate || `Vehicle #${vehicle.id}`;
}
function summarize(rows) {
  const total = rows.reduce((sum, toll) => sum + amountOf(toll), 0);
  const outstanding = rows.filter(isOutstanding).reduce((sum, toll) => sum + amountOf(toll), 0);
  return { total, outstanding, count: rows.length, average: rows.length ? total / rows.length : 0 };
}
function RankedBreakdown({ title, kicker, entries, total, selected, onSelect, emptyText, description }) {
  const maximum = Math.max(1, ...entries.map((entry) => entry.total));
  return (
    <section className="toll-section ae-panel">
      <div className="section-heading">
        <div><p className="section-kicker">{kicker}</p><h2>{title}</h2></div>
        <span className="ae-note">{entries.length} {entries.length === 1 ? 'group' : 'groups'}</span>
      </div>
      {description && <p className="ae-muted">{description}</p>}
      {entries.length === 0 ? <p className="page-empty">{emptyText}</p> : (
        <div className="ae-ranking">
          {entries.map((entry, index) => (
            <button
              className={`ae-rank ${selected === entry.id ? 'ae-rank-active' : ''}`}
              key={entry.id}
              type="button"
              onClick={() => onSelect(selected === entry.id ? 'all' : entry.id)}
              aria-pressed={selected === entry.id}
              title={`Filter by ${entry.label}`}
            >
              <div className="ae-rank-main">
                <span className="ae-rank-number">{String(index + 1).padStart(2, '0')}</span>
                <div className="ae-rank-name">
                  <strong>{entry.label}</strong>
                  <span>{entry.subtitle || `${number(entry.count)} tolls`}</span>
                </div>
                <div className="ae-rank-value">
                  <strong>{money(entry.total)}</strong>
                  <span>{percent(total > 0 ? (entry.total / total) * 100 : 0)} of charges</span>
                </div>
              </div>
              <div className="ae-track"><div style={{ width: `${Math.max(0, Math.min(100, entry.total / maximum * 100))}%` }} /></div>
              <div className="ae-rank-meta">
                <span>{number(entry.count)} transactions</span>
                <span>Avg {money(entry.average)}</span>
                <span>Outstanding {money(entry.outstanding)}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

// Shared by personal and fleet analytics. All interactive figures come from the toll records passed in.
export function AnalyticsOverview({ tolls = [], vehicles = [], fleet = false }) {
  const [period, setPeriod] = useState('6');
  const [vehicleId, setVehicleId] = useState('all');
  const [agency, setAgency] = useState('all');
  const [status, setStatus] = useState('all');
  const [view, setView] = useState('vehicles');

  const now = new Date();
  const currentMonth = monthKey(now);
  const start = period === 'all' ? null :
    new Date(now.getFullYear(), now.getMonth() - Number(period) + 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const selectedVehicle = vehicles.find((vehicle) => String(vehicle.id) === vehicleId);
  const agencies = useMemo(() => [...new Set(tolls.map(agencyOf))].sort(), [tolls]);

  const filteredTolls = useMemo(() => tolls.filter((toll) => {
    const date = new Date(toll.timestamp);
    if (Number.isNaN(date.getTime()) || (start && date < start) || date >= end) return false;
    if (vehicleId !== 'all' && (!selectedVehicle || !matchesVehicle(toll, selectedVehicle))) return false;
    if (agency !== 'all' && agencyOf(toll) !== agency) return false;
    if (String(toll.status || '').toLowerCase() === 'voided') return false; // cancelled, not spending
    if (status !== 'all' && String(toll.status || '').toLowerCase() !== status) return false;
    return true;
  }), [tolls, period, vehicleId, agency, status, vehicles]);

  const summary = useMemo(() => summarize(filteredTolls), [filteredTolls]);
  const thisMonth = filteredTolls.filter((toll) => monthKey(new Date(toll.timestamp)) === currentMonth);
  const monthly = new Map();
  if (period !== 'all') {
    for (let i = Number(period) - 1; i >= 0; i--) {
      monthly.set(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)), 0);
    }
  }
  filteredTolls.forEach((toll) => {
    const key = monthKey(new Date(toll.timestamp));
    monthly.set(key, (monthly.get(key) || 0) + amountOf(toll));
  });
  const months = [...monthly.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([month, amount]) => ({ month, amount }));
  const maxMonth = Math.max(1, ...months.map((month) => month.amount));

  const vehicleTotals = vehicles.map((vehicle) => {
    const rows = filteredTolls.filter((toll) => matchesVehicle(toll, vehicle));
    return {
      id: String(vehicle.id), label: vehicleLabel(vehicle),
      subtitle: [vehicle.make, vehicle.model].filter(Boolean).join(' ') || `${rows.length} tolls`,
      ...summarize(rows),
    };
  }).sort((a, b) => b.total - a.total);

  const agencyTotals = [...new Set(filteredTolls.map(agencyOf))].map((name) => ({
    id: name, label: name, ...summarize(filteredTolls.filter((toll) => agencyOf(toll) === name)),
  })).sort((a, b) => b.total - a.total);

  const statusTotals = ['paid', 'unpaid', 'pending'].map((key) => ({
    key, ...summarize(filteredTolls.filter((toll) => String(toll.status || '').toLowerCase() === key)),
  }));
  const unmatchedCount = filteredTolls.filter((toll) =>
    !vehicles.some((vehicle) => matchesVehicle(toll, vehicle))).length;
  const leadingVehicle = vehicleTotals.find((item) => item.count > 0);
  const leadingAgency = agencyTotals[0];
  const cards = [
    ['Total toll charges', money(summary.total), `${number(summary.count)} transactions`],
    ['This month', money(summarize(thisMonth).total), 'Within selected filters'],
    ['Average toll', money(summary.average), 'Per transaction'],
    ['Outstanding', money(summary.outstanding), 'Unpaid + pending'],
  ];
  const resetFilters = () => { setPeriod('6'); setVehicleId('all'); setAgency('all'); setStatus('all'); };
  const hasFilters = period !== '6' || vehicleId !== 'all' || agency !== 'all' || status !== 'all';

  return (
    <div className="ae-page">
      <section className="toll-section ae-controls">
        <div>
          <p className="section-kicker">{fleet ? 'FLEET INTELLIGENCE' : 'SPENDING INTELLIGENCE'}</p>
          <h2>Expense analytics</h2>
          <p className="ae-muted">Explore toll charges by vehicle, agency and payment status.</p>
        </div>
        <div className="ae-filters">
          <label>Period
            <select value={period} onChange={(event) => setPeriod(event.target.value)}>
              <option value="3">Last 3 months</option><option value="6">Last 6 months</option>
              <option value="12">Last 12 months</option><option value="all">All time</option>
            </select>
          </label>
          <label>Vehicle
            <select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}>
              <option value="all">All vehicles</option>
              {vehicles.map((vehicle) => <option key={vehicle.id} value={String(vehicle.id)}>{vehicleLabel(vehicle)} — {vehicle.state}</option>)}
            </select>
          </label>
          <label>Agency
            <select value={agency} onChange={(event) => setAgency(event.target.value)}>
              <option value="all">All agencies</option>
              {agencies.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>Status
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option><option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option><option value="pending">Pending</option>
            </select>
          </label>
          {hasFilters && <button type="button" className="ae-reset" onClick={resetFilters}>Reset</button>}
        </div>
      </section>

      <section className="ae-stats">
        {cards.map(([label, value, detail]) => (
          <article className="stat-card" key={label}>
            <div className="stat-top"><span>{label}</span></div><strong>{value}</strong><p>{detail}</p>
          </article>
        ))}
      </section>

      <section className="toll-section ae-panel">
        <div className="section-heading">
          <div><p className="section-kicker">SPENDING TREND</p><h2>Monthly toll charges</h2></div>
          <span className="ae-note">{number(summary.count)} matching transactions</span>
        </div>
        {months.length === 0 ? <p className="page-empty">No transactions for this period.</p> : (
          <div className="ae-chart" aria-label="Monthly toll charges">
            {months.map((month) => (
              <div className="ae-chart-col" key={month.month}>
                <span className="ae-chart-value">{money(month.amount)}</span>
                <div className="ae-chart-track"><div className="ae-chart-fill" style={{ height: `${Math.max(0, month.amount / maxMonth * 100)}%` }} /></div>
                <span className="ae-chart-label">{monthLabel(month.month)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {summary.count > 0 && (
        <section className="ae-insights" aria-label="Spending highlights">
          <div><span>Highest-cost vehicle</span><strong>{leadingVehicle?.label || 'Unassigned'}</strong><small>{money(leadingVehicle?.total || 0)} in charges</small></div>
          <div><span>Top toll agency</span><strong>{leadingAgency?.label || 'Unknown agency'}</strong><small>{money(leadingAgency?.total || 0)} in charges</small></div>
          <div><span>Payment exposure</span><strong>{percent(summary.total > 0 ? summary.outstanding / summary.total * 100 : 0)}</strong><small>Of filtered charges outstanding</small></div>
        </section>
      )}

      <section className="ae-explorer-head">
        <div><p className="section-kicker">COST EXPLORER</p><h2>Where your toll charges come from</h2></div>
        <div className="ae-segments" aria-label="Choose breakdown">
          <button type="button" className={view === 'vehicles' ? 'active' : ''} onClick={() => setView('vehicles')}>By vehicle</button>
          <button type="button" className={view === 'agencies' ? 'active' : ''} onClick={() => setView('agencies')}>By agency</button>
        </div>
      </section>
      {view === 'vehicles' ? (
        <RankedBreakdown kicker="VEHICLE PERFORMANCE" title="Charges by vehicle" entries={vehicleTotals}
          total={summary.total} selected={vehicleId} onSelect={setVehicleId}
          emptyText="No vehicles added yet." description="Select a vehicle to focus every chart and metric on it." />
      ) : (
        <RankedBreakdown kicker="TOLL AGENCIES" title="Charges by agency" entries={agencyTotals}
          total={summary.total} selected={agency} onSelect={setAgency}
          emptyText="No agency activity for these filters." description="Select an agency to see its spending across your vehicles." />
      )}
      {unmatchedCount > 0 && <p className="ae-muted">{unmatchedCount} matching toll records could not be associated with a vehicle in this list. Their charges are included in the overall totals.</p>}

      <div className="ae-bottom">
        <section className="toll-section ae-panel">
          <div className="section-heading"><div><p className="section-kicker">CROSS-BREAKDOWN</p><h2>{vehicleId !== 'all' ? 'Agencies for selected vehicle' : agency !== 'all' ? 'Vehicles for selected agency' : 'Top agency per vehicle'}</h2></div></div>
          {vehicleId !== 'all' ? (
            agencyTotals.length ? <div className="ae-cross-list">{agencyTotals.map((item) => (
              <div className="ae-cross-row" key={item.id}><strong>{item.label}</strong><span>{number(item.count)} tolls</span><strong>{money(item.total)}</strong></div>
            ))}</div> : <p className="page-empty">No matching agency activity.</p>
          ) : agency !== 'all' ? (
            vehicleTotals.some((item) => item.count > 0) ? <div className="ae-cross-list">{vehicleTotals.filter((item) => item.count > 0).map((item) => (
              <div className="ae-cross-row" key={item.id}><strong>{item.label}</strong><span>{number(item.count)} tolls</span><strong>{money(item.total)}</strong></div>
            ))}</div> : <p className="page-empty">No matching vehicle activity.</p>
          ) : (
            vehicleTotals.some((item) => item.count > 0) ? <div className="ae-cross-list">{vehicleTotals.filter((item) => item.count > 0).map((item) => {
              const vehicle = vehicles.find((candidate) => String(candidate.id) === item.id);
              const rows = filteredTolls.filter((toll) => matchesVehicle(toll, vehicle));
              const grouped = new Map();
              rows.forEach((toll) => grouped.set(agencyOf(toll), (grouped.get(agencyOf(toll)) || 0) + amountOf(toll)));
              const top = [...grouped.entries()].sort((a, b) => b[1] - a[1])[0];
              return <div className="ae-cross-row" key={item.id}><strong>{item.label}</strong><span>{top?.[0] || 'Unknown agency'}</span><strong>{money(top?.[1] || 0)}</strong></div>;
            })}</div> : <p className="page-empty">No vehicle activity for these filters.</p>
          )}
        </section>
        <section className="toll-section ae-panel">
          <div className="section-heading"><div><p className="section-kicker">PAYMENT HEALTH</p><h2>Toll status</h2></div></div>
          <div className="ae-status-list">
            {statusTotals.map((entry) => (
              <div className="ae-status-row" key={entry.key}>
                <span className={`status-badge status-${entry.key}`}>{entry.key.charAt(0).toUpperCase() + entry.key.slice(1)}</span>
                <span>{number(entry.count)} tolls</span><strong>{money(entry.total)}</strong>
              </div>
            ))}
          </div>
          <div className="ae-health-foot"><span>Outstanding share</span><strong>{percent(summary.total > 0 ? summary.outstanding / summary.total * 100 : 0)}</strong></div>
        </section>
      </div>
    </div>
  );
}

export default function AnalyticsPage({ spending = [], tolls = [], vehicles = [], loading, loadError, onReload }) {
  if (loading) return <div className="toll-section"><p className="page-empty">Loading analytics…</p></div>;
  if (loadError) return <div className="toll-section" role="alert"><p>{loadError}</p><button className="text-button" onClick={onReload}>Try again</button></div>;
  return <>
    <AnalyticsOverview tolls={tolls} vehicles={vehicles} />
    {spending.length > 0 && tolls.length === 0 && <p className="page-empty">Monthly spending is available, but detailed toll records were not returned.</p>}
  </>;
}