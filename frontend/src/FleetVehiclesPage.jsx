import React, { useState } from 'react';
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

export default function FleetVehiclesPage({ vehicles, loading, loadError, onReload, onUpdate }) {
  const [editingId, setEditingId] = useState(null);

  if (loading) return <p className="page-empty">Loading vehicles&hellip;</p>;

  if (loadError) {
    return (
      <div className="page-empty" role="alert">
        <p>{loadError}</p>
        <button type="button" className="text-button" onClick={onReload}>Try again</button>
      </div>
    );
  }

  const editingVehicle = vehicles.find((v) => v.id === editingId) || null;

  return (
    <div className="fleet-section">
      <div className="section-heading">
        <div><p className="section-kicker">FLEET</p><h2>All vehicles</h2></div>
      </div>

      {editingVehicle && (
        <VehicleEditForm
          vehicle={editingVehicle}
          onSave={(payload) => onUpdate(editingVehicle.id, payload).then(() => setEditingId(null))}
          onCancel={() => setEditingId(null)}
        />
      )}

      {vehicles.length === 0 ? (
        <p className="page-empty">No vehicles in the fleet yet.</p>
      ) : (
        <div className="fleet-table-wrap">
          <table className="toll-table fleet-table">
            <thead>
              <tr>
                <th>Plate</th><th>Vehicle</th><th>Class</th><th>Owner</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {vehicles.map((v) => (
                <tr key={v.id}>
                  <td><strong>{v.license_plate}</strong><span>{v.state}</span></td>
                  <td>{[v.make, v.model].filter(Boolean).join(' ') || '\u2014'}</td>
                  <td>{CLASS_LABELS[v.vehicle_class] || v.vehicle_class}</td>
                  <td><strong>{v.owner_name}</strong><span>{v.owner_email}</span></td>
                  <td>
                    <span className={`fleet-active-badge ${v.is_active === false ? 'fleet-active-badge--inactive' : ''}`}>
                      {v.is_active === false ? 'Inactive' : 'Active'}
                    </span>
                    {v.is_rental && <span className="fleet-status fleet-status--pending" style={{ marginLeft: 6 }}>Rental</span>}
                  </td>
                  <td>
                    <button type="button" className="text-button" onClick={() => setEditingId(v.id)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}