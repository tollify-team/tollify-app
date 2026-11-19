"""
Toll notifications: in-app alerts + emails.

  notify_new_tolls(user, tolls)   - called by the Sync tolls endpoint
  send_due_reminders()            - called by `manage.py send_due_date_reminders`
  confirm_toll_paid(toll)         - called by the mark-paid endpoint

Both create Notification rows with bulk_create on purpose. bulk_create skips
the post_save signal in signals.py (which emails once per Notification), so a
user with several tolls gets ONE digest email instead of one email per toll.
"""

import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from .emails import (
    send_new_toll_email,
    send_payment_receipt_email,
    send_payment_reminder_email,
)
from .models import Notification, TollTransaction

logger = logging.getLogger(__name__)

# A toll counts as "owed" until it is paid.
OWED_STATUSES = ("unpaid", "pending")

# Only tolls posted in the last few days trigger a "new toll" alert. Older
# ones that show up on the first sync are history, not news.
NEW_TOLL_ALERT_DAYS = 2

# Send the "due soon" reminder when this many days (or fewer) are left.
REMINDER_DAYS_BEFORE_DUE = 3


def notify_new_tolls(user, tolls):
    """Alert (in-app + one email) for tolls that were just detected."""
    cutoff = timezone.now() - timedelta(days=NEW_TOLL_ALERT_DAYS)
    recent = [t for t in tolls if t.timestamp >= cutoff]
    if not recent:
        return 0

    Notification.objects.bulk_create(
        Notification(
            user=user,
            transaction=t,
            type="new_toll",
            message=(
                f"New toll: ${t.amount} at {t.location} ({t.vehicle.license_plate})"
                + (f". Pay by {t.due_date:%b %d}." if t.due_date else ".")
            ),
        )
        for t in recent
    )
    if user.email:
        send_new_toll_email(user, recent)
    return len(recent)


def _reminder_message(toll, today):
    base = f"${toll.amount} toll at {toll.location} ({toll.vehicle.license_plate})"
    days = (toll.due_date - today).days
    if days < 0:
        return f"{base} was due {toll.due_date:%b %d} and is now overdue."
    if days == 0:
        return f"{base} is due today."
    return f"{base} is due {toll.due_date:%b %d} ({days} day{'s' if days != 1 else ''} left)."


def send_due_reminders(today=None):
    """Remind users about owed tolls that are close to, or past, their due date.

    Each toll is reminded at most once per stage ('payment_due' then later
    'payment_overdue'), so running this as often as you like never repeats an
    alert. Returns a dict of counts."""
    today = today or timezone.localdate()
    soon_cutoff = today + timedelta(days=REMINDER_DAYS_BEFORE_DUE)

    owed = list(
        TollTransaction.objects
        .filter(status__in=OWED_STATUSES, due_date__isnull=False, due_date__lte=soon_cutoff)
        # A toll someone has reported as wrong is not nagged about until an
        # admin has decided the report.
        .exclude(disputes__status="open")
        .select_related("vehicle", "vehicle__user", "toll_agency")
        .order_by("due_date")
    )
    already = set(
        Notification.objects
        .filter(transaction__in=owed, type__in=("payment_due", "payment_overdue"))
        .values_list("transaction_id", "type")
    )

    by_user = {}
    for toll in owed:
        stage = "payment_overdue" if toll.due_date < today else "payment_due"
        if (toll.id, stage) in already:
            continue
        groups = by_user.setdefault(toll.vehicle.user, {"payment_due": [], "payment_overdue": []})
        groups[stage].append(toll)

    result = {"users": 0, "due_soon": 0, "overdue": 0, "emails_failed": 0}
    for user, groups in by_user.items():
        Notification.objects.bulk_create(
            Notification(user=user, transaction=t, type=stage, message=_reminder_message(t, today))
            for stage, tolls in groups.items()
            for t in tolls
        )
        if user.email and not send_payment_reminder_email(
            user, groups["payment_due"], groups["payment_overdue"], today
        ):
            result["emails_failed"] += 1

        result["users"] += 1
        result["due_soon"] += len(groups["payment_due"])
        result["overdue"] += len(groups["payment_overdue"])

    return result


def confirm_toll_paid(toll, confirmed_by=None):
    """The ONE place a toll becomes 'paid'. Returns (changed, receipt_sent).

    confirmed_by is the person who clicked "mark as paid". Leave it out when
    the toll's owner confirms their own toll. When a fleet manager confirms
    a driver's toll, pass the manager: the receipt email then goes to the
    manager (who did it), and the driver only gets the in-app alert.

    The status flip is a single conditional UPDATE, so if two requests confirm
    the same toll at once (double-click, two tabs, a retry) exactly one of them
    changes it. Only that one records the in-app alert and sends the receipt
    email, so the user can never get a second email for the same payment.

    The alert uses bulk_create on purpose (like the other helpers in this
    file): it skips the generic post_save email in signals.py, which would
    otherwise send a second, bare email on top of the receipt.

    The receipt goes out after the database change has committed and never
    raises: if the email fails, the toll is still paid."""
    owner = toll.vehicle.user
    by_other = confirmed_by is not None and confirmed_by.pk != owner.pk

    with transaction.atomic():
        changed = (
            TollTransaction.objects
            .filter(pk=toll.pk)
            .exclude(status="paid")
            .update(status="paid", paid_at=timezone.now())
        )
        if changed:
            Notification.objects.bulk_create([
                Notification(
                    user=owner,
                    transaction=toll,
                    type="payment_confirmed",
                    message=(
                        f"Your fleet manager marked your ${toll.amount} toll to "
                        f"{toll.toll_agency.name} as paid."
                        if by_other else
                        f"Payment of ${toll.amount} to {toll.toll_agency.name} "
                        "marked as paid."
                    ),
                )
            ])

    toll.status = "paid"  # keep the in-memory object in step with the database
    if changed:
        toll.refresh_from_db(fields=["paid_at"])
    if not changed:
        return False, False

    recipient = confirmed_by if by_other else owner
    receipt_sent = bool(recipient.email) and bool(
        send_payment_receipt_email(recipient, toll, paid_for=owner if by_other else None)
    )
    return True, receipt_sent