import React, { useState } from 'react';

export default function TollHistoryPage({
  tolls,
  vehicles,
  loading,
  loadError,
  onReload,
  onSync,
  syncing,
  syncError,
  onPay,
  onPayMultiple,
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);

  const filteredTolls = tolls.filter((toll) => {
    const matchesStatus =
      statusFilter === 'all' || toll.status === statusFilter;
    const matchesVehicle =
      vehicleFilter === 'all' ||
      String(toll.vehicle) === vehicleFilter;

    return matchesStatus && matchesVehicle;
  });

  const selectedTolls = tolls.filter(
    (toll) => selectedIds.includes(toll.id) && toll.status !== 'paid'
  );
  const selectedAgencyId = selectedTolls[0]?.toll_agency;
  const selectedTotal = selectedTolls.reduce(
    (sum, toll) => sum + Number(toll.amount),
    0
  );

  function toggleSelected(toll) {
    setSelectedIds((current) =>
      current.includes(toll.id)
        ? current.filter((id) => id !== toll.id)
        : [...current, toll.id]
    );
  }

  function formatDate(timestamp) {
    const date = new Date(timestamp);
    return {
      date: date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      time: date.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      }),
    };
  }

  function describeDue(toll) {
    if (!toll.due_date || toll.status === 'paid') return null;

    const [y, m, d] = toll.due_date.split('-').map(Number);
    const due = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Math.round((due - today) / 86400000);

    const label = due.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    if (days < 0) {
      const n = -days;
      return {
        label,
        note: `Overdue by ${n} day${n === 1 ? '' : 's'}`,
        tone: 'due-overdue',
      };
    }
    if (days === 0) {
      return { label, note: 'Due today', tone: 'due-soon' };
    }
    return {
      label,
      note: `${days} day${days === 1 ? '' : 's'} left`,
      tone: days <= 3 ? 'due-soon' : '',
    };
  }

  function formatStatus(status) {
    if (!status) return '';
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  if (loading) {
    return (
      <div className="toll-section">
        <p className="page-empty">Loading toll history...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="toll-section">
        <div className="toll-history-error">
          <p>{loadError}</p>
          <button type="button" className="text-button" onClick={onReload}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="toll-section toll-history-page">
      <div className="toll-sync-bar">
        <button
          type="button"
          className="text-button"
          onClick={onSync}
          disabled={syncing}
        >
          {syncing ? 'Syncing…' : 'Sync tolls'}
        </button>
        {syncError && (
          <span className="toll-sync-error">{syncError}</span>
        )}
      </div>

      {selectedTolls.length > 0 && (
        <div className="toll-sync-bar">
          <span>
            {selectedTolls.length} selected · ${selectedTotal.toFixed(2)}
          </span>
          <button
            type="button"
            className="pay-button"
            onClick={() => {
              onPayMultiple(selectedTolls.map((toll) => toll.id));
              setSelectedIds([]);
            }}
          >
            Pay selected tolls
          </button>
        </div>
      )}

      <div className="toll-history-controls">
        <div>
          <span className="filter-label">STATUS</span>
          <div className="filter-row">
            {['all', 'paid', 'unpaid', 'pending'].map((status) => (
              <button
                key={status}
                type="button"
                className={
                  statusFilter === status ? 'is-selected' : ''
                }
                onClick={() => {
                  setStatusFilter(status);
                  setSelectedIds([]);
                }}
              >
                {status === 'all' ? 'All' : formatStatus(status)}
              </button>
            ))}
          </div>
        </div>

        <div className="vehicle-filter">
          <label htmlFor="toll-vehicle-filter">VEHICLE</label>
          <select
            id="toll-vehicle-filter"
            value={vehicleFilter}
            onChange={(event) => {
              setVehicleFilter(event.target.value);
              setSelectedIds([]);
            }}
          >
            <option value="all">All vehicles</option>
            {vehicles.map((vehicle) => (
              <option key={vehicle.id} value={String(vehicle.id)}>
                {vehicle.license_plate} — {vehicle.state}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filteredTolls.length === 0 ? (
        <p className="page-empty">
          No toll transactions match these filters.
        </p>
      ) : (
        <div className="toll-table-wrapper">
          <table className="toll-table">
            <thead>
              <tr>
                <th>Select</th>
                <th>Date</th>
                <th>Location</th>
                <th>Vehicle</th>
                <th>Amount</th>
                <th>Due</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filteredTolls.map((toll) => {
                const formatted = formatDate(toll.timestamp);
                const status = formatStatus(toll.status);
                const due = describeDue(toll);
                const otherAgencySelected =
                  selectedAgencyId != null &&
                  String(toll.toll_agency) !==
                    String(selectedAgencyId);

                return (
                  <tr key={toll.id}>
                    <td>
                      {toll.status !== 'paid' && (
                        <input
                          type="checkbox"
                          aria-label={`Select toll at ${toll.location}`}
                          checked={selectedIds.includes(toll.id)}
                          disabled={otherAgencySelected}
                          onChange={() => toggleSelected(toll)}
                        />
                      )}
                    </td>
                    <td>
                      <strong>{formatted.date}</strong>
                      <span>{formatted.time}</span>
                    </td>
                    <td>
                      <strong>{toll.location}</strong>
                      <span>{toll.agency_name}</span>
                    </td>
                    <td>
                      <strong>{toll.vehicle_plate}</strong>
                      <span>{toll.vehicle_state}</span>
                    </td>
                    <td className="toll-amount">
                      ${Number(toll.amount).toFixed(2)}
                    </td>
                    <td className={due ? due.tone : ''}>
                      {due ? (
                        <>
                          <strong>{due.label}</strong>
                          <span>{due.note}</span>
                        </>
                      ) : (
                        <span>
                          {toll.status === 'paid' ? 'Paid' : '—'}
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className={`status-badge status-${toll.status}`}
                      >
                        {status}
                      </span>
                    </td>
                    <td>
                      {toll.status !== 'paid' && (
                        <button
                          type="button"
                          className="pay-button"
                          onClick={() => onPay(toll.id)}
                        >
                          Pay
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}