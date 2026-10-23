"""
Synthetic toll data for demos.

Used by the "Generate dataset" button (core.views.GenerateDemoTollsView), so
test data can be created from the frontend instead of the terminal. It only
ever writes toll activity for vehicles the caller already owns; it never
creates user accounts or vehicles.

Every generated toll gets an external_id starting with DEMO_ID_PREFIX, so demo
rows are easy to tell apart (and delete) later:

    TollTransaction.objects.filter(external_id__startswith="DEMO-").delete()
"""

import random
import uuid
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from .models import Notification, TollAgency, TollTransaction

DEMO_ID_PREFIX = "DEMO-"
DEFAULT_PER_VEHICLE = 12
MAX_PER_VEHICLE = 50

# Each agency keeps its own realistic locations, so a transaction never pairs
# e.g. a Florida agency with an Illinois tollway location.
AGENCY_LOCATIONS = {
    "Illinois Tollway": ("IL", ["I-294 / Touhy Ave", "I-90 / Jane Addams", "I-88 / Aurora"]),
    "Indiana Toll Road (ITRCC)": ("IN", ["Indiana Toll Road MP 15", "Indiana Toll Road MP 42"]),
    "Chicago Skyway": ("IL", ["Chicago Skyway Plaza"]),
    "E-ZPass": ("NJ", ["NJ Turnpike Exit 8", "Garden State Parkway MP 105"]),
    "SunPass": ("FL", ["Florida's Turnpike MP 45", "I-95 Express Lanes Miami"]),
}

STATUS_CHOICES = ["paid", "paid", "paid", "unpaid", "unpaid", "pending"]


def _get_agency(name, state):
    return (
        TollAgency.objects.filter(name=name, state=state).first()
        or TollAgency.objects.create(name=name, state=state)
    )


def generate_demo_tolls(user, vehicles, count=DEFAULT_PER_VEHICLE):
    """Create `count` demo tolls for each vehicle in `vehicles` (all owned by
    `user`). Returns a dict of counts for the API response."""
    count = max(1, min(int(count), MAX_PER_VEHICLE))
    now = timezone.now()
    grace = TollTransaction.DUE_DATE_GRACE_DAYS

    agencies = [_get_agency(name, state) for name, (state, _locs) in AGENCY_LOCATIONS.items()]

    created = []
    with transaction.atomic():
        for v_index, vehicle in enumerate(vehicles):
            for i in range(count):
                agency = random.choice(agencies)
                _state, locations = AGENCY_LOCATIONS[agency.name]

                if v_index == 0 and i == 0:
                    # Guarantee one unpaid toll that is due in 2 days, so the
                    # due-date reminder feature can always be demonstrated.
                    status = "unpaid"
                    timestamp = now - timedelta(days=grace - 2)
                else:
                    status = random.choice(STATUS_CHOICES)
                    # Up to 45 days back, so some unpaid tolls are already
                    # due soon or overdue.
                    timestamp = now - timedelta(
                        days=random.randint(0, 45),
                        hours=random.randint(0, 23),
                        minutes=random.randint(0, 59),
                    )

                created.append(
                    TollTransaction.objects.create(
                        external_id=f"{DEMO_ID_PREFIX}{uuid.uuid4().hex[:16]}",
                        vehicle=vehicle,
                        toll_agency=agency,
                        location=random.choice(locations),
                        amount=round(random.uniform(2.5, 9.5), 2),
                        timestamp=timestamp,
                        due_date=timestamp.date() + timedelta(days=grace),
                        status=status,
                    )
                )

        # In-app alerts for the newest unpaid/pending tolls. bulk_create skips
        # the post_save signal on purpose: one click should not fire off
        # several real emails. Type 'new_toll' (not 'payment_due') so the
        # send_due_date_reminders command still sends its own reminder.
        needs_attention = sorted(
            (t for t in created if t.status in ("unpaid", "pending")),
            key=lambda t: t.timestamp,
            reverse=True,
        )[:3]
        notifications = Notification.objects.bulk_create(
            Notification(
                user=user,
                transaction=t,
                type="new_toll",
                message=f"${t.amount} toll at {t.location} needs attention.",
            )
            for t in needs_attention
        )

    return {
        "tolls_created": len(created),
        "vehicles": len(vehicles),
        "notifications_created": len(notifications),
    }
