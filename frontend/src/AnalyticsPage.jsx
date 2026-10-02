import React from 'react';

function formatMonthLabel(monthStr) {
  const [year, month] = monthStr.split('-');
  const date = new Date(Number(year), Number(month) - 1, 1);
  return date.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
}

export default function AnalyticsPage({ spending, loading, loadError, onReload }) {
  if (loading) {
    return (
      <div className="toll-section">
        <p className="page-empty">Loading your spending history&hellip;</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="toll-section">
        <div className="toll-history-error">
          <p>{loadError}</p>
          <button className="text-button" onClick={onReload}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (spending.length === 0) {
    return (
      <div className="toll-section">
        <p className="page-empty">
          No toll transactions yet. Spending trends will show up here once tolls start posting.
        </p>
      </div>
    );
  }

  const maxTotal = Math.max(...spending.map((row) => row.total));
  const totalAllTime = spending.reduce((sum, row) => sum + row.total, 0);
  const average = totalAllTime / spending.length;

  return (
    <div className="toll-section analytics-page">
      <div className="section-heading">
        <div>
          <p className="section-kicker">TRENDS</p>
          <h2>Monthly spending</h2>
        </div>
      </div>

      <div className="analytics-summary">
        <div>
          <span className="analytics-summary__label">Total tracked</span>
          <strong>${totalAllTime.toFixed(2)}</strong>
        </div>
        <div>
          <span className="analytics-summary__label">Monthly average</span>
          <strong>${average.toFixed(2)}</strong>
        </div>
      </div>

      <div className="analytics-chart">
        {spending.map((row) => (
          <div key={row.month} className="analytics-bar-col">
            <div className="analytics-bar-track">
              <div
                className="analytics-bar"
                style={{ height: `${(row.total / maxTotal) * 100}%` }}
                title={`$${row.total.toFixed(2)}`}
              />
            </div>
            <span className="analytics-bar-value">${row.total.toFixed(0)}</span>
            <span className="analytics-bar-label">{formatMonthLabel(row.month)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}