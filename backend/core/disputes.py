"""
Toll reports ("disputes"): the one place they are opened and decided.

  open_dispute(toll, reporter, reason, description)   - driver / fleet manager
  decide_dispute(dispute, admin, status, response)    - admin

Both write Notification rows with bulk_create on purpose: that skips the
generic post_save email in signals.py, so each person gets exactly one
purpose-written email instead of a second, bare one.
"""

import logging

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone

from .emails import (
    send_dispute_admin_alert_email,
    send_dispute_received_email,
    send_dispute_update_email,
)
from .models import Notification, TollDispute

logger = logging.getLogger(__name__)

MAX_ADMIN_ALERTS = 20


class DisputeAlreadyOpen(Exception):
    """This toll already has an open report."""


class DisputeAlreadyDecided(Exception):
    """An admin (or another request) already decided this report."""


def _short(toll):
    return f"${toll.amount} toll at {toll.location} ({toll.vehicle.license_plate})"


def open_dispute(toll, reporter, reason, description=""):
    owner = toll.vehicle.user
    try:
        with transaction.atomic():
            if TollDispute.objects.filter(toll=toll, status="open").exists():
                raise DisputeAlreadyOpen()
            dispute = TollDispute.objects.create(
                toll=toll, reporter=reporter, reason=reason, description=description.strip()
            )
            notes = [Notification(
                user=reporter, transaction=toll, type="dispute_update",
                message=f"We received your report about the {_short(toll)}. An admin will review it."[:255],
            )]
            if owner.pk != reporter.pk:
                notes.append(Notification(
                    user=owner, transaction=toll, type="dispute_update",
                    message=f"A problem was reported with your {_short(toll)}. An admin will review it."[:255],
                ))
            Notification.objects.bulk_create(notes)
    except IntegrityError:
        # Two requests raced past the exists() check; the database constraint won.
        raise DisputeAlreadyOpen()

    # Emails go out after the report is saved and never raise.
    if reporter.email:
        send_dispute_received_email(reporter, dispute)
    User = get_user_model()
    admins = User.objects.filter(is_staff=True, is_active=True).exclude(email="")[:MAX_ADMIN_ALERTS]
    for admin in admins:
        send_dispute_admin_alert_email(admin, dispute)
    return dispute


def decide_dispute(dispute, admin, status, response):
    """status is 'resolved' or 'rejected'. Only an open report can be decided,
    and only once: the conditional UPDATE means a double click or two admins at
    once cannot send two emails."""
    now = timezone.now()
    with transaction.atomic():
        changed = (
            TollDispute.objects.filter(pk=dispute.pk, status="open")
            .update(status=status, admin_response=response.strip(), resolved_by=admin, resolved_at=now)
        )
        if not changed:
            raise DisputeAlreadyDecided()
        dispute.refresh_from_db()
        toll = dispute.toll
        verdict = "resolved" if status == "resolved" else "closed without changes"
        notes = [Notification(
            user=dispute.reporter, transaction=toll, type="dispute_update",
            message=f"Your report about the {_short(toll)} was {verdict}. {dispute.admin_response}"[:255],
        )]
        owner = toll.vehicle.user
        if owner.pk != dispute.reporter_id:
            notes.append(Notification(
                user=owner, transaction=toll, type="dispute_update",
                message=f"The report about your {_short(toll)} was {verdict}."[:255],
            ))
        Notification.objects.bulk_create(notes)

    if dispute.reporter.email:
        send_dispute_update_email(dispute.reporter, dispute)
    return dispute
