import React, { useEffect, useState } from 'react';
import './FleetMembersPage.css';

const VEHICLE_CLASSES = [
  { value: 'passenger', label: 'Passenger car or SUV' },
  { value: 'pickup', label: 'Pickup truck' },
  { value: 'van', label: 'Van' },
  { value: 'motorcycle', label: 'Motorcycle' },
  { value: 'rv', label: 'RV or motorhome' },
  { value: 'truck', label: 'Commercial truck' },
];
const CLASS_LABELS = Object.fromEntries(VEHICLE_CLASSES.map((c) => [c.value, c.label]));

function CopyButton({ value }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API can be unavailable; fail quietly.
    }
  }

  return (
    <button type="button" className="fm-button" onClick={handleCopy}>
      {copied ? 'Copied!' : 'Copy code'}
    </button>
  );
}

function JoinCodeCard({ joinCode, invites }) {
  const { info, loading, loadError } = joinCode;

  return (
    <div className="fleet-section fm-invite-card">
      <div className="section-heading">
        <div><p className="section-kicker">GROW YOUR FLEET</p><h2>Add drivers</h2></div>
      </div>

      {loading ? (
        <p className="page-empty">Loading join code&hellip;</p>
      ) : loadError ? (
        <p className="page-empty">{loadError}</p>
      ) : (
        <div className="fm-join-code-row">
          <div>
            <span className="fm-join-code-label">JOIN CODE</span>
            <strong className="fm-join-code">{info?.join_code}</strong>
            <p>Share this with drivers so they can join {info?.name} from the sign-up page.</p>
          </div>
          <CopyButton value={info?.join_code || ''} />
        </div>
      )}

      {invites && (
        <div className="fm-invite-section">
          <InviteForm invites={invites} />
        </div>
      )}
    </div>
  );
}

function InviteForm({ invites }) {
  const { sendInvites } = invites;
  const [open, setOpen] = useState(false);
  const [emails, setEmails] = useState(['']);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [results, setResults] = useState(null);

  function updateEmail(i, value) {
    setEmails((list) => list.map((e, idx) => (idx === i ? value : e)));
  }

  function addRow() {
    setEmails((list) => [...list, '']);
  }

  function removeRow(i) {
    setEmails((list) => list.filter((_, idx) => idx !== i));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const cleaned = emails.map((em) => em.trim()).filter(Boolean);
    if (cleaned.length === 0 || sending) return;

    setSending(true);
    setFormError('');
    setResults(null);
    try {
      const res = await sendInvites(cleaned);
      setResults(res);
      if (res.every((r) => r.status === 'sent')) {
        setEmails(['']);
      }
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSending(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="fm-button fm-button--primary" onClick={() => setOpen(true)}>
        Invite by email
      </button>
    );
  }

  return (
    <div className="fm-edit-card fm-invite-form-card">
      <h4 className="fm-subheading">Invite by email</h4>
      {formError && <div className="fm-banner" role="alert">{formError}</div>}

      <form onSubmit={handleSubmit}>
        {emails.map((email, i) => (
          <div className="fm-invite-email-row" key={i}>
            <input
              type="email"
              placeholder="driver@example.com"
              value={email}
              onChange={(e) => updateEmail(i, e.target.value)}
            />
            {emails.length > 1 && (
              <button type="button" className="text-button" onClick={() => removeRow(i)}>
                Remove
              </button>
            )}
          </div>
        ))}

        <div className="fm-form-actions">
          <button type="button" className="fm-button" onClick={addRow}>
            + Add another
          </button>
          <button type="submit" className="fm-button fm-button--primary" disabled={sending}>
            {sending ? 'Sending\u2026' : 'Send invites'}
          </button>
          <button
            type="button"
            className="fm-button"
            onClick={() => {
              setOpen(false);
              setResults(null);
              setFormError('');
            }}
            disabled={sending}
          >
            Close
          </button>
        </div>
      </form>

      {results && (
        <ul className="fm-invite-results">
          {results.map((r) => (
            <li key={r.email} className={r.status === 'sent' ? 'is-sent' : 'is-error'}>
              <strong>{r.email}</strong> &mdash; {r.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function money(value) {
  return Number(value || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function formatDate(timestamp) {
  if (!timestamp) return '\u2014';
  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function MemberEditForm({ member, onSave, onCancel }) {
  const [form, setForm] = useState({
    firstName: member.first_name,
    lastName: member.last_name,
    phone: member.phone || '',
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError('');
    setErrors({});
    try {
      await onSave({
        first_name: form.firstName.trim(),
        last_name: form.lastName.trim(),
        phone: form.phone.trim(),
      });
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="fm-edit-card" onSubmit={handleSubmit}>
      {formError && <div className="fm-banner" role="alert">{formError}</div>}
      <div className="fm-field-row">
        <div className="fm-field">
          <label>First name</label>
          <input
            value={form.firstName}
            onChange={(e) => setForm({ ...form, firstName: e.target.value })}
            className={errors.first_name ? 'has-error' : ''}
          />
          {errors.first_name && <span className="fm-error">{errors.first_name}</span>}
        </div>
        <div className="fm-field">
          <label>Last name</label>
          <input
            value={form.lastName}
            onChange={(e) => setForm({ ...form, lastName: e.target.value })}
            className={errors.last_name ? 'has-error' : ''}
          />
          {errors.last_name && <span className="fm-error">{errors.last_name}</span>}
        </div>
        <div className="fm-field">
          <label>Phone</label>
          <input
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className={errors.phone ? 'has-error' : ''}
          />
          {errors.phone && <span className="fm-error">{errors.phone}</span>}
        </div>
      </div>
      <div className="fm-form-actions">
        <button type="submit" className="fm-button fm-button--primary" disabled={saving}>
          {saving ? 'Saving\u2026' : 'Save changes'}
        </button>
        <button type="button" className="fm-button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function VehicleEditForm({ vehicle, onSave, onCancel }) {
  const [form, setForm] = useState({
    make: vehicle.make || '',
    model: vehicle.model || '',
    vehicleClass: vehicle.vehicle_class,
    isRental: Boolean(vehicle.is_rental),
    isActive: vehicle.is_active !== false,
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFormError('');
    setErrors({});
    try {
      await onSave({
        make: form.make.trim(),
        model: form.model.trim(),
        vehicle_class: form.vehicleClass,
        is_rental: form.isRental,
        is_active: form.isActive,
      });
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="fm-edit-card" onSubmit={handleSubmit}>
      <h4 className="fm-subheading">
        Editing {vehicle.license_plate} ({vehicle.state})
      </h4>
      {formError && <div className="fm-banner" role="alert">{formError}</div>}
      <div className="fm-field-row">
        <div className="fm-field">
          <label>Make</label>
          <input
            value={form.make}
            onChange={(e) => setForm({ ...form, make: e.target.value })}
            className={errors.make ? 'has-error' : ''}
          />
          {errors.make && <span className="fm-error">{errors.make}</span>}
        </div>
        <div className="fm-field">
          <label>Model</label>
          <input
            value={form.model}
            onChange={(e) => setForm({ ...form, model: e.target.value })}
            className={errors.model ? 'has-error' : ''}
          />
          {errors.model && <span className="fm-error">{errors.model}</span>}
        </div>
        <div className="fm-field">
          <label>Class</label>
          <select
            value={form.vehicleClass}
            onChange={(e) => setForm({ ...form, vehicleClass: e.target.value })}
          >
            {VEHICLE_CLASSES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </div>
      </div>
      <label className="fm-check">
        <input
          type="checkbox"
          checked={form.isRental}
          onChange={(e) => setForm({ ...form, isRental: e.target.checked })}
        />
        <span>Rental vehicle</span>
      </label>
      <label className="fm-check">
        <input
          type="checkbox"
          checked={form.isActive}
          onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
        />
        <span>Active (tracked for tolls)</span>
      </label>
      <div className="fm-form-actions">
        <button type="submit" className="fm-button fm-button--primary" disabled={saving}>
          {saving ? 'Saving\u2026' : 'Save changes'}
        </button>
        <button type="button" className="fm-button" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function MemberDetail({ memberId, dashboard, onBack }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingMember, setEditingMember] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');

  // Used by the "Try again" button, a click handler - setting state
  // synchronously there is fine.
  function load() {
    setLoading(true);
    setError('');
    dashboard
      .fetchMemberDetail(memberId)
      .then(setDetail)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }

  // The effect does its own fetch rather than calling load(), so no
  // setState happens synchronously in the effect body - only inside the
  // .then/.catch/.finally callbacks, once the fetch resolves.
  useEffect(() => {
    let cancelled = false;
    dashboard
      .fetchMemberDetail(memberId)
      .then((d) => {
        if (cancelled) return;
        setDetail(d);
        setError('');
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  async function handleSaveMember(payload) {
    const updated = await dashboard.updateMember(memberId, payload);
    setDetail((d) => (d ? { ...d, member: updated } : d));
    setEditingMember(false);
  }

  async function handleSaveVehicle(vehicleId, payload) {
    const updated = await dashboard.updateMemberVehicle(vehicleId, payload);
    setDetail((d) =>
      d ? { ...d, vehicles: d.vehicles.map((v) => (v.id === vehicleId ? updated : v)) } : d
    );
    setEditingVehicleId(null);
  }

  async function handleRemove() {
    setRemoving(true);
    setRemoveError('');
    try {
      await dashboard.removeMember(memberId);
      onBack();
    } catch (err) {
      setRemoveError(err.message);
    } finally {
      setRemoving(false);
    }
  }

  const editingVehicle = detail?.vehicles.find((v) => v.id === editingVehicleId) || null;

  return (
    <div className="fleet-section fm-detail">
      <button type="button" className="text-button fm-back-button" onClick={onBack}>
        &larr; All members
      </button>

      {loading && <p className="page-empty">Loading member&hellip;</p>}
      {!loading && error && (
        <div className="page-empty" role="alert">
          <p>{error}</p>
          <button type="button" className="text-button" onClick={load}>Try again</button>
        </div>
      )}

      {!loading && !error && detail && (
        <>
          <div className="fm-detail-header">
            <div>
              <h2>{detail.member.first_name} {detail.member.last_name}</h2>
              <p className="fm-detail-sub">{detail.member.email}</p>
            </div>
            {!editingMember && (
              <div className="fm-form-actions">
                <button type="button" className="fm-button" onClick={() => setEditingMember(true)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="fm-button fm-button--danger-text"
                  onClick={() => setConfirmingRemove(true)}
                >
                  Remove from fleet
                </button>
              </div>
            )}
          </div>

          {confirmingRemove && (
            <div className="fm-banner" role="alert">
              {removeError || `Remove ${detail.member.first_name} from the fleet?`}
              <div className="fm-form-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="fm-button fm-button--danger"
                  onClick={handleRemove}
                  disabled={removing}
                >
                  {removing ? 'Removing\u2026' : 'Remove'}
                </button>
                <button
                  type="button"
                  className="fm-button"
                  onClick={() => setConfirmingRemove(false)}
                  disabled={removing}
                >
                  Keep
                </button>
              </div>
            </div>
          )}

          {editingMember && (
            <MemberEditForm
              member={detail.member}
              onSave={handleSaveMember}
              onCancel={() => setEditingMember(false)}
            />
          )}

          <h3 className="fm-subheading">Vehicles</h3>
          {editingVehicle && (
            <VehicleEditForm
              vehicle={editingVehicle}
              onSave={(payload) => handleSaveVehicle(editingVehicle.id, payload)}
              onCancel={() => setEditingVehicleId(null)}
            />
          )}
          {detail.vehicles.length === 0 ? (
            <p className="page-empty">No vehicles on file.</p>
          ) : (
            <div className="fleet-table-wrap">
              <table className="toll-table fleet-table">
                <thead>
                  <tr><th>Plate</th><th>Vehicle</th><th>Class</th><th>Status</th><th></th></tr>
                </thead>
                <tbody>
                  {detail.vehicles.map((v) => (
                    <tr key={v.id}>
                      <td><strong>{v.license_plate}</strong><span>{v.state}</span></td>
                      <td>{[v.make, v.model].filter(Boolean).join(' ') || '\u2014'}</td>
                      <td>{CLASS_LABELS[v.vehicle_class] || v.vehicle_class}</td>
                      <td>
                        <span className={`fleet-active-badge ${v.is_active === false ? 'fleet-active-badge--inactive' : ''}`}>
                          {v.is_active === false ? 'Inactive' : 'Active'}
                        </span>
                      </td>
                      <td>
                        <button type="button" className="text-button" onClick={() => setEditingVehicleId(v.id)}>
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="fm-subheading">Recent tolls</h3>
          {detail.tolls.length === 0 ? (
            <p className="page-empty">No tolls on file.</p>
          ) : (
            <div className="fleet-table-wrap">
              <table className="toll-table fleet-table">
                <thead>
                  <tr><th>Date</th><th>Location</th><th>Amount</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {detail.tolls.map((t) => (
                    <tr key={t.id}>
                      <td>{formatDate(t.timestamp)}</td>
                      <td>{t.location}</td>
                      <td className="toll-amount">{money(t.amount)}</td>
                      <td>
                        <span className={`fleet-status fleet-status--${t.status}`}>
                          {t.status ? t.status.charAt(0).toUpperCase() + t.status.slice(1) : 'Unknown'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function FleetMembersPage({ dashboard, joinCode, invites }) {
  const { members, loading, loadError, reload } = dashboard;
  const [selectedId, setSelectedId] = useState(null);

  if (selectedId !== null) {
    return (
      <MemberDetail memberId={selectedId} dashboard={dashboard} onBack={() => setSelectedId(null)} />
    );
  }

  if (loading) return <p className="page-empty">Loading members&hellip;</p>;
  if (loadError) {
    return (
      <div className="page-empty" role="alert">
        <p>{loadError}</p>
        <button type="button" className="text-button" onClick={reload}>Try again</button>
      </div>
    );
  }

  return (
    <>
      {joinCode && <JoinCodeCard joinCode={joinCode} invites={invites} />}

      <div className="fleet-section">
        <div className="section-heading">
          <div>
            <p className="section-kicker">FLEET</p>
            <h2>Members</h2>
          </div>
        </div>

      {members.length === 0 ? (
        <p className="page-empty">No members yet. Share your join code to invite drivers.</p>
      ) : (
        <div className="fleet-table-wrap">
          <table className="toll-table fleet-table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Vehicles</th><th>Toll total</th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="fm-member-row" onClick={() => setSelectedId(m.id)}>
                  <td><strong>{m.first_name} {m.last_name}</strong></td>
                  <td>{m.email}</td>
                  <td style={{ textTransform: 'capitalize' }}>{m.role}</td>
                  <td>{m.vehicle_count}</td>
                  <td className="toll-amount">{money(m.toll_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </div>
    </>
  );
}