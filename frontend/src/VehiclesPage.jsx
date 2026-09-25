import React, { useState } from 'react';
import './VehiclesPage.css';

const PLATE_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID',
  'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO',
  'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
];

const VEHICLE_CLASSES = [
  { value: 'passenger', label: 'Passenger car or SUV' },
  { value: 'pickup', label: 'Pickup truck' },
  { value: 'van', label: 'Van' },
  { value: 'motorcycle', label: 'Motorcycle' },
  { value: 'rv', label: 'RV or motorhome' },
  { value: 'truck', label: 'Commercial truck' },
];

const CLASS_LABELS = Object.fromEntries(VEHICLE_CLASSES.map((c) => [c.value, c.label]));

const EMPTY_FORM = {
  licensePlate: '',
  plateState: '',
  make: '',
  model: '',
  vehicleClass: 'passenger',
  isRental: false,
};

function formatAdded(iso) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return null;
  return {
    short: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
    full: date.toLocaleString(),
  };
}

function PlateTag({ plate, state }) {
  return (
    <div className="plate-tag" role="img" aria-label={`License plate ${plate}, ${state}`}>
      <span className="plate-tag__state">{state}</span>
      <span className="plate-tag__number">{plate}</span>
    </div>
  );
}

export default function VehiclesPage({
  vehicles,
  loading,
  loadError,
  onReload,
  onAdd,
  onUpdate,
  onDelete,
  onToggleActive,
}) {
  const [editing, setEditing] = useState(null); // null | 'new' | vehicle id
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmingId, setConfirmingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [togglingId, setTogglingId] = useState(null);
  const [rowError, setRowError] = useState('');

  function resetFormState() {
    setFieldErrors({});
    setFormError('');
  }

  function openAdd() {
    setEditing('new');
    setForm(EMPTY_FORM);
    setConfirmingId(null);
    setRowError('');
    resetFormState();
  }

  function openEdit(vehicle) {
    setEditing(vehicle.id);
    setForm({
      licensePlate: vehicle.license_plate,
      plateState: vehicle.state,
      make: vehicle.make || '',
      model: vehicle.model || '',
      vehicleClass: vehicle.vehicle_class || 'passenger',
      isRental: Boolean(vehicle.is_rental),
    });
    setConfirmingId(null);
    setRowError('');
    resetFormState();
  }

  function closeForm() {
    setEditing(null);
    setForm(EMPTY_FORM);
    resetFormState();
  }

  function validate() {
    const errors = {};
    const plate = form.licensePlate.trim().toUpperCase();
    if (!plate) errors.licensePlate = 'Enter the plate number.';
    else if (!/^[A-Z0-9][A-Z0-9 -]*$/.test(plate)) {
      errors.licensePlate = 'Use letters, numbers, spaces, or hyphens only.';
    } else if (plate.length > 10) {
      errors.licensePlate = 'Plates can be up to 10 characters.';
    }
    if (!form.plateState) errors.plateState = 'Pick the issuing state.';
    return errors;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving) return;

    const errors = validate();
    setFieldErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0) return;

    const payload = {
      license_plate: form.licensePlate.trim().toUpperCase(),
      state: form.plateState,
      make: form.make.trim(),
      model: form.model.trim(),
      vehicle_class: form.vehicleClass,
      is_rental: form.isRental,
    };

    setSaving(true);
    try {
      if (editing === 'new') await onAdd(payload);
      else await onUpdate(editing, payload);
      closeForm();
    } catch (err) {
      setFieldErrors(err.fieldErrors || {});
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(vehicle) {
    setDeletingId(vehicle.id);
    setRowError('');
    try {
      await onDelete(vehicle.id);
      if (editing === vehicle.id) closeForm();
      setConfirmingId(null);
    } catch (err) {
      setRowError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleToggleActive(vehicle) {
    setTogglingId(vehicle.id);
    setRowError('');
    try {
      await onToggleActive(vehicle.id, !vehicle.is_active);
    } catch (err) {
      setRowError(err.message);
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <section className="vehicles-page">
      {editing === null && vehicles.length > 0 && (
        <div className="vehicles-head">
          <button type="button" className="vp-button vp-button--primary" onClick={openAdd}>
            Add vehicle
          </button>
        </div>
      )}

      {editing !== null && (
        <form className="vehicle-form" onSubmit={handleSubmit} noValidate>
          <h3>{editing === 'new' ? 'Add a vehicle' : 'Edit vehicle'}</h3>

          {formError && (
            <div className="vp-banner" role="alert">
              {formError}
            </div>
          )}

          <div className="vehicle-form__fields">
            <div className="vp-field vp-field--plate">
              <label htmlFor="vehicle-plate">License plate</label>
              <input
                id="vehicle-plate"
                type="text"
                placeholder="e.g. 7ABC123"
                autoComplete="off"
                autoFocus
                maxLength={10}
                className={fieldErrors.licensePlate ? 'has-error' : ''}
                value={form.licensePlate}
                onChange={(e) => setForm({ ...form, licensePlate: e.target.value.toUpperCase() })}
              />
              {fieldErrors.licensePlate && (
                <span className="vp-error">{fieldErrors.licensePlate}</span>
              )}
            </div>

            <div className="vp-field vp-field--state">
              <label htmlFor="vehicle-state">State</label>
              <select
                id="vehicle-state"
                className={fieldErrors.plateState ? 'has-error' : ''}
                value={form.plateState}
                onChange={(e) => setForm({ ...form, plateState: e.target.value })}
              >
                <option value="">--</option>
                {PLATE_STATES.map((abbr) => (
                  <option key={abbr} value={abbr}>
                    {abbr}
                  </option>
                ))}
              </select>
              {fieldErrors.plateState && <span className="vp-error">{fieldErrors.plateState}</span>}
            </div>
          </div>

          <div className="vehicle-form__fields vehicle-form__fields--details">
            <div className="vp-field vp-field--grow">
              <label htmlFor="vehicle-make">Make (optional)</label>
              <input
                id="vehicle-make"
                type="text"
                placeholder="e.g. Toyota"
                maxLength={50}
                className={fieldErrors.make ? 'has-error' : ''}
                value={form.make}
                onChange={(e) => setForm({ ...form, make: e.target.value })}
              />
              {fieldErrors.make && <span className="vp-error">{fieldErrors.make}</span>}
            </div>

            <div className="vp-field vp-field--grow">
              <label htmlFor="vehicle-model">Model (optional)</label>
              <input
                id="vehicle-model"
                type="text"
                placeholder="e.g. Camry"
                maxLength={50}
                className={fieldErrors.model ? 'has-error' : ''}
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
              />
              {fieldErrors.model && <span className="vp-error">{fieldErrors.model}</span>}
            </div>

            <div className="vp-field vp-field--grow vp-field--class">
              <label htmlFor="vehicle-class">Vehicle class</label>
              <select
                id="vehicle-class"
                className={fieldErrors.vehicleClass ? 'has-error' : ''}
                value={form.vehicleClass}
                onChange={(e) => setForm({ ...form, vehicleClass: e.target.value })}
              >
                {VEHICLE_CLASSES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              {fieldErrors.vehicleClass && (
                <span className="vp-error">{fieldErrors.vehicleClass}</span>
              )}
            </div>
          </div>

          <label className="vp-check" htmlFor="vehicle-rental">
            <input
              id="vehicle-rental"
              type="checkbox"
              checked={form.isRental}
              onChange={(e) => setForm({ ...form, isRental: e.target.checked })}
            />
            <span>This is a rental vehicle</span>
          </label>

          <div className="vehicle-form__actions">
            <button type="submit" className="vp-button vp-button--primary" disabled={saving}>
              {saving ? 'Saving\u2026' : editing === 'new' ? 'Add vehicle' : 'Save changes'}
            </button>
            <button type="button" className="vp-button" onClick={closeForm} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {rowError && (
        <div className="vp-banner" role="alert">
          {rowError}
        </div>
      )}

      {loading ? (
        <p className="vehicles-status">Loading your vehicles&hellip;</p>
      ) : loadError ? (
        <div className="vehicles-status vehicles-status--error" role="alert">
          <p>{loadError}</p>
          <button type="button" className="vp-button" onClick={onReload}>
            Try again
          </button>
        </div>
      ) : vehicles.length === 0 ? (
        editing === null && (
          <div className="vehicles-empty">
            <h3>No vehicles yet</h3>
            <p>Add a plate and Tollify will start tracking tolls for it.</p>
            <button type="button" className="vp-button vp-button--primary" onClick={openAdd}>
              Add your first vehicle
            </button>
          </div>
        )
      ) : (
        <ul className="vehicle-list">
          {vehicles.map((vehicle) => {
            const isActive = Boolean(vehicle.is_active);
            const isConfirming = confirmingId === vehicle.id;
            const isDeleting = deletingId === vehicle.id;
            const isToggling = togglingId === vehicle.id;
            const name = [vehicle.make, vehicle.model].filter(Boolean).join(' ');
            const added = formatAdded(vehicle.created_at);

            return (
              <li key={vehicle.id} className={`vehicle-row${isActive ? ' is-active' : ''}`}>
                <PlateTag plate={vehicle.license_plate} state={vehicle.state} />

                <div className="vehicle-row__meta">
                  <strong className={`vehicle-row__name${name ? '' : ' is-empty'}`}>
                    {name || 'Make and model not added'}
                  </strong>
                  <span className="vehicle-row__class">
                    {CLASS_LABELS[vehicle.vehicle_class] || CLASS_LABELS.passenger}
                  </span>
                  {added && (
                    <time className="vehicle-row__added" dateTime={vehicle.created_at} title={added.full}>
                      Added {added.short}
                    </time>
                  )}
                  {(isActive || vehicle.is_rental) && (
                    <div className="vehicle-row__badges">
                      {isActive && <span className="vehicle-row__badge">Active</span>}
                      {vehicle.is_rental && (
                        <span className="vehicle-row__badge vehicle-row__badge--rental">Rental</span>
                      )}
                    </div>
                  )}
                </div>

                {isConfirming ? (
                  <div className="vehicle-row__actions vehicle-row__actions--confirm">
                    <span>Delete {vehicle.license_plate}?</span>
                    <button
                      type="button"
                      className="vp-button vp-button--danger"
                      onClick={() => handleDelete(vehicle)}
                      disabled={isDeleting}
                    >
                      {isDeleting ? 'Deleting\u2026' : 'Delete'}
                    </button>
                    <button
                      type="button"
                      className="vp-button"
                      onClick={() => setConfirmingId(null)}
                      disabled={isDeleting}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <div className="vehicle-row__actions">
                    <button
                      type="button"
                      className="vp-button vp-button--ghost"
                      onClick={() => handleToggleActive(vehicle)}
                      disabled={isToggling}
                    >
                      {isToggling
                        ? 'Updating\u2026'
                        : isActive
                        ? 'Deactivate'
                        : 'Make active'}
                    </button>
                    <button
                      type="button"
                      className="vp-button vp-button--ghost"
                      onClick={() => openEdit(vehicle)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="vp-button vp-button--ghost vp-button--danger-text"
                      onClick={() => {
                        setConfirmingId(vehicle.id);
                        setRowError('');
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}