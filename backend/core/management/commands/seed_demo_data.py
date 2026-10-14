import random
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from core.models import FleetOrganization, Notification, TollAgency, TollTransaction

# Each agency keeps its own realistic set of locations, so a transaction
# never pairs e.g. a Florida agency with an Illinois tollway location.
AGENCY_LOCATIONS = {
    "Illinois Tollway": ("IL", ["I-294 / Touhy Ave", "I-90 / Jane Addams", "I-88 / Aurora"]),
    "Indiana Toll Road (ITRCC)": ("IN", ["Indiana Toll Road MP 15", "Indiana Toll Road MP 42"]),
    "Chicago Skyway": ("IL", ["Chicago Skyway Plaza"]),
    "E-ZPass": ("NJ", ["NJ Turnpike Exit 8", "Garden State Parkway MP 105"]),
    "SunPass": ("FL", ["Florida's Turnpike MP 45", "I-95 Express Lanes Miami"]),
}

STATUS_CHOICES = ["paid", "paid", "paid", "unpaid", "unpaid", "pending"]


class Command(BaseCommand):
    help = (
        "Seed synthetic toll agencies, toll transactions, and notifications for demo "
        "purposes. Never creates user accounts — only adds toll activity for users "
        "and vehicles that already exist via real registration."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            help="Only seed data for the user with this email.",
        )
        parser.add_argument(
            "--join-code",
            help=(
                "Seed data for every real member (manager + drivers) of the fleet "
                "with this join code, instead of a single --email."
            ),
        )
        parser.add_argument(
            "--count",
            type=int,
            default=12,
            help="Number of toll transactions to create per vehicle (default: 12).",
        )

    def handle(self, *args, **options):
        User = get_user_model()

        if options["email"] and options["join_code"]:
            raise CommandError("Use either --email or --join-code, not both.")

        agencies = []
        for name, (state, _locations) in AGENCY_LOCATIONS.items():
            agency, _ = TollAgency.objects.get_or_create(name=name, defaults={"state": state})
            agencies.append(agency)

        if options["email"]:
            users = User.objects.filter(email__iexact=options["email"])
            if not users.exists():
                self.stderr.write(self.style.ERROR(f"No user found with email {options['email']}"))
                return

        elif options["join_code"]:
            code = options["join_code"].strip().upper()
            try:
                fleet = FleetOrganization.objects.get(join_code=code)
            except FleetOrganization.DoesNotExist:
                raise CommandError(f"No fleet found with join code {code}")

            users = User.objects.filter(fleet_memberships__fleet=fleet).distinct()
            if not users.exists():
                self.stderr.write(
                    self.style.ERROR(f"Fleet '{fleet.name}' ({code}) has no real members yet.")
                )
                return

        else:
            users = User.objects.filter(vehicles__isnull=False).distinct()

        total_created = 0
        users_touched = 0

        for user in users:
            vehicles = list(user.vehicles.all())
            if not vehicles:
                self.stdout.write(
                    self.style.WARNING(f"Skipping {user.email} — no vehicle added yet.")
                )
                continue

            users_touched += 1

            for vehicle in vehicles:
                for _ in range(options["count"]):
                    agency = random.choice(agencies)
                    _state, locations = AGENCY_LOCATIONS[agency.name]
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
                        location=random.choice(locations),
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