import React from 'react';

function formatPaid(iso) {
  if (!iso) return { date: 'Date not recorded', time: '' };
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
    time: d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
  };
}

export default function PaymentHistoryPage({ tolls, loading, loadError, onReload }) {
  if (loading) {
    return (
      <div className="toll-section">
        <p className="page-empty">Loading payment history&hellip;</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="toll-section">
        <div className="toll-history-error">
          <p>{loadError}</p>
          <button className="text-button" onClick={onReload}>Try again</button>
        </div>
      </div>
    );
  }

  const paid = tolls
    .filter((t) => t.status === 'paid')
    .sort((a, b) => new Date(b.paid_at || b.timestamp) - new Date(a.paid_at || a.timestamp));
  const total = paid.reduce((sum, t) => sum + Number(t.amount), 0);

  return (
    <div className="toll-section">
      <div className="section-heading">
        <div>
          <p className="section-kicker">RECEIPTS</p>
          <h2>Payment history</h2>
        </div>
      </div>

      <div className="history-summary">
        <div>
          <span className="history-summary__label">TOTAL PAID</span>
          <strong>${total.toFixed(2)}</strong>
        </div>
        <div>
          <span className="history-summary__label">PAYMENTS</span>
          <strong>{paid.length}</strong>
        </div>
      </div>

      {paid.length === 0 ? (
        <p className="page-empty">No payments yet. Tolls you pay will show up here.</p>
      ) : (
        <div className="toll-table-wrapper">
          <table className="toll-table">
            <thead>
              <tr>
                <th>Paid on</th>
                <th>Agency</th>
                <th>Location</th>
                <th>Vehicle</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {paid.map((toll) => {
                const when = formatPaid(toll.paid_at);
                return (
                  <tr key={toll.id}>
                    <td>
                      <strong>{when.date}</strong>
                      {when.time && <span>{when.time}</span>}
                    </td>
                    <td><strong>{toll.agency_name}</strong></td>
                    <td>{toll.location}</td>
                    <td>
                      <strong>{toll.vehicle_plate}</strong>
                      <span>{toll.vehicle_state}</span>
                    </td>
                    <td className="toll-amount">${Number(toll.amount).toFixed(2)}</td>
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