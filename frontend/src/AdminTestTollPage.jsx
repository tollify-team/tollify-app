import React, { useState } from 'react';
import './FleetMembersPage.css';
import { useAdminTestToll } from './useAdminTestToll';

const STATUS_OPTIONS = [
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'pending', label: 'Pending' },
  { value: 'paid', label: 'Paid' },
];

const SIMULATED_TOLLS = [
  { agency_name: 'Illinois Tollway', agency_state: 'IL', location: 'I-294 / Touhy Ave', amount: '2.75' },
  { agency_name: 'Illinois Tollway', agency_state: 'IL', location: 'I-90 / River Road', amount: '3.20' },
  { agency_name: 'Illinois Tollway', agency_state: 'IL', location: 'I-88 / York Road', amount: '1.90' },
  { agency_name: 'Illinois Tollway', agency_state: 'IL', location: 'I-355 / Boughton Road', amount: '2.50' },
  { agency_name: 'Illinois Tollway', agency_state: 'IL', location: 'I-294 / Cermak Road', amount: '3.75' },
];

// datetime-local wants "YYYY-MM-DDTHH:mm" in local time, no seconds/offset.
function nowForInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function fullName(u) {
  return [u.first_name, u.last_name].filter(Boolean).join(' ');
}

const EMPTY_FORM = {
  agencyName: '',
  agencyState: '',
  location: '',
  amount: '',
  status: 'unpaid',
  timestamp: nowForInput(),
  dueDate: '',
};

export default function AdminTestTollPage({ apiBaseUrl = '', users, fetchUser }) {
  const { agencies, createTestToll } = useAdminTestToll(apiBaseUrl);

  const [query, setQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);

  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehiclesError, setVehiclesError] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState(null);

  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState('');

  const q = query.trim().toLowerCase();
  const filteredUsers = !q
    ? []
    : users
        .filter((u) => fullName(u).toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
        .slice(0, 8);

  function pickUser(user) {
    setSelectedUser(user);
    setQuery('');
    setSelectedVehicleId(null);
    setVehicles([]);
    setCreated(null);
    setVehiclesLoading(true);
    setVehiclesError('');

    // Reuses the same admin user-detail endpoint the Users tab already
    // calls, rather than a separate vehicles-only request.
    fetchUser(user.id)
      .then((detail) => {
        setVehicles(detail.vehicles || []);
        if (detail.vehicles?.length === 1) setSelectedVehicleId(detail.vehicles[0].id);
      })
      .catch((e) => setVehiclesError(e.message))
      .finally(() => setVehiclesLoading(false));
  }

  function changeUser() {
    setSelectedUser(null);
    setVehicles([]);
    setSelectedVehicleId(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setFormError('');
    setCreated(null);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting || !selectedVehicleId) return;

    setSubmitting(true);
    setFormError('');
    setErrors({});
    setCreated(null);

    try {
      const toll = await createTestToll({
        vehicle: selectedVehicleId,
        agency_name: form.agencyName.trim(),
        agency_state: form.agencyState.trim().toUpperCase(),
        location: form.location.trim(),
        amount: form.amount,
        status: form.status,
        timestamp: form.timestamp ? new Date(form.timestamp).toISOString() : undefined,
        due_date: form.dueDate || null,
      });
      setCreated(toll);
      setForm({ ...EMPTY_FORM, timestamp: nowForInput() });
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSimulateActivity() {
    if (!selectedVehicleId || simulating || submitting) return;

    setSimulating(true);
    setSimulationResult('');
    setFormError('');

    let count = 0;

    try {
      for (let i = 0; i < SIMULATED_TOLLS.length; i++) {
        const sample = SIMULATED_TOLLS[i];

        const timestamp = new Date();
        timestamp.setDate(timestamp.getDate() - i);

        await createTestToll({
          vehicle: selectedVehicleId,
          ...sample,
          status: 'unpaid',
          timestamp: timestamp.toISOString(),
          due_date: null,
        });

        count++;
      }

      setSimulationResult(
        `Successfully generated ${count} simulated toll transactions.`
      );
    } catch (error) {
      setFormError(
        `Generated ${count} of ${SIMULATED_TOLLS.length} tolls. ${error.message}`
      );
    } finally {
      setSimulating(false);
    }
  }

  return (
    <section className="toll-section">
      <div className="section-heading">
        <div>
          <p className="section-kicker">ADMIN TOOLS</p>
          <h2>Send a test toll</h2>
        </div>
      </div>

      <div style={{ padding: '0 1.2rem 1.3rem' }}>
        <p className="page-empty" style={{ padding: 0, marginBottom: '1rem' }}>
          Creates a real toll on a chosen vehicle and runs it through the same alert/email
          pipeline a synced toll would - use it to test notifications end to end.
        </p>

        {!selectedUser ? (
          <div className="admin-search" style={{ maxWidth: 420 }}>
            <label className="filter-label" htmlFor="att-user-search">SEARCH</label>
            <input
              id="att-user-search"
              className="admin-input"
              type="search"
              placeholder="Name or email"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />

            {filteredUsers.length > 0 && (
              <div className="toll-table-wrapper" style={{ marginTop: '0.6rem' }}>
                <table className="toll-table admin-table">
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="admin-row" onClick={() => pickUser(u)}>
                        <td>
                          <strong>{fullName(u) || u.email}</strong>
                          {fullName(u) && <span>{u.email}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="vehicle-bar" style={{ marginBottom: '1.2rem' }}>
              <div>
                <span className="vehicle-label">SENDING TO</span>
                <strong>{fullName(selectedUser) || selectedUser.email}</strong>
              </div>
              <button type="button" onClick={changeUser}>Change user</button>
            </div>

            {vehiclesLoading && <p className="page-empty">Loading vehicles&hellip;</p>}
            {vehiclesError && (
              <p className="page-empty" role="alert">{vehiclesError}</p>
            )}

            {!vehiclesLoading && !vehiclesError && vehicles.length === 0 && (
              <p className="page-empty">This user has no vehicles to attach a toll to.</p>
            )}

            {vehicles.length > 0 && (
              <div className="fm-field" style={{ maxWidth: 420 }}>
                <label htmlFor="att-vehicle">Vehicle</label>
                <select
                  id="att-vehicle"
                  className="admin-input"
                  value={selectedVehicleId ?? ''}
                  onChange={(e) => setSelectedVehicleId(Number(e.target.value))}
                >
                  {vehicles.length > 1 && <option value="">Choose a vehicle&hellip;</option>}
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.license_plate} ({v.state})
                      {[v.make, v.model].filter(Boolean).length
                        ? ` \u2013 ${[v.make, v.model].filter(Boolean).join(' ')}`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedVehicleId && (
              <>
              <form onSubmit={handleSubmit} style={{ marginTop: '1rem' }}>
                {formError && <div className="fm-banner" role="alert">{formError}</div>}
                {created && (
                  <div className="admin-notice" role="status">
                    Test toll created and {fullName(selectedUser) || selectedUser.email} was notified.
                  </div>
                )}

                <div className="fm-field-row">
                  <div className="fm-field">
                    <label htmlFor="att-agency-name">Agency name</label>
                    <input
                      id="att-agency-name"
                      list="att-agency-list"
                      value={form.agencyName}
                      onChange={(e) => setForm({ ...form, agencyName: e.target.value })}
                      placeholder="e.g. Illinois Tollway"
                      className={errors.agency_name ? 'has-error' : ''}
                    />
                    <datalist id="att-agency-list">
                      {agencies.map((a) => (
                        <option key={a.id} value={a.name} />
                      ))}
                    </datalist>
                    {errors.agency_name && <span className="fm-error">{errors.agency_name}</span>}
                  </div>

                  <div className="fm-field" style={{ flex: '0 0 90px' }}>
                    <label htmlFor="att-agency-state">State</label>
                    <input
                      id="att-agency-state"
                      maxLength={2}
                      value={form.agencyState}
                      onChange={(e) => setForm({ ...form, agencyState: e.target.value.toUpperCase() })}
                      placeholder="IL"
                      className={errors.agency_state ? 'has-error' : ''}
                    />
                    {errors.agency_state && <span className="fm-error">{errors.agency_state}</span>}
                  </div>
                </div>

                <div className="fm-field">
                  <label htmlFor="att-location">Location</label>
                  <input
                    id="att-location"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="e.g. I-294 / Touhy Ave"
                    className={errors.location ? 'has-error' : ''}
                  />
                  {errors.location && <span className="fm-error">{errors.location}</span>}
                </div>

                <div className="fm-field-row">
                  <div className="fm-field">
                    <label htmlFor="att-amount">Amount</label>
                    <input
                      id="att-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value })}
                      placeholder="4.75"
                      className={errors.amount ? 'has-error' : ''}
                    />
                    {errors.amount && <span className="fm-error">{errors.amount}</span>}
                  </div>

                  <div className="fm-field">
                    <label htmlFor="att-status">Status</label>
                    <select
                      id="att-status"
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="fm-field-row">
                  <div className="fm-field">
                    <label htmlFor="att-timestamp">When it posted</label>
                    <input
                      id="att-timestamp"
                      type="datetime-local"
                      value={form.timestamp}
                      onChange={(e) => setForm({ ...form, timestamp: e.target.value })}
                    />
                  </div>

                  <div className="fm-field">
                    <label htmlFor="att-due-date">Due date (optional)</label>
                    <input
                      id="att-due-date"
                      type="date"
                      value={form.dueDate}
                      onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    />
                  </div>
                </div>

                  <button type="submit" className="fm-button fm-button--primary" disabled={submitting}>
                    {submitting ? 'Sending…' : 'Create test toll'}
                  </button>
              </form>
                  <div style={{ marginTop: '1.5rem' }}>
                    <h3>Simulate Toll Activity</h3>

                    <p className="page-empty" style={{ padding: 0 }}>
                      Generate five sample toll transactions for this vehicle.
                    </p>

                    <button
                      type="button"
                      className="fm-button fm-button--primary"
                      onClick={handleSimulateActivity}
                      disabled={simulating || submitting}
                    >
                      {simulating ? 'Generating tolls…' : 'Simulate Toll Activity'}
                    </button>

                    {simulationResult && (
                      <p role="status">{simulationResult}</p>
                    )}
                  </div>
                  </>
            )}
          </>
        )}
      </div>
    </section>
  );
}