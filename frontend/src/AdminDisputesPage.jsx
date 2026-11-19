import React, { useMemo, useState } from 'react';
import './Dashboard.css';
import './AdminDashboard.css';
import './Disputes.css';

const STATUS_FILTERS = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'rejected', label: 'Closed' },
  { value: 'all', label: 'All' },
];

const STATUS_LABELS = { open: 'Open', resolved: 'Resolved', rejected: 'Closed' };
const STATUS_CLASSES = {
  open: 'status-reported',
  resolved: 'status-report-resolved',
  rejected: 'status-report-rejected',
};

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function money(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

function DisputeReview({ dispute, onDecide, onClose }) {
  const [response, setResponse] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isOpen = dispute.status === 'open';
  const canSubmit = response.trim().length >= 5 && !saving;

  async function submit(status) {
    if (!canSubmit) return;
    setSaving(true);
    setError('');
    try {
      await onDecide(dispute.id, status, response.trim());
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <section className="dispute-review" aria-label={`Report #${dispute.id}`}>
      <div className="section-heading">
        <div>
          <p className="section-kicker">REPORT #{dispute.id}</p>
          <h3>{dispute.reason_label}</h3>
        </div>
        <button className="text-button" onClick={onClose} disabled={saving}>
          Close
        </button>
      </div>

      <dl className="settings-list">
        <div>
          <dt>Reported by</dt>
          <dd>
            {dispute.reporter_name} ({dispute.reporter_email || 'no email'})
          </dd>
        </div>
        <div>
          <dt>Toll owner</dt>
          <dd>{dispute.owner_email || '—'}</dd>
        </div>
        <div>
          <dt>Toll</dt>
          <dd>
            {dispute.location} &middot; {dispute.agency_name} &middot; {dispute.vehicle_plate}
          </dd>
        </div>
        <div>
          <dt>Amount</dt>
          <dd>
            {money(dispute.amount)} ({dispute.toll_status})
          </dd>
        </div>
        <div>
          <dt>Toll date</dt>
          <dd>{formatDate(dispute.toll_timestamp)}</dd>
        </div>
        <div>
          <dt>Reported</dt>
          <dd>{formatDate(dispute.created_at)}</dd>
        </div>
      </dl>

      {dispute.description ? (
        <p className="dispute-quote">{dispute.description}</p>
      ) : (
        <p className="report-note">The reporter didn&rsquo;t add details.</p>
      )}

      {isOpen ? (
        <>
          <label className="filter-label" htmlFor={`dispute-response-${dispute.id}`}>
            YOUR ANSWER (SENT TO THE REPORTER)
          </label>
          <textarea
            id={`dispute-response-${dispute.id}`}
            value={response}
            maxLength={1000}
            onChange={(event) => setResponse(event.target.value)}
            disabled={saving}
            placeholder="Explain what you checked and what happens next."
          />

          {error && (
            <p className="report-error" role="alert">
              {error}
            </p>
          )}

          <div className="dispute-actions">
            <button
              className="dispute-resolve-button"
              onClick={() => submit('resolved')}
              disabled={!canSubmit}
            >
              {saving ? 'Saving…' : 'Mark resolved'}
            </button>
            <button
              className="dispute-reject-button"
              onClick={() => submit('rejected')}
              disabled={!canSubmit}
            >
              Close without changes
            </button>
            <span className="report-note">The reporter gets an email with your answer.</span>
          </div>
        </>
      ) : (
        <>
          <p className="filter-label">ANSWER SENT</p>
          <p className="dispute-quote">{dispute.admin_response || '—'}</p>
          <p className="report-note">Decided {formatDate(dispute.resolved_at)}.</p>
        </>
      )}
    </section>
  );
}

export default function AdminDisputesPage({ dashboard }) {
  const { disputes, loading, loadError, reload, decide } = dashboard;

  const [filter, setFilter] = useState('open');
  const [selectedId, setSelectedId] = useState(null);
  const [notice, setNotice] = useState('');

  const counts = useMemo(() => {
    const c = { open: 0, resolved: 0, rejected: 0, all: disputes.length };
    disputes.forEach((d) => {
      c[d.status] += 1;
    });
    return c;
  }, [disputes]);

  const visible = useMemo(
    () => disputes.filter((d) => filter === 'all' || d.status === filter),
    [disputes, filter],
  );

  const selected = disputes.find((d) => d.id === selectedId) || null;

  async function handleDecide(id, status, response) {
    const updated = await decide(id, status, response);
    setNotice(
      `Report #${id} ${updated.status === 'resolved' ? 'resolved' : 'closed'}. ${
        updated.reporter_email ? `${updated.reporter_email} was emailed.` : ''
      }`,
    );
    setSelectedId(null);
  }

  return (
    <section className="toll-section admin-section">
      <div className="section-heading">
        <div>
          <p className="section-kicker">REPORTS</p>
          <h2>Toll reports</h2>
        </div>
        <button className="text-button" onClick={reload} disabled={loading}>
          Refresh
        </button>
      </div>

      {notice && (
        <div className="admin-notice" role="status">
          {notice}
        </div>
      )}

      <div className="toll-history-controls">
        <div>
          <span className="filter-label">STATUS</span>
          <div className="filter-row">
            {STATUS_FILTERS.map(({ value, label }) => (
              <button
                key={value}
                className={filter === value ? 'is-selected' : ''}
                onClick={() => {
                  setFilter(value);
                  setSelectedId(null);
                }}
              >
                {label} ({counts[value]})
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <p className="page-empty">Loading reports&hellip;</p>
      ) : loadError ? (
        <div className="toll-history-error">
          <p role="alert">{loadError}</p>
          <button className="text-button" onClick={reload}>
            Try again
          </button>
        </div>
      ) : visible.length === 0 ? (
        <p className="page-empty">
          {filter === 'open' ? 'No open reports. Nice and quiet.' : 'No reports here.'}
        </p>
      ) : (
        <div className="toll-table-wrapper">
          <table className="toll-table admin-table">
            <thead>
              <tr>
                <th>Reported</th>
                <th>Reporter</th>
                <th>Toll</th>
                <th>Reason</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => (
                <tr
                  key={d.id}
                  className="admin-row"
                  onClick={() => {
                    setNotice('');
                    setSelectedId(d.id);
                  }}
                >
                  <td>{formatDate(d.created_at)}</td>
                  <td>
                    <strong>{d.reporter_name}</strong>
                    <span>{d.reporter_email}</span>
                  </td>
                  <td>
                    <strong>{d.location}</strong>
                    <span>
                      {d.agency_name} &middot; {d.vehicle_plate} &middot; {money(d.amount)}
                    </span>
                  </td>
                  <td>{d.reason_label}</td>
                  <td>
                    <span className={`status-badge ${STATUS_CLASSES[d.status]}`}>
                      {STATUS_LABELS[d.status]}
                    </span>
                  </td>
                  <td>
                    <button
                      className="admin-link"
                      onClick={(event) => {
                        event.stopPropagation();
                        setNotice('');
                        setSelectedId(d.id);
                      }}
                    >
                      {d.status === 'open' ? 'Review' : 'View'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <DisputeReview
          key={selected.id}
          dispute={selected}
          onDecide={handleDecide}
          onClose={() => setSelectedId(null)}
        />
      )}
    </section>
  );
}
