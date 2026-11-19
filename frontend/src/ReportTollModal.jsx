import React, { useEffect, useRef, useState } from 'react';
import './Disputes.css';

// Keep in step with TollDispute.REASON_CHOICES in core/models.py.
const REASONS = [
  { value: 'wrong_amount', label: 'The amount is wrong' },
  { value: 'not_my_vehicle', label: 'This was not my vehicle' },
  { value: 'duplicate_charge', label: 'I was charged twice' },
  { value: 'wrong_location', label: 'Wrong location or time' },
  { value: 'already_paid', label: 'I already paid this' },
  { value: 'other', label: 'Something else' },
];

const MAX_LENGTH = 1000;
const MIN_OTHER_LENGTH = 10;

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** "Report a problem" dialog for one toll.
 *  onSubmit({ reason, description }) must return a promise and throw an Error
 *  with a readable message when the server says no. */
export default function ReportTollModal({ toll, onSubmit, onClose }) {
  const [reason, setReason] = useState('wrong_amount');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const firstField = useRef(null);

  useEffect(() => {
    if (firstField.current) firstField.current.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape' && !saving) onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const trimmed = description.trim();
  const needsDescription = reason === 'other';
  const tooShort = needsDescription && trimmed.length < MIN_OTHER_LENGTH;

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || tooShort) return;

    setSaving(true);
    setError('');
    try {
      await onSubmit({ reason, description: trimmed });
      setSent(true);
    } catch (err) {
      setError(err.message || 'Could not send your report. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="report-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="report-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
      >
        <h2 id="report-title">Report a problem with this toll</h2>
        <p className="report-dialog__toll">
          {toll.location} &middot; {toll.agency_name}
          <br />
          {toll.vehicle_plate} &middot; {formatDate(toll.timestamp)} &middot; $
          {Number(toll.amount).toFixed(2)}
        </p>

        {sent ? (
          <>
            <p className="report-success" role="status">
              Thanks. Your report was sent to a Tollify admin, and we emailed you a
              confirmation. We&rsquo;ll let you know what they decide. Reminders for this
              toll are paused until then.
            </p>
            <div className="report-actions">
              <button type="button" className="pay-button" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="report-field">
              <label htmlFor="report-reason">What is wrong?</label>
              <select
                id="report-reason"
                ref={firstField}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                disabled={saving}
              >
                {REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="report-field">
              <label htmlFor="report-description">
                Details {needsDescription ? '(required)' : '(optional)'}
              </label>
              <textarea
                id="report-description"
                value={description}
                maxLength={MAX_LENGTH}
                onChange={(event) => setDescription(event.target.value)}
                disabled={saving}
                placeholder="Anything that helps an admin check it: what the sign said, what you expected, a receipt number."
              />
              <span className="report-hint">
                {needsDescription && tooShort
                  ? `Please write at least ${MIN_OTHER_LENGTH} characters. `
                  : ''}
                {description.length}/{MAX_LENGTH}
              </span>
            </div>

            {error && (
              <p className="report-error" role="alert">
                {error}
              </p>
            )}

            <div className="report-actions">
              <button
                type="button"
                className="text-button"
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="pay-button"
                disabled={saving || tooShort}
              >
                {saving ? 'Sending…' : 'Send report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
