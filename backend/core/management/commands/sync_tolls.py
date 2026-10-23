import time

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from core.toll_sync import sync_user_tolls


class Command(BaseCommand):
    help = "Sync mock tolls for users with vehicles, once or at an interval."

    def add_arguments(self, parser):
        parser.add_argument(
            "--every",
            type=int,
            default=0,
            metavar="SECONDS",
            help="Repeat every SECONDS; omit to run once.",
        )
        parser.add_argument(
            "--user-id",
            type=int,
            help="Sync only this user (useful for local testing).",
        )

    def handle(self, *args, **options):
        every = options["every"]
        if every < 0:
            raise CommandError("--every must be zero or greater.")

        User = get_user_model()

        try:
            while True:
                users = User.objects.filter(is_active=True)
                if options["user_id"] is not None:
                    users = users.filter(pk=options["user_id"])
                users = users.filter(vehicles__isnull=False).distinct()

                user_count = 0
                toll_count = 0
                for user in users.iterator():
                    toll_count += sync_user_tolls(user)
                    user_count += 1

                self.stdout.write(self.style.SUCCESS(
                    f"Synced {user_count} user(s); imported {toll_count} new toll(s)."
                ))

                if not every:
                    break
                time.sleep(every)
        except KeyboardInterrupt:
            self.stdout.write("Stopped.")