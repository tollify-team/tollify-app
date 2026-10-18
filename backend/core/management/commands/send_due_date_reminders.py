"""
Emails users about owed tolls that are close to their due date or overdue.

    python manage.py send_due_date_reminders            # check once, then exit
    python manage.py send_due_date_reminders --every 3600   # keep running, check hourly

For a real deployment run it once a day from cron / Windows Task Scheduler
(without --every). For local demos, leave `--every 60` running in a second
terminal next to `runserver`.

Safe to run as often as you like: each toll is reminded once when it is due
soon and once more if it becomes overdue (see core/notifications.py).
"""

import time

from django.core.management.base import BaseCommand

from core.notifications import REMINDER_DAYS_BEFORE_DUE, send_due_reminders


class Command(BaseCommand):
    help = "Emails users about owed tolls that are due soon or overdue."

    def add_arguments(self, parser):
        parser.add_argument(
            "--every",
            type=int,
            default=0,
            metavar="SECONDS",
            help="Keep running and check again every SECONDS (default: check once).",
        )

    def handle(self, *args, **options):
        every = options["every"]
        try:
            while True:
                r = send_due_reminders()
                self.stdout.write(self.style.SUCCESS(
                    f"{r['due_soon']} due-soon (within {REMINDER_DAYS_BEFORE_DUE} days) and "
                    f"{r['overdue']} overdue toll(s) reported to {r['users']} user(s)."
                ))
                if r["emails_failed"]:
                    self.stdout.write(self.style.ERROR(
                        f"{r['emails_failed']} email(s) failed to send - see the log above."
                    ))
                if not every:
                    break
                time.sleep(every)
        except KeyboardInterrupt:
            self.stdout.write("Stopped.")
