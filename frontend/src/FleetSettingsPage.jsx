import React from 'react';
import './SettingsPage.css';

// Settings for fleet managers. Same look as the individual SettingsPage, but
// it shows the fleet's details and, instead of the "Delete account" form,
// explains how a fleet manager account is removed.
export default function FleetSettingsPage({ user, joinCode }) {
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(' ');
  const { info, loading, loadError } = joinCode || {};

  return (
    <div className="settings-page">
      <section className="toll-section settings-panel">
        <div className="section-heading">
          <div>
            <p className="section-kicker">ACCOUNT</p>
            <h2>Your details</h2>
          </div>
        </div>

        <dl className="settings-list">
          <div>
            <dt>Name</dt>
            <dd>{name || '—'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{user?.email || '—'}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>Fleet manager</dd>
          </div>
        </dl>
      </section>

      <section className="toll-section settings-panel">
        <div className="section-heading">
          <div>
            <p className="section-kicker">FLEET</p>
            <h2>Fleet details</h2>
          </div>
        </div>

        {loading ? (
          <p className="page-empty">Loading fleet details&hellip;</p>
        ) : loadError ? (
          <p className="page-empty" role="alert">{loadError}</p>
        ) : (
          <dl className="settings-list">
            <div>
              <dt>Fleet name</dt>
              <dd>{info?.name || user?.fleet_name || '—'}</dd>
            </div>
            <div>
              <dt>Join code</dt>
              <dd>{info?.join_code || '—'}</dd>
            </div>
            <div>
              <dt>Members</dt>
              <dd>{info?.member_count ?? '—'}</dd>
            </div>
            <div>
              <dt>Vehicles</dt>
              <dd>{info?.vehicle_count ?? '—'}</dd>
            </div>
          </dl>
        )}
      </section>

      <section className="toll-section settings-panel settings-danger">
        <div className="section-heading">
          <div>
            <p className="section-kicker">DANGER ZONE</p>
            <h2>Delete account</h2>
          </div>
        </div>

        <div className="settings-danger__body">
          <p>
            Fleet manager accounts can&rsquo;t be deleted from the app, because
            deleting one would also remove your fleet&rsquo;s drivers, vehicles
            and toll history. To close your fleet, contact Tollify support.
          </p>
        </div>
      </section>
    </div>
  );
}
