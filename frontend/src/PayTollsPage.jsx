import React, { useEffect, useMemo, useRef, useState } from 'react';
import './PayTollsPage.css';
import { usePayments } from './usePayments';
import { useFleetPayRequests } from './useFleetPayRequests';

/**
 * Pay tolls without leaving Tollify.
 *
 * Tolls from agencies that have joined Tollify's payments (toll.agency_integrated)
 * are paid here in three steps: choose tolls, check out, receipt. Tolls from
 * agencies that haven't joined are listed separately and handed off to the
 * existing redirect flow through onPayExternally.
 *
 * Props
 *   tolls, loading, loadError, onReload   from useTolls
 *   onPaid()                              called after a payment goes through (reload tolls)
 *   onPayExternally(tollId)               optional; opens the redirect-based payment page
 *
 * Optional props for fleets (FleetPayTollsPage sets the manager ones):
 *   scopeControl      node shown in the header, e.g. a "Paying for" dropdown
 *   scopeKey          when this changes, the toll selection is cleared
 *   showOwner         show who each toll belongs to (needs toll.owner_name)
 *   emptyTitle/Text   copy for the "nothing to pay" state
 *   allowManagerRequests  default true. Fleet drivers get "Ask manager to pay"
 *                     buttons; pass false for managers, who pay directly
 */

const STEPS = [
  { id: 'select', label: 'Choose tolls' },
  { id: 'checkout', label: 'Pay' },
  { id: 'result', label: 'Receipt' },
];

const METHOD_TYPE_LABELS = {
  credit_card: 'Credit card',
  debit_card: 'Debit card',
  bank_account: 'Bank account',
};

const EMPTY_CARD = { name: '', number: '', expiry: '', cvc: '', zip: '' };

/* ------------------------------- formatting ------------------------------- */

// Money is summed in whole cents so totals never drift from floating point.
function toCents(value) {
  return Math.round(Number(value || 0) * 100);
}

function money(cents) {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function formatDate(timestamp) {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDateTime(timestamp) {
  return new Date(timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// due_date arrives as 'YYYY-MM-DD'; parse it as a local date so it never shifts a day.
function dueInfo(toll) {
  if (!toll.due_date) return null;
  const [y, m, d] = toll.due_date.split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((due - today) / 86400000);
  const label = due.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  if (days < 0) {
    return { label, note: `Overdue by ${plural(-days, 'day', 'days')}`, tone: 'overdue' };
  }
  if (days === 0) return { label, note: 'Due today', tone: 'soon' };
  return { label, note: `${plural(days, 'day', 'days')} left`, tone: days <= 3 ? 'soon' : 'ok' };
}

function isOverdue(toll) {
  return dueInfo(toll)?.tone === 'overdue';
}

// Most urgent first; tolls with no due date go last.
function byDue(a, b) {
  const ad = a.due_date || '9999-12-31';
  const bd = b.due_date || '9999-12-31';
  if (ad !== bd) return ad < bd ? -1 : 1;
  return new Date(a.timestamp) - new Date(b.timestamp);
}

/* ---------------------------------- cards --------------------------------- */

function detectBrand(digits) {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^(6011|65|64[4-9])/.test(digits)) return 'Discover';
  return '';
}

function formatCardNumber(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 19);
  if (/^3[47]/.test(digits)) {
    return [digits.slice(0, 4), digits.slice(4, 10), digits.slice(10, 15)]
      .filter(Boolean)
      .join(' ');
  }
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

function formatExpiry(raw) {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length < 3) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function luhnValid(digits) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

function validateCard(card) {
  const errors = {};
  const digits = card.number.replace(/\D/g, '');
  const brand = detectBrand(digits);

  if (!card.name.trim()) errors.name = 'Enter the name on the card.';

  if (!digits) errors.number = 'Enter the card number.';
  else if (digits.length < 13 || digits.length > 19 || !luhnValid(digits)) {
    errors.number = 'That card number doesn\u2019t look right.';
  }

  const match = card.expiry.match(/^(\d{2})\/(\d{2})$/);
  if (!match) {
    errors.expiry = 'Use the format MM/YY.';
  } else {
    const month = Number(match[1]);
    const year = 2000 + Number(match[2]);
    const now = new Date();
    if (month < 1 || month > 12) errors.expiry = 'Enter a month from 01 to 12.';
    else if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) {
      errors.expiry = 'This card has expired.';
    }
  }

  const cvcLength = brand === 'Amex' ? 4 : 3;
  if (!new RegExp(`^\\d{${cvcLength}}$`).test(card.cvc)) {
    errors.cvc = `Enter the ${cvcLength}-digit security code.`;
  }

  if (!/^\d{5}(-\d{4})?$/.test(card.zip.trim())) errors.zip = 'Enter a 5-digit ZIP code.';

  return errors;
}

function methodTitle(method) {
  return `${method.provider || METHOD_TYPE_LABELS[method.type] || 'Payment method'} ending in ${method.last4}`;
}

function methodDetail(method) {
  const parts = [METHOD_TYPE_LABELS[method.type] || method.type];
  if (method.exp_month && method.exp_year) {
    parts.push(`expires ${String(method.exp_month).padStart(2, '0')}/${String(method.exp_year).slice(-2)}`);
  }
  if (method.is_default) parts.push('default');
  return parts.join(', ');
}

// Same attempt, same key: a retry after a network failure can't charge twice.
function newAttemptKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function inputProps(id, error) {
  return {
    id,
    className: error ? 'has-error' : '',
    'aria-invalid': error ? 'true' : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  };
}

function Field({ id, label, hint, error, children }) {
  return (
    <div className="pt-field">
      <div className="pt-field__top">
        <label htmlFor={id}>{label}</label>
        {hint && <span className="pt-field__hint">{hint}</span>}
      </div>
      {children}
      {error && (
        <span className="pt-error" id={`${id}-error`}>
          {error}
        </span>
      )}
    </div>
  );
}

/* ---------------------------------- page ---------------------------------- */

export default function PayTollsPage({
  apiBaseUrl = '',
  tolls,
  loading,
  loadError,
  onReload,
  onPaid,
  onPayExternally,
  scopeControl = null,
  scopeKey,
  showOwner = false,
  emptyTitle = 'You\u2019re all paid up',
  emptyText = 'New tolls show up here as soon as they post to your vehicles.',
  allowManagerRequests = true,
}) {
  const { methods, methodsLoading, methodsError, tokenizeCard, payTolls } =
    usePayments(apiBaseUrl);
  const { fleet: memberFleet, requestPay } = useFleetPayRequests(apiBaseUrl, allowManagerRequests);

  const [step, setStep] = useState('select');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [paidIds, setPaidIds] = useState(() => new Set());
  const [methodChoice, setMethodChoice] = useState(null); // saved method id, 'new', or null = default
  const [card, setCard] = useState(EMPTY_CARD);
  const [saveCard, setSaveCard] = useState(true);
  const [cardErrors, setCardErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [results, setResults] = useState([]);
  const [attemptKey, setAttemptKey] = useState('');
  const [requestStatus, setRequestStatus] = useState({}); // tollId -> 'sending' | 'sent'
  const [requestError, setRequestError] = useState('');
  const [requestNotice, setRequestNotice] = useState('');

  // Changing who you're paying for starts a fresh selection. Adjusting state
  // while rendering (guarded by a comparison) avoids an effect and an extra paint.
  const [seenScopeKey, setSeenScopeKey] = useState(scopeKey);
  if (scopeKey !== seenScopeKey) {
    setSeenScopeKey(scopeKey);
    setSelectedIds(new Set());
  }

  const headingRef = useRef(null);
  const previousStep = useRef(step);

  // Move focus to the new step's heading so keyboard and screen reader users land on it.
  useEffect(() => {
    if (previousStep.current !== step) {
      headingRef.current?.focus();
      previousStep.current = step;
    }
  }, [step]);

  /* ----------------------------- derived data ----------------------------- */

  // paidIds hides tolls we just paid until the reloaded list catches up.
  const outstanding = useMemo(
    () =>
      tolls
        .filter((t) => t.status !== 'paid' && t.status !== 'voided' && !paidIds.has(t.id))
        .sort(byDue),
    [tolls, paidIds]
  );

  const { payableGroups, externalGroups } = useMemo(() => {
    const byAgency = new Map();
    outstanding.forEach((toll) => {
      const key = toll.toll_agency ?? toll.agency_name;
      if (!byAgency.has(key)) {
        byAgency.set(key, {
          id: key,
          name: toll.agency_name || 'Toll agency',
          integrated: Boolean(toll.agency_integrated),
          tolls: [],
        });
      }
      byAgency.get(key).tolls.push(toll);
    });

    const groups = [...byAgency.values()].map((g) => ({
      ...g,
      cents: g.tolls.reduce((sum, t) => sum + toCents(t.amount), 0),
    }));

    return {
      payableGroups: groups.filter((g) => g.integrated),
      externalGroups: groups.filter((g) => !g.integrated),
    };
  }, [outstanding]);

  const payableCents = payableGroups.reduce((sum, g) => sum + g.cents, 0);
  const payableCount = payableGroups.reduce((n, g) => n + g.tolls.length, 0);
  const externalCents = externalGroups.reduce((sum, g) => sum + g.cents, 0);
  const externalCount = externalGroups.reduce((n, g) => n + g.tolls.length, 0);
  const overdue = outstanding.filter(isOverdue);
  const overdueCents = overdue.reduce((sum, t) => sum + toCents(t.amount), 0);

  // Selection is intersected with what's still payable, so tolls that were paid
  // or removed after a reload drop out of it automatically.
  const selectedGroups = useMemo(
    () =>
      payableGroups
        .map((g) => {
          const picked = g.tolls.filter((t) => selectedIds.has(t.id));
          return {
            ...g,
            tolls: picked,
            cents: picked.reduce((sum, t) => sum + toCents(t.amount), 0),
          };
        })
        .filter((g) => g.tolls.length > 0),
    [payableGroups, selectedIds]
  );
  const selectedCount = selectedGroups.reduce((n, g) => n + g.tolls.length, 0);
  const selectedCents = selectedGroups.reduce((sum, g) => sum + g.cents, 0);

  const hasSavedMethods = methods.length > 0;
  const defaultChoice = methods.find((m) => m.is_default)?.id ?? methods[0]?.id ?? 'new';
  const choice = hasSavedMethods ? methodChoice ?? defaultChoice : 'new';
  const usingNewCard = choice === 'new';

  const canRequest = Boolean(memberFleet);
  const managerLabel = memberFleet?.manager_name || 'your fleet manager';

  function requestState(toll) {
    if (requestStatus[toll.id]) return requestStatus[toll.id];
    return toll.pay_requested_at ? 'sent' : 'idle';
  }

  const idleRequestTolls = canRequest ? outstanding.filter((t) => requestState(t) === 'idle') : [];

  /* ------------------------------- handlers ------------------------------- */

  async function handleRequest(list) {
    const fresh = list.filter((t) => requestState(t) === 'idle');
    if (fresh.length === 0) return;

    setRequestError('');
    setRequestNotice('');
    setRequestStatus((prev) => {
      const next = { ...prev };
      fresh.forEach((t) => {
        next[t.id] = 'sending';
      });
      return next;
    });

    try {
      await requestPay(fresh.map((t) => t.id));
      setRequestStatus((prev) => {
        const next = { ...prev };
        fresh.forEach((t) => {
          next[t.id] = 'sent';
        });
        return next;
      });
      setRequestNotice(
        `Request sent to ${managerLabel} for ${plural(fresh.length, 'toll', 'tolls')}.`
      );
    } catch (err) {
      setRequestStatus((prev) => {
        const next = { ...prev };
        fresh.forEach((t) => {
          delete next[t.id];
        });
        return next;
      });
      setRequestError(err.message);
    }
  }

  function renderRequestButton(toll) {
    if (!canRequest) return null;
    const state = requestState(toll);
    if (state === 'sent') return <span className="pt-requested">Requested</span>;
    return (
      <button
        type="button"
        className="pt-button pt-button--quiet"
        onClick={() => handleRequest([toll])}
        disabled={state === 'sending'}
        aria-label={`Ask ${managerLabel} to pay the ${money(toCents(toll.amount))} toll at ${toll.location}`}
      >
        {state === 'sending' ? 'Sending\u2026' : 'Ask manager to pay'}
      </button>
    );
  }

  function toggleToll(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAgency(group) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = group.tolls.every((t) => next.has(t.id));
      group.tolls.forEach((t) => (allSelected ? next.delete(t.id) : next.add(t.id)));
      return next;
    });
  }

  function selectAllPayable() {
    setSelectedIds(new Set(payableGroups.flatMap((g) => g.tolls.map((t) => t.id))));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function startCheckout() {
    setSubmitError('');
    setCardErrors({});
    setAttemptKey(newAttemptKey());
    setStep('checkout');
  }

  function updateCard(field, value) {
    setCard((prev) => ({ ...prev, [field]: value }));
  }

  async function handlePay() {
    if (submitting || selectedCount === 0) return;
    setSubmitError('');

    if (usingNewCard) {
      const errors = validateCard(card);
      setCardErrors(errors);
      if (Object.keys(errors).length > 0) return;
    }

    setSubmitting(true);
    try {
      const payload = {
        toll_ids: selectedGroups.flatMap((g) => g.tolls.map((t) => t.id)),
        expected_total: (selectedCents / 100).toFixed(2),
        idempotency_key: attemptKey,
      };

      if (usingNewCard) {
        const [expMonth, expYear] = card.expiry.split('/');
        payload.card_token = await tokenizeCard({
          name: card.name.trim(),
          number: card.number.replace(/\D/g, ''),
          exp_month: Number(expMonth),
          exp_year: 2000 + Number(expYear),
          cvc: card.cvc,
          zip: card.zip.trim(),
        });
        payload.save_card = saveCard;
      } else {
        payload.payment_method_id = choice;
      }

      const data = await payTolls(payload);
      const payments = Array.isArray(data.payments) ? data.payments : [];

      const justPaid = new Set(
        payments.filter((p) => p.status === 'succeeded').flatMap((p) => p.toll_ids || [])
      );
      if (justPaid.size > 0) {
        setPaidIds((prev) => new Set([...prev, ...justPaid]));
        setSelectedIds((prev) => new Set([...prev].filter((id) => !justPaid.has(id))));
      }

      setResults(payments);
      setCard(EMPTY_CARD);
      setStep('result');
      onPaid?.();
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function finish() {
    setResults([]);
    setSelectedIds(new Set());
    setSubmitError('');
    setStep('select');
  }

  /* ------------------------------ step: select ----------------------------- */

  function renderSelect() {
    if (outstanding.length === 0) {
      return (
        <>
          {scopeControl && (
            <div className="pt-step-head">
              <div>
                <h2 ref={headingRef} tabIndex={-1}>
                  Choose tolls to pay
                </h2>
              </div>
              <div className="pt-step-head__tools">{scopeControl}</div>
            </div>
          )}
          <div className="toll-section pt-empty">
            <span className="pt-empty__icon" aria-hidden="true">
              &#10003;
            </span>
            {scopeControl ? (
              <h3>{emptyTitle}</h3>
            ) : (
              <h2 ref={headingRef} tabIndex={-1}>
                {emptyTitle}
              </h2>
            )}
            <p>{emptyText}</p>
          </div>
        </>
      );
    }

    return (
      <>
        <div className="pt-step-head">
          <div>
            <h2 ref={headingRef} tabIndex={-1}>
              Choose tolls to pay
            </h2>
            <p className="pt-step-head__sub">
              Pay agencies that have joined Tollify without leaving this page.
            </p>
          </div>
          <div className="pt-step-head__tools">
            {scopeControl}
            {payableGroups.length > 0 && (
              <div className="pt-toolbar">
                <button type="button" className="text-button" onClick={selectAllPayable}>
                  Select all
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={clearSelection}
                  disabled={selectedCount === 0}
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        </div>

        {canRequest && (
          <div className="pt-request-bar">
            <p>
              Want your fleet to cover a toll? Ask {managerLabel} to pay it and they&rsquo;ll get an
              email.
            </p>
            {idleRequestTolls.length > 0 && (
              <button
                type="button"
                className="pt-button pt-button--quiet"
                onClick={() => handleRequest(idleRequestTolls)}
              >
                {`Ask ${managerLabel} to pay all ${idleRequestTolls.length}`}
              </button>
            )}
            {requestNotice && (
              <p className="pt-request-bar__notice" role="status">
                {requestNotice}
              </p>
            )}
            {requestError && (
              <p className="pt-request-bar__error" role="alert">
                {requestError}
              </p>
            )}
          </div>
        )}

        <section className="stat-grid pt-stats">
          <article className="stat-card">
            <div className="stat-top">
              <span>Ready to pay here</span>
              <span className="stat-icon">$</span>
            </div>
            <strong>{money(payableCents)}</strong>
            <p>{plural(payableCount, 'toll', 'tolls')} from participating agencies</p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Overdue</span>
              <span className="stat-icon stat-icon--yellow">!</span>
            </div>
            <strong>{money(overdueCents)}</strong>
            <p>{plural(overdue.length, 'toll', 'tolls')} past the due date</p>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Pay on agency site</span>
              <span className="stat-icon">&#8599;</span>
            </div>
            <strong>{money(externalCents)}</strong>
            <p>{plural(externalCount, 'toll', 'tolls')} from other agencies</p>
          </article>
        </section>

        {payableGroups.length === 0 && (
          <div className="toll-section">
            <p className="page-empty">
              None of your agencies take payments inside Tollify yet. You can pay them on their own
              websites below.
            </p>
          </div>
        )}

        {payableGroups.map((group) => {
          const allSelected = group.tolls.every((t) => selectedIds.has(t.id));
          const someSelected = group.tolls.some((t) => selectedIds.has(t.id));

          return (
            <section className="toll-section pt-agency" key={group.id}>
              <div className="section-heading pt-agency__head">
                <div>
                  <h3 className="pt-agency__name">{group.name}</h3>
                  <p className="pt-agency__sub">
                    {plural(group.tolls.length, 'toll', 'tolls')} owed, {money(group.cents)}
                  </p>
                </div>
                <label className="pt-check">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = !allSelected && someSelected;
                    }}
                    onChange={() => toggleAgency(group)}
                  />
                  <span>Select all from {group.name}</span>
                </label>
              </div>

              <div className="toll-table-wrapper">
                <table className="toll-table pt-table">
                  <thead>
                    <tr>
                      <th>
                        <span className="pt-sr-only">Select</span>
                      </th>
                      <th>Date</th>
                      <th>Location</th>
                      <th>Vehicle</th>
                      {showOwner && <th>Owner</th>}
                      <th>Due</th>
                      <th>Amount</th>
                      {canRequest && (
                        <th>
                          <span className="pt-sr-only">Ask your manager</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {group.tolls.map((toll) => {
                      const due = dueInfo(toll);
                      const checked = selectedIds.has(toll.id);
                      return (
                        <tr key={toll.id} className={checked ? 'is-selected' : ''}>
                          <td>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleToll(toll.id)}
                              aria-label={`Pay ${money(toCents(toll.amount))} toll at ${toll.location}`}
                            />
                          </td>
                          <td>
                            <strong>{formatDate(toll.timestamp)}</strong>
                          </td>
                          <td>
                            <strong>{toll.location}</strong>
                          </td>
                          <td>
                            <strong>{toll.vehicle_plate}</strong>
                            <span>{toll.vehicle_state}</span>
                          </td>
                          {showOwner && (
                            <td>
                              <strong>{toll.owner_name || 'Unknown member'}</strong>
                            </td>
                          )}
                          <td className={due ? `pt-due pt-due--${due.tone}` : 'pt-due'}>
                            {due ? (
                              <>
                                <strong>{due.label}</strong>
                                <span>{due.note}</span>
                              </>
                            ) : (
                              <span>No due date</span>
                            )}
                          </td>
                          <td className="toll-amount">{money(toCents(toll.amount))}</td>
                          {canRequest && <td className="pt-request-cell">{renderRequestButton(toll)}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}

        {externalGroups.length > 0 && (
          <section className="toll-section pt-external">
            <div className="section-heading">
              <div>
                <h3 className="pt-agency__name">Pay on the agency&rsquo;s website</h3>
                <p className="pt-agency__sub">
                  These agencies haven&rsquo;t joined Tollify&rsquo;s payments yet.
                </p>
              </div>
            </div>

            {externalGroups.map((group) => (
              <div className="pt-external-group" key={group.id}>
                <div className="pt-external-group__head">
                  <strong>{group.name}</strong>
                  <span>
                    {plural(group.tolls.length, 'toll', 'tolls')}, {money(group.cents)}
                  </span>
                </div>
                <ul className="pt-external-list">
                  {group.tolls.map((toll) => (
                    <li key={toll.id}>
                      <span className="pt-external-list__what">
                        {toll.location}
                        <span>
                          {toll.vehicle_plate}
                          {showOwner && toll.owner_name ? `, ${toll.owner_name}` : ''}
                        </span>
                      </span>
                      <strong>{money(toCents(toll.amount))}</strong>
                      {onPayExternally && (
                        <button
                          type="button"
                          className="pt-button pt-button--quiet"
                          onClick={() => onPayExternally(toll.id)}
                        >
                          Pay on agency site
                        </button>
                      )}
                      {renderRequestButton(toll)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}

        {payableGroups.length > 0 && (
          <div className="pt-summary-bar" role="region" aria-label="Selected tolls">
            <div>
              <span className="pt-summary-bar__label">Selected</span>
              <strong>
                {plural(selectedCount, 'toll', 'tolls')}, {money(selectedCents)}
              </strong>
              {selectedGroups.length > 1 && (
                <span className="pt-summary-bar__hint">
                  Paid to {selectedGroups.length} agencies, one receipt each
                </span>
              )}
            </div>
            <button
              type="button"
              className="pt-button pt-button--primary"
              onClick={startCheckout}
              disabled={selectedCount === 0}
            >
              Review and pay
            </button>
          </div>
        )}
      </>
    );
  }

  /* ----------------------------- step: checkout ---------------------------- */

  function renderCardForm() {
    const digits = card.number.replace(/\D/g, '');
    const brand = detectBrand(digits);

    return (
      <div className="pt-card-form">
        <Field id="pt-card-name" label="Name on card" error={cardErrors.name}>
          <input
            {...inputProps('pt-card-name', cardErrors.name)}
            type="text"
            autoComplete="cc-name"
            value={card.name}
            onChange={(e) => updateCard('name', e.target.value)}
          />
        </Field>

        <Field id="pt-card-number" label="Card number" hint={brand} error={cardErrors.number}>
          <input
            {...inputProps('pt-card-number', cardErrors.number)}
            type="text"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="1234 5678 9012 3456"
            maxLength={23}
            value={card.number}
            onChange={(e) => updateCard('number', formatCardNumber(e.target.value))}
          />
        </Field>

        <div className="pt-field-row">
          <Field id="pt-card-expiry" label="Expires" error={cardErrors.expiry}>
            <input
              {...inputProps('pt-card-expiry', cardErrors.expiry)}
              type="text"
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="MM/YY"
              maxLength={5}
              value={card.expiry}
              onChange={(e) => updateCard('expiry', formatExpiry(e.target.value))}
            />
          </Field>

          <Field id="pt-card-cvc" label="Security code" error={cardErrors.cvc}>
            <input
              {...inputProps('pt-card-cvc', cardErrors.cvc)}
              type="text"
              inputMode="numeric"
              autoComplete="cc-csc"
              maxLength={4}
              value={card.cvc}
              onChange={(e) => updateCard('cvc', e.target.value.replace(/\D/g, '').slice(0, 4))}
            />
          </Field>

          <Field id="pt-card-zip" label="Billing ZIP" error={cardErrors.zip}>
            <input
              {...inputProps('pt-card-zip', cardErrors.zip)}
              type="text"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={10}
              value={card.zip}
              onChange={(e) => updateCard('zip', e.target.value.replace(/[^\d-]/g, '').slice(0, 10))}
            />
          </Field>
        </div>

        <label className="pt-check">
          <input
            type="checkbox"
            checked={saveCard}
            onChange={(e) => setSaveCard(e.target.checked)}
          />
          <span>Save this card for next time</span>
        </label>
      </div>
    );
  }

  function renderCheckout() {
    if (selectedCount === 0) {
      return (
        <div className="toll-section pt-empty">
          <h2 ref={headingRef} tabIndex={-1}>
            No tolls selected
          </h2>
          <p>Choose at least one toll to pay.</p>
          <button type="button" className="pt-button pt-button--primary" onClick={() => setStep('select')}>
            Back to your tolls
          </button>
        </div>
      );
    }

    return (
      <>
        <div className="pt-step-head">
          <div>
            <h2 ref={headingRef} tabIndex={-1}>
              Review and pay
            </h2>
            <p className="pt-step-head__sub">
              You&rsquo;ll stay on this page. Nothing sends you to another site.
            </p>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => setStep('select')}
            disabled={submitting}
          >
            Change tolls
          </button>
        </div>

        <div className="pt-checkout">
          <section className="toll-section pt-method">
            <fieldset className="pt-fieldset" disabled={submitting}>
              <legend className="pt-legend">Payment method</legend>

              {methodsLoading ? (
                <p className="pt-note">Loading your saved payment methods&hellip;</p>
              ) : (
                <>
                  {methodsError && (
                    <p className="pt-note pt-note--warn">
                      We couldn&rsquo;t load your saved payment methods. You can still pay with a
                      card below.
                    </p>
                  )}

                  {hasSavedMethods && (
                    <ul className="pt-method-list">
                      {methods.map((method) => (
                        <li key={method.id}>
                          <label
                            className={`pt-method-option${choice === method.id ? ' is-selected' : ''}`}
                          >
                            <input
                              type="radio"
                              name="pt-method"
                              checked={choice === method.id}
                              onChange={() => setMethodChoice(method.id)}
                            />
                            <span className="pt-method-option__body">
                              <strong>{methodTitle(method)}</strong>
                              <span>{methodDetail(method)}</span>
                            </span>
                          </label>
                        </li>
                      ))}
                      <li>
                        <label className={`pt-method-option${usingNewCard ? ' is-selected' : ''}`}>
                          <input
                            type="radio"
                            name="pt-method"
                            checked={usingNewCard}
                            onChange={() => setMethodChoice('new')}
                          />
                          <span className="pt-method-option__body">
                            <strong>Use a new card</strong>
                          </span>
                        </label>
                      </li>
                    </ul>
                  )}

                  {usingNewCard && renderCardForm()}
                </>
              )}
            </fieldset>
          </section>

          <aside className="toll-section pt-order" aria-label="Order summary">
            <h3 className="pt-order__title">Order summary</h3>

            {selectedGroups.map((group) => (
              <div className="pt-order__group" key={group.id}>
                <div className="pt-order__group-head">
                  <strong>{group.name}</strong>
                  <strong>{money(group.cents)}</strong>
                </div>
                <ul>
                  {group.tolls.map((toll) => (
                    <li key={toll.id}>
                      <span>
                        {toll.location}
                        <span>
                          {toll.vehicle_plate}
                          {showOwner && toll.owner_name ? `, ${toll.owner_name}` : ''}
                        </span>
                      </span>
                      <span>{money(toCents(toll.amount))}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            <div className="pt-order__total">
              <span>Total</span>
              <strong>{money(selectedCents)}</strong>
            </div>

            {selectedGroups.length > 1 && (
              <p className="pt-note">
                Each agency is paid separately, so you&rsquo;ll get a receipt for each one.
              </p>
            )}

            {submitError && (
              <div className="pt-banner" role="alert">
                {submitError}
              </div>
            )}

            <button
              type="button"
              className="pt-button pt-button--primary pt-button--block"
              onClick={handlePay}
              disabled={submitting || methodsLoading}
            >
              {submitting ? 'Processing payment\u2026' : `Pay ${money(selectedCents)}`}
            </button>
          </aside>
        </div>
      </>
    );
  }

  /* ------------------------------ step: result ----------------------------- */

  function renderResult() {
    const succeeded = results.filter((p) => p.status === 'succeeded');
    const failed = results.filter((p) => p.status !== 'succeeded');
    const paidCents = succeeded.reduce((sum, p) => sum + toCents(p.amount), 0);

    let title = 'Payment complete';
    if (results.length === 0) title = 'We couldn\u2019t confirm your payment';
    else if (succeeded.length === 0) title = 'Your payment didn\u2019t go through';
    else if (failed.length > 0) title = 'Some payments didn\u2019t go through';

    function agencyName(payment) {
      return (
        payment.agency_name ||
        payableGroups.find((g) => g.id === payment.agency_id)?.name ||
        'Toll agency'
      );
    }

    return (
      <>
        <div className="pt-step-head">
          <div>
            <h2 ref={headingRef} tabIndex={-1}>
              {title}
            </h2>
            {succeeded.length > 0 && (
              <p className="pt-step-head__sub">
                {money(paidCents)} paid to {plural(succeeded.length, 'agency', 'agencies')}.
              </p>
            )}
          </div>
        </div>

        <section className="toll-section pt-receipt">
          {results.length === 0 ? (
            <p className="page-empty">
              The server didn&rsquo;t send a receipt back. Check your toll history to see whether the
              payment went through before you try again.
            </p>
          ) : (
            <ul className="pt-receipt-list">
              {results.map((payment, index) => {
                const ok = payment.status === 'succeeded';
                return (
                  <li
                    key={payment.reference || `${payment.agency_id}-${index}`}
                    className={`pt-receipt-row pt-receipt-row--${ok ? 'ok' : 'failed'}`}
                  >
                    <span className="pt-receipt-row__icon" aria-hidden="true">
                      {ok ? '\u2713' : '!'}
                    </span>
                    <div className="pt-receipt-row__body">
                      <strong>{agencyName(payment)}</strong>
                      {ok ? (
                        <span>
                          Reference {payment.reference}
                          {payment.paid_at ? `, paid ${formatDateTime(payment.paid_at)}` : ''}
                        </span>
                      ) : (
                        <span>
                          {payment.error ||
                            'The payment was declined. Try a different card or payment method.'}
                        </span>
                      )}
                    </div>
                    <strong className="pt-receipt-row__amount">{money(toCents(payment.amount))}</strong>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="pt-actions">
            {failed.length > 0 && (
              <button type="button" className="pt-button pt-button--primary" onClick={startCheckout}>
                Try the unpaid tolls again
              </button>
            )}
            <button
              type="button"
              className={`pt-button${failed.length === 0 ? ' pt-button--primary' : ''}`}
              onClick={finish}
            >
              {failed.length === 0 ? 'Done' : 'Back to your tolls'}
            </button>
          </div>
        </section>
      </>
    );
  }

  /* -------------------------------- render -------------------------------- */

  // Only block on loading when there's nothing to show yet; a background reload
  // after a payment keeps the current list (and the receipt) on screen.
  if (loading && tolls.length === 0) {
    return (
      <div className="toll-section">
        <p className="page-empty">Loading your tolls&hellip;</p>
      </div>
    );
  }

  if (loadError && tolls.length === 0) {
    return (
      <div className="toll-section">
        <div className="toll-history-error">
          <p role="alert">{loadError}</p>
          <button type="button" className="text-button" onClick={onReload}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const currentIndex = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="pt-page">
      <ol className="pt-steps" aria-label="Payment progress">
        {STEPS.map((s, i) => {
          const state = i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'todo';
          return (
            <li
              key={s.id}
              className={`pt-step pt-step--${state}`}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              <span className="pt-step__num" aria-hidden="true">
                {state === 'done' ? '\u2713' : i + 1}
              </span>
              {s.label}
            </li>
          );
        })}
      </ol>

      {step === 'select' && renderSelect()}
      {step === 'checkout' && renderCheckout()}
      {step === 'result' && renderResult()}
    </div>
  );
}