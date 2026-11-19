import React, { useEffect, useMemo, useState } from 'react';
import './Dashboard.css';
import './AdminDashboard.css';

import { useAdminUsers } from './useAdminUsers';
import AdminTestTollPage from './AdminTestTollPage';
import AdminDisputesPage from './AdminDisputesPage';
import { useAdminDisputes } from './useAdminDisputes';

const NAV_ITEMS = ['Users', 'Reports', 'Send test toll'];

const ROLE_LABELS = {
  individual: 'Individual',
  fleet_manager: 'Fleet manager',
  admin: 'Admin',
};

const ROLE_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'individual', label: 'Individual' },
  { value: 'fleet_manager', label: 'Fleet managers' },
  { value: 'admin', label: 'Admins' },
];

const VEHICLE_CLASS_LABELS = {
  passenger: 'Passenger car or SUV',
  pickup: 'Pickup truck',
  van: 'Van',
  motorcycle: 'Motorcycle',
  rv: 'RV or motorhome',
  truck: 'Commercial truck',
};

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDateTime(value) {
  if (!value) return 'Never signed in';
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function fullName(u) {
  return [u.first_name, u.last_name].filter(Boolean).join(' ');
}

function RoleBadge({ role }) {
  return (
    <span className={`status-badge role-badge role-${role}`}>
      {ROLE_LABELS[role] || role}
    </span>
  );
}

function ActiveBadge({ isActive }) {
  return (
    <span className={`status-badge ${isActive ? 'status-paid' : 'status-pending'}`}>
      {isActive ? 'Active' : 'Not verified'}
    </span>
  );
}

/* ------------------------------ USER DETAIL ------------------------------ */

function UserDetail({ userId, currentUserId, fetchUser, deleteUser, onBack, onDeleted }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let cancelled = false;

    // No setLoading(true)/setError('') here: UserDetail is rendered with
    // key={selectedId}, so it remounts for every user and always starts
    // from loading=true, error=''.
    fetchUser(userId)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, fetchUser]);

  if (loading) return <p className="page-empty">Loading user&hellip;</p>;

  if (error) {
    return (
      <div className="toll-section">
        <div className="toll-history-error">
          <p role="alert">{error}</p>
          <button className="text-button" onClick={onBack}>
            Back to users
          </button>
        </div>
      </div>
    );
  }

  const confirmValue = detail.email || detail.username;
  const isSelf = detail.id === currentUserId;
  const isProtected = detail.is_staff || isSelf;
  const confirmMatches =
    confirmText.trim().toLowerCase() === confirmValue.toLowerCase();

  async function handleDelete() {
    if (deleting || !confirmMatches) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteUser(detail.id);
      onDeleted(confirmValue);
    } catch (err) {
      setDeleteError(err.message);
      setDeleting(false);
    }
  }

  return (
    <div className="admin-detail">
      <button className="text-button admin-back" onClick={onBack}>
        &larr; Back to users
      </button>

      <section className="toll-section settings-panel">
        <div className="section-heading">
          <div>
            <p className="section-kicker">PROFILE</p>
            <h2>{fullName(detail) || detail.email}</h2>
          </div>
          <div className="admin-badges">
            <RoleBadge role={detail.role} />
            <ActiveBadge isActive={detail.is_active} />
          </div>
        </div>

        <dl className="settings-list">
          <div>
            <dt>Email</dt>
            <dd>{detail.email || '—'}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{detail.phone || '—'}</dd>
          </div>
          <div>
            <dt>Last sign-in</dt>
            <dd>{formatDateTime(detail.last_login)}</dd>
          </div>
          <div>
            <dt>Joined</dt>
            <dd>{formatDate(detail.date_joined)}</dd>
          </div>
          <div>
            <dt>Toll transactions</dt>
            <dd>{detail.toll_count}</dd>
          </div>
          {detail.fleet_memberships.length > 0 && (
            <div>
              <dt>Fleet</dt>
              <dd>
                {detail.fleet_memberships
                  .map((m) => `${m.fleet} (${m.role})`)
                  .join(', ')}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <section className="toll-section admin-section">
        <div className="section-heading">
          <div>
            <p className="section-kicker">VEHICLES</p>
            <h2>
              {detail.vehicles.length}{' '}
              {detail.vehicles.length === 1 ? 'vehicle' : 'vehicles'}
            </h2>
          </div>
        </div>

        {detail.vehicles.length === 0 ? (
          <p className="page-empty">This user hasn&rsquo;t added any vehicles.</p>
        ) : (
          <div className="toll-table-wrapper">
            <table className="toll-table">
              <thead>
                <tr>
                  <th>Plate</th>
                  <th>Vehicle</th>
                  <th>Type</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {detail.vehicles.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <strong>{v.license_plate}</strong>
                      <span>{v.state}</span>
                    </td>
                    <td>{[v.make, v.model].filter(Boolean).join(' ') || '—'}</td>
                    <td>{VEHICLE_CLASS_LABELS[v.vehicle_class] || v.vehicle_class}</td>
                    <td>
                      <span
                        className={`status-badge ${
                          v.is_active ? 'status-paid' : 'status-pending'
                        }`}
                      >
                        {v.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="toll-section settings-panel admin-section admin-danger">
        <div className="section-heading">
          <div>
            <p className="section-kicker">DANGER ZONE</p>
            <h2>Delete account</h2>
          </div>
        </div>

        {isProtected ? (
          <p className="page-empty">
            {isSelf
              ? 'You can’t delete your own account.'
              : 'Admin accounts can’t be deleted from the app. Remove them from the backend instead.'}
          </p>
        ) : !confirming ? (
          <div className="admin-danger__body">
            <p>
              Permanently deletes this account and everything attached to it: vehicles,
              toll history, alerts and fleet memberships. This can&rsquo;t be undone.
            </p>
            <button className="admin-delete-button" onClick={() => setConfirming(true)}>
              Delete account
            </button>
          </div>
        ) : (
          <div className="admin-danger__body">
            {detail.owned_fleets.length > 0 && (
              <p className="admin-danger__warning" role="alert">
                This user owns{' '}
                {detail.owned_fleets
                  .map((f) => `${f.name} (${f.member_count} ${f.member_count === 1 ? 'member' : 'members'})`)
                  .join(', ')}
                . The fleet will be deleted too. Its drivers keep their own accounts
                but lose the fleet link.
              </p>
            )}

            <label htmlFor="admin-confirm" className="admin-confirm-label">
              Type <strong>{confirmValue}</strong> to confirm
            </label>
            <input
              id="admin-confirm"
              className="admin-input"
              type="text"
              autoComplete="off"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              disabled={deleting}
            />

            {deleteError && (
              <p className="admin-danger__warning" role="alert">
                {deleteError}
              </p>
            )}

            <div className="admin-danger__actions">
              <button
                className="admin-delete-button"
                onClick={handleDelete}
                disabled={!confirmMatches || deleting}
              >
                {deleting ? 'Deleting…' : 'Delete permanently'}
              </button>
              <button
                className="text-button"
                onClick={() => {
                  setConfirming(false);
                  setConfirmText('');
                  setDeleteError('');
                }}
                disabled={deleting}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------ MAIN DASHBOARD ------------------------------ */

export default function AdminDashboard({
  user,
  onLogout,
  loggingOut,
  logoutError,
  apiBaseUrl = '',
}) {
  const { users, loading, loadError, reload, fetchUser, deleteUser } =
    useAdminUsers(apiBaseUrl);
  const disputes = useAdminDisputes(apiBaseUrl);

  const [activePage, setActivePage] = useState('Users');
  const [selectedId, setSelectedId] = useState(null);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [notice, setNotice] = useState('');

  const firstName = user?.first_name || 'Admin';

  const stats = useMemo(() => {
    const members = users.filter((u) => u.role !== 'admin');
    return {
      total: members.length,
      active: members.filter((u) => u.is_active).length,
      unverified: members.filter((u) => !u.is_active).length,
      fleets: members.filter((u) => u.role === 'fleet_manager').length,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        (u.email || '').toLowerCase().includes(q) ||
        fullName(u).toLowerCase().includes(q)
      );
    });
  }, [users, query, roleFilter]);

  const selectedUser = users.find((u) => u.id === selectedId);

  function openUser(id) {
    setNotice('');
    setSelectedId(id);
  }

  function openPage(page) {
    setActivePage(page);
    setSelectedId(null);
    setNotice('');
  }

  function handleDeleted(label) {
    setSelectedId(null);
    setNotice(`Deleted ${label}.`);
  }

  const pageHeader =
    activePage === 'Reports'
      ? {
          eyebrow: 'ADMIN TOOLS',
          title: 'Toll reports',
          subtitle: 'Review tolls that drivers and fleet managers say are wrong.',
        }
      : activePage === 'Send test toll'
      ? {
          eyebrow: 'ADMIN TOOLS',
          title: 'Send a test toll',
          subtitle: 'Create a toll on a user\u2019s vehicle and trigger the real alert pipeline.',
        }
      : selectedId
      ? {
          eyebrow: 'USER PROFILE',
          title: selectedUser ? fullName(selectedUser) || selectedUser.email : 'User',
          subtitle: 'Account details, vehicles and last sign-in.',
        }
      : {
          eyebrow: 'ADMIN',
          title: `Welcome back, ${firstName}.`,
          subtitle: 'Everyone registered on Tollify.',
        };

  function renderUsers() {
    return (
      <>
        <section className="stat-grid admin-stat-grid">
          <article className="stat-card">
            <div className="stat-top">
              <span>Registered users</span>
              <span className="stat-icon">U</span>
            </div>
            <strong>{stats.total}</strong>
            <p>
              {stats.fleets} fleet {stats.fleets === 1 ? 'manager' : 'managers'}
            </p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Active</span>
              <span className="stat-icon">✓</span>
            </div>
            <strong>{stats.active}</strong>
            <p>Verified their email</p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Not verified</span>
              <span className="stat-icon stat-icon--yellow">!</span>
            </div>
            <strong>{stats.unverified}</strong>
            <p>Waiting on the email link</p>
          </article>
        </section>

        {notice && (
          <div className="admin-notice" role="status">
            {notice}
          </div>
        )}

        <section className="toll-section">
          <div className="section-heading">
            <div>
              <p className="section-kicker">DIRECTORY</p>
              <h2>All users</h2>
            </div>
            <button className="text-button" onClick={reload} disabled={loading}>
              Refresh
            </button>
          </div>

          <div className="toll-history-controls">
            <div className="admin-search">
              <label className="filter-label" htmlFor="admin-search">
                SEARCH
              </label>
              <input
                id="admin-search"
                className="admin-input"
                type="search"
                placeholder="Name or email"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div>
              <span className="filter-label">ROLE</span>
              <div className="filter-row">
                {ROLE_FILTERS.map(({ value, label }) => (
                  <button
                    key={value}
                    className={roleFilter === value ? 'is-selected' : ''}
                    onClick={() => setRoleFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <p className="page-empty">Loading users&hellip;</p>
          ) : loadError ? (
            <div className="toll-history-error">
              <p role="alert">{loadError}</p>
              <button className="text-button" onClick={reload}>
                Try again
              </button>
            </div>
          ) : filteredUsers.length === 0 ? (
            <p className="page-empty">No users match your search.</p>
          ) : (
            <div className="toll-table-wrapper">
              <table className="toll-table admin-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Vehicles</th>
                    <th>Joined</th>
                    <th>Last sign-in</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr
                      key={u.id}
                      className="admin-row"
                      onClick={() => openUser(u.id)}
                    >
                      <td>
                        <button
                          className="admin-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            openUser(u.id);
                          }}
                        >
                          {fullName(u) || u.email}
                        </button>
                        {fullName(u) && <span>{u.email}</span>}
                      </td>
                      <td>
                        <RoleBadge role={u.role} />
                      </td>
                      <td>
                        <ActiveBadge isActive={u.is_active} />
                      </td>
                      <td>{u.vehicle_count}</td>
                      <td>{formatDate(u.date_joined)}</td>
                      <td>{formatDateTime(u.last_login)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </>
    );
  }

  return (
    <div className="dashboard-page">
      <aside className="dashboard-sidebar">
        <div className="dashboard-brand">
          <span className="dashboard-brand__shield">T</span>
          <span>Tollify Admin</span>
        </div>

        <nav className="dashboard-nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item}
              className={activePage === item ? 'active' : ''}
              aria-current={activePage === item ? 'page' : undefined}
              onClick={() => openPage(item)}
            >
              <span className="nav-marker" />
              {item === 'Reports' && disputes.openCount > 0
                ? `Reports (${disputes.openCount})`
                : item}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button className="logout-nav" onClick={onLogout} disabled={loggingOut}>
            <span className="nav-marker" />
            {loggingOut ? 'Logging out...' : 'Log out'}
          </button>

          {logoutError && (
            <p className="logout-error" role="alert">
              {logoutError}
            </p>
          )}

          <div className="sidebar-road">
            <span />
            <span />
            <span />
          </div>

          <p>Signed in as an administrator.</p>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <p className="dashboard-eyebrow">{pageHeader.eyebrow}</p>
            <h1>{pageHeader.title}</h1>
            <p className="dashboard-subtitle">{pageHeader.subtitle}</p>
          </div>

          <div className="header-actions">
            <div className="user-avatar">{firstName.charAt(0).toUpperCase()}</div>
          </div>
        </header>

        {activePage === 'Reports' ? (
          <AdminDisputesPage dashboard={disputes} />
        ) : activePage === 'Send test toll' ? (
          <AdminTestTollPage apiBaseUrl={apiBaseUrl} users={users} fetchUser={fetchUser} />
        ) : selectedId ? (
          <UserDetail
            key={selectedId}
            userId={selectedId}
            currentUserId={user?.id}
            fetchUser={fetchUser}
            deleteUser={deleteUser}
            onBack={() => setSelectedId(null)}
            onDeleted={handleDeleted}
          />
        ) : (
          renderUsers()
        )}
      </main>
    </div>
  );
}