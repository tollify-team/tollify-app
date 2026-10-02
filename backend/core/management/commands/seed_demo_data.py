import random
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import Notification, TollAgency, TollTransaction

AGENCIES = [
    ("Illinois Tollway", "IL"),
    ("Indiana Toll Road (ITRCC)", "IN"),
    ("Chicago Skyway", "IL"),
    ("E-ZPass", "NJ"),
    ("SunPass", "FL"),
]

LOCATIONS = [
    "I-294 / Touhy Ave",
    "I-90 / Jane Addams",
    "Indiana Toll Road MP 15",
    "Chicago Skyway Plaza",
    "I-95 / Exit 8",
    "Turnpike Mile 45",
]

STATUS_CHOICES = ["paid", "paid", "paid", "unpaid", "unpaid", "pending"]


class Command(BaseCommand):
    help = "Seed synthetic toll agencies, toll transactions, and notifications for demo purposes."

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            help="Only seed data for the user with this email. If omitted, seeds for every user with at least one vehicle.",
        )
        parser.add_argument(
            "--count",
            type=int,
            default=12,
            help="Number of toll transactions to create per vehicle (default: 12).",
        )

    def handle(self, *args, **options):
        User = get_user_model()

        agencies = []
        for name, state in AGENCIES:
            agency, _ = TollAgency.objects.get_or_create(name=name, defaults={"state": state})
            agencies.append(agency)

        if options["email"]:
            users = User.objects.filter(email__iexact=options["email"])
            if not users.exists():
                self.stderr.write(self.style.ERROR(f"No user found with email {options['email']}"))
                return
        else:
            users = User.objects.filter(vehicles__isnull=False).distinct()

        total_created = 0
        users_touched = 0

        for user in users:
            vehicles = list(user.vehicles.all())
            if not vehicles:
                continue

            users_touched += 1

            for vehicle in vehicles:
                for _ in range(options["count"]):
                    agency = random.choice(agencies)
                    status = random.choice(STATUS_CHOICES)
                    days_ago = random.randint(0, 30)
                    timestamp = timezone.now() - timedelta(
                        days=days_ago,
                        hours=random.randint(0, 23),
                        minutes=random.randint(0, 59),
                    )
                    TollTransaction.objects.create(
                        vehicle=vehicle,
                        toll_agency=agency,
                        location=random.choice(LOCATIONS),
                        amount=round(random.uniform(2.5, 9.5), 2),
                        timestamp=timestamp,
                        status=status,
                    )
                    total_created += 1

            unpaid = TollTransaction.objects.filter(
                vehicle__in=vehicles, status__in=["unpaid", "pending"]
            ).order_by("-timestamp")[:3]

            for txn in unpaid:
                Notification.objects.get_or_create(
                    user=user,
                    transaction=txn,
                    defaults={
                        "type": "payment_due" if txn.status == "pending" else "new_toll",
                        "message": f"${txn.amount} toll at {txn.location} needs attention.",
                    },
                )

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded {total_created} toll transactions across {users_touched} user(s)."
            )
        )