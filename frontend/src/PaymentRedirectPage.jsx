import React, { useState } from 'react';

function formatDue(dueDate) {
  if (!dueDate) return null;
  const [y, m, d] = dueDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function PaymentRedirectPage({
  tolls = [],
  onMarkPaid,
  onMarkPaidBulk,
  onBack,
}) {
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const toll = tolls[0];

  if (!toll) {
    return (
      <div className="toll-section pay-page">
        <p className="page-empty">We couldn't find those tolls.</p>
        <div className="pay-actions">
          <button type="button" className="text-button" onClick={onBack}>
            Back to toll history
          </button>
        </div>
      </div>
    );
  }

  const total = tolls.reduce(
    (sum, item) => sum + Number(item.amount),
    0
  );
  const paid = done || tolls.every((item) => item.status === 'paid');
  const multiple = tolls.length > 1;

  async function handleConfirm() {
    setSaving(true);
    setError('');

    try {
      if (multiple) {
        await onMarkPaidBulk(tolls.map((item) => item.id));
      } else {
        await onMarkPaid(toll.id);
      }
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="toll-section pay-page">
      <div className="section-heading">
        <div>
          <p className="section-kicker">CHECKOUT</p>
          <h2>Pay {toll.agency_name}</h2>
        </div>
      </div>

      <dl className="settings-list">
        <div>
          <dt>Agency</dt>
          <dd>{toll.agency_name}</dd>
        </div>
        <div>
          <dt>Tolls</dt>
          <dd>{tolls.length}</dd>
        </div>
        <div>
          <dt>Total amount</dt>
          <dd>${total.toFixed(2)}</dd>
        </div>
      </dl>

      <div className="toll-table-wrapper">
        <table className="toll-table">
          <thead>
            <tr>
              <th>Location</th>
              <th>Vehicle</th>
              <th>Amount</th>
              <th>Due</th>
            </tr>
          </thead>
          <tbody>
            {tolls.map((item) => (
              <tr key={item.id}>
                <td>{item.location}</td>
                <td>
                  {item.vehicle_plate} ({item.vehicle_state})
                </td>
                <td>${Number(item.amount).toFixed(2)}</td>
                <td>{formatDue(item.due_date) || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {paid ? (
        <>
          <p className="page-empty">
            {multiple
              ? 'These tolls are marked as paid.'
              : 'This toll is marked as paid.'}
          </p>
          <div className="pay-actions">
            <button type="button" className="pay-button" onClick={onBack}>
              Back to toll history
            </button>
          </div>
        </>
      ) : (
        <>
          <ol className="pay-steps">
            <li>
              <strong>Pay on {toll.agency_name}'s website</strong>
              <p>
                Tollify doesn't take payments. Pay the listed tolls directly
                with {toll.agency_name} in the new tab, then return here.
              </p>
              {toll.agency_payment_url ? (
                <a
                  className="pay-link"
                  href={toll.agency_payment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpened(true)}
                >
                  Go to {toll.agency_name} to pay
                </a>
              ) : (
                <p className="pay-error">
                  We don't have a payment link for this agency yet.
                </p>
              )}
            </li>
            <li>
              <strong>Come back and confirm</strong>
              <p>
                After paying every listed toll, confirm here to update your
                toll history.
              </p>
              <button
                type="button"
                className="pay-button"
                onClick={handleConfirm}
                disabled={
                  saving ||
                  (!opened && Boolean(toll.agency_payment_url))
                }
              >
                {saving
                  ? 'Saving…'
                  : multiple
                    ? "I've paid these tolls"
                    : "I've paid this toll"}
              </button>
              {error && (
                <p className="pay-error" role="alert">
                  {error}
                </p>
              )}
            </li>
          </ol>

          <div className="pay-actions">
            <button type="button" className="text-button" onClick={onBack}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}