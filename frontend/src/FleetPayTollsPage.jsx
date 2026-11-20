import React, { useMemo, useState } from 'react';
import './PayTollsPage.css';
import PayTollsPage from './PayTollsPage';

/**
 * Payments for fleet managers: pay your own tolls, one member's, or everyone's.
 *
 * Needs no new endpoints to work out whose toll is whose. Each toll points at
 * a vehicle (toll.vehicle), each fleet vehicle names its owner by email
 * (vehicle.owner_email), and each member has an email too. Joining on those
 * gives every toll an owner.
 *
 * Props
 *   user                               the logged-in manager (needs .email)
 *   tolls                              fleet-wide tolls (useFleetTolls)
 *   vehicles                           fleet-wide vehicles (useFleetVehicles)
 *   members                            fleet members (useFleetMembers().members)
 *   loading, loadError, onReload       combined from those three hooks
 *   onPaid()                           reload tolls after a payment
 *   onPayExternally(tollId)            optional; leave out if the manager dashboard
 *                                      has no redirect-based payment page
 *
 * The server has to let a fleet manager pay tolls on their members' vehicles.
 * The pay request itself is identical to the one a driver sends.
 */

function toCents(value) {
  return Math.round(Number(value || 0) * 100);
}

function money(cents) {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function memberName(member) {
  return [member.first_name, member.last_name].filter(Boolean).join(' ') || member.email;
}

function withOwed(label, cents) {
  return cents > 0 ? `${label} (${money(cents)} owed)` : label;
}

export default function FleetPayTollsPage({
  apiBaseUrl = '',
  user,
  tolls,
  vehicles,
  members,
  loading,
  loadError,
  onReload,
  onPaid,
  onPayExternally,
}) {
  const [scope, setScope] = useState('all'); // 'all' | 'me' | a member's id as a string

  const myEmail = (user?.email || '').toLowerCase();

  // Everyone in the fleet except the manager; "Myself" covers them.
  const drivers = useMemo(
    () =>
      members
        .filter((m) => (m.email || '').toLowerCase() !== myEmail)
        .sort((a, b) => memberName(a).localeCompare(memberName(b))),
    [members, myEmail]
  );

  // Give every toll an owner by joining toll -> vehicle -> owner email -> member.
  const annotated = useMemo(() => {
    const vehicleOwner = new Map(
      vehicles.map((v) => [String(v.id), { email: (v.owner_email || '').toLowerCase(), name: v.owner_name }])
    );
    const memberByEmail = new Map(members.map((m) => [(m.email || '').toLowerCase(), m]));

    return tolls.map((toll) => {
      const owner = vehicleOwner.get(String(toll.vehicle));
      const member = owner ? memberByEmail.get(owner.email) : undefined;
      const isMe = Boolean(owner && owner.email && owner.email === myEmail);
      return {
        ...toll,
        owner_is_me: isMe,
        owner_id: member ? member.id : null,
        owner_name: isMe ? 'You' : member ? memberName(member) : owner?.name || 'Unknown member',
      };
    });
  }, [tolls, vehicles, members, myEmail]);

  // How much each choice in the dropdown would put in front of the manager.
  const owed = useMemo(() => {
    let all = 0;
    let me = 0;
    const byMember = new Map();
    annotated.forEach((toll) => {
      if (toll.status === 'paid' || toll.status === 'voided') return;
      const cents = toCents(toll.amount);
      all += cents;
      if (toll.owner_is_me) me += cents;
      else if (toll.owner_id != null) byMember.set(toll.owner_id, (byMember.get(toll.owner_id) || 0) + cents);
    });
    return { all, me, byMember };
  }, [annotated]);

  // A member can be removed while selected; fall back to everyone rather than a blank dropdown.
  const activeScope =
    scope === 'all' || scope === 'me' || drivers.some((m) => String(m.id) === scope) ? scope : 'all';

  const scopedTolls = useMemo(() => {
    if (activeScope === 'all') return annotated;
    if (activeScope === 'me') return annotated.filter((t) => t.owner_is_me);
    return annotated.filter((t) => String(t.owner_id) === activeScope);
  }, [annotated, activeScope]);

  const selectedMember = drivers.find((m) => String(m.id) === activeScope);

  let emptyTitle = 'The whole fleet is paid up';
  let emptyText = 'New tolls show up here as soon as they post to any fleet vehicle.';
  if (activeScope === 'me') {
    emptyTitle = 'You\u2019re all paid up';
    emptyText = 'You don\u2019t have any unpaid tolls of your own.';
  } else if (selectedMember) {
    emptyTitle = `${memberName(selectedMember)} is all paid up`;
    emptyText = 'Nothing is owed on their vehicles right now.';
  }

  const scopeControl = (
    <div className="pt-scope">
      <label htmlFor="pt-scope-select">Paying for</label>
      <select id="pt-scope-select" value={activeScope} onChange={(e) => setScope(e.target.value)}>
        <option value="all">{withOwed('All members', owed.all)}</option>
        <option value="me">{withOwed('Myself', owed.me)}</option>
        {drivers.length > 0 && (
          <optgroup label="A specific member">
            {drivers.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {withOwed(memberName(m), owed.byMember.get(m.id) || 0)}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  );

  return (
    <PayTollsPage
      apiBaseUrl={apiBaseUrl}
      tolls={scopedTolls}
      loading={loading}
      loadError={loadError}
      onReload={onReload}
      onPaid={onPaid}
      onPayExternally={onPayExternally}
      scopeControl={scopeControl}
      scopeKey={activeScope}
      showOwner
      emptyTitle={emptyTitle}
      emptyText={emptyText}
      allowManagerRequests={false}
    />
  );
}