function money(value) {
    return `$${value.toFixed(2)}`;
  }
  
  export default function AnalyticsPage({
    tolls,
    vehicles,
    loading,
    loadError,
    onReload,
  }) {
    if (loading) return <p className="page-empty">Loading analytics...</p>;
  
    if (loadError) {
      return (
        <div className="toll-section">
          <p role="alert">{loadError}</p>
          <button className="text-button" onClick={onReload}>Try again</button>
        </div>
      );
    }
  
    if (tolls.length === 0) {
      return (
        <div className="toll-section">
          <h2>No toll data yet</h2>
          <p className="page-empty">
            Analytics will appear when toll transactions are added.
          </p>
        </div>
      );
    }
  
    const total = tolls.reduce((sum, toll) => sum + Number(toll.amount), 0);
    const due = tolls
      .filter((toll) => toll.status === 'unpaid' || toll.status === 'pending')
      .reduce((sum, toll) => sum + Number(toll.amount), 0);
  
    const counts = {
      paid: tolls.filter((toll) => toll.status === 'paid').length,
      unpaid: tolls.filter((toll) => toll.status === 'unpaid').length,
      pending: tolls.filter((toll) => toll.status === 'pending').length,
    };
  
    const byVehicle = vehicles.map((vehicle) => {
      const transactions = tolls.filter(
        (toll) => String(toll.vehicle) === String(vehicle.id)
      );
  
      return {
        id: vehicle.id,
        plate: `${vehicle.license_plate} (${vehicle.state})`,
        count: transactions.length,
        total: transactions.reduce(
          (sum, toll) => sum + Number(toll.amount),
          0
        ),
      };
    });
  
    return (
      <div className="analytics-page">
        <section className="stat-grid" aria-label="Toll summary">
          <article className="stat-card">
            <div className="stat-top"><span>Total tolls</span></div>
            <strong>{tolls.length}</strong>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Total charges</span></div>
            <strong>{money(total)}</strong>
          </article>
          <article className="stat-card">
            <div className="stat-top"><span>Amount due</span></div>
            <strong>{money(due)}</strong>
          </article>
        </section>
  
        <section className="toll-section">
          <div className="section-heading"><h2>Payment status</h2></div>
          <p>Paid: {counts.paid} · Unpaid: {counts.unpaid} · Pending: {counts.pending}</p>
        </section>
  
        <section className="toll-section">
          <div className="section-heading"><h2>By vehicle</h2></div>
          {byVehicle.length === 0 ? (
            <p className="page-empty">No vehicles added.</p>
          ) : (
            <div className="toll-table-wrapper">
              <table className="toll-table">
                <thead>
                  <tr><th>Vehicle</th><th>Tolls</th><th>Total charges</th></tr>
                </thead>
                <tbody>
                  {byVehicle.map((row) => (
                    <tr key={row.id}>
                      <td>{row.plate}</td>
                      <td>{row.count}</td>
                      <td className="toll-amount">{money(row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }