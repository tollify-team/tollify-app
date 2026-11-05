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
  toll,
  onMarkPaid,
  onBack,
  receiptMessage = 'We\u2019ve emailed you a receipt.',
}) {
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [receiptEmailed, setReceiptEmailed] = useState(false);
  const [error, setError] = useState('');

  if (!toll) {
    return (
      <div className="toll-section pay-page">
        <p className="page-empty">We couldn't find that toll.</p>
        <div className="pay-actions">
          <button type="button" className="text-button" onClick={onBack}>
            Back to toll history
          </button>
        </div>
      </div>
    );
  }

  const paid = done || toll.status === 'paid';
  const dueLabel = formatDue(toll.due_date);

  async function handleConfirm() {
    setSaving(true);
    setError('');
    try {
      const result = await onMarkPaid(toll.id);
      setReceiptEmailed(Boolean(result && result.receipt_emailed));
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
        <div><dt>Location</dt><dd>{toll.location}</dd></div>
        <div><dt>Vehicle</dt><dd>{toll.vehicle_plate} ({toll.vehicle_state})</dd></div>
        <div><dt>Amount</dt><dd>${Number(toll.amount).toFixed(2)}</dd></div>
        {dueLabel && <div><dt>Due</dt><dd>{dueLabel}</dd></div>}
      </dl>

      {paid ? (
        <>
          <p className="page-empty">
            This toll is marked as paid.
            {receiptEmailed && ` ${receiptMessage}`}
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
                Tollify doesn't take payments. You'll pay {toll.agency_name} directly,
                in a new tab, so this page stays open.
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
              <p>Once you've paid, confirm it here so Tollify can update your toll history.</p>
              <button
                type="button"
                className="pay-button"
                onClick={handleConfirm}
                disabled={saving || (!opened && Boolean(toll.agency_payment_url))}
              >
                {saving ? 'Saving\u2026' : "I've paid this toll"}
              </button>
              {error && <p className="pay-error" role="alert">{error}</p>}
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