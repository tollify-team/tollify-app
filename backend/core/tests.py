from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core import mail
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from core.models import Notification, TollAgency, TollTransaction, Vehicle
from core.payment_rules import DEFAULT_PAYMENT_WINDOW_DAYS, payment_window_days


class PaymentRulesTests(TestCase):
    def test_real_world_windows(self):
        self.assertEqual(payment_window_days('Illinois Tollway'), 14)
        self.assertEqual(payment_window_days('Indiana Toll Road (ITRCC)'), 30)
        self.assertEqual(payment_window_days('Indiana Toll Road'), 30)
        self.assertEqual(payment_window_days('Chicago Skyway'), 7)
        self.assertEqual(payment_window_days('SunPass'), 30)
        self.assertEqual(payment_window_days('E-ZPass'), 30)

    def test_unknown_agency_uses_default(self):
        self.assertEqual(payment_window_days('Some New Agency'), DEFAULT_PAYMENT_WINDOW_DAYS)
        self.assertEqual(payment_window_days(None), DEFAULT_PAYMENT_WINDOW_DAYS)


class BaseTollTestCase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='a@example.com', email='a@example.com', password='x-Strong-pass-1',
            first_name='Ana',
        )
        self.vehicle = Vehicle.objects.create(user=self.user, license_plate='ABC123', state='IL')
        self.agency = TollAgency.objects.create(name='Illinois Tollway', state='IL')
        self.today = timezone.localdate()

    def make_toll(self, status='unpaid', due_in_days=2, ext='T1', user_vehicle=None, amount='4.50'):
        return TollTransaction.objects.create(
            external_id=ext, vehicle=user_vehicle or self.vehicle, toll_agency=self.agency,
            location='I-294', amount=amount, timestamp=timezone.now(),
            due_date=self.today + timedelta(days=due_in_days), status=status,
        )


class DueDateTests(BaseTollTestCase):
    def test_due_date_uses_the_agency_payment_window(self):
        toll = TollTransaction.objects.create(
            external_id='D1', vehicle=self.vehicle, toll_agency=self.agency,
            location='x', amount='1.00', timestamp=timezone.now(), status='unpaid',
        )
        self.assertEqual(toll.due_date, toll.timestamp.date() + timedelta(days=14))

        skyway = TollAgency.objects.create(name='Chicago Skyway', state='IL')
        toll2 = TollTransaction.objects.create(
            external_id='D2', vehicle=self.vehicle, toll_agency=skyway,
            location='x', amount='1.00', timestamp=timezone.now(), status='unpaid',
        )
        self.assertEqual(toll2.due_date, toll2.timestamp.date() + timedelta(days=7))

    def test_explicit_due_date_is_kept(self):
        toll = self.make_toll(due_in_days=9)
        self.assertEqual(toll.due_date, self.today + timedelta(days=9))

    def test_serializer_exposes_due_date(self):
        from core.serializers import TollTransactionSerializer
        self.assertIn('due_date', TollTransactionSerializer(self.make_toll()).data)


class DueReminderTests(BaseTollTestCase):
    def run_command(self):
        out = StringIO()
        call_command('send_due_date_reminders', stdout=out)
        return out.getvalue()

    def test_due_soon_toll_gets_alert_and_email(self):
        self.make_toll(due_in_days=2)
        self.run_command()
        n = Notification.objects.get(type='payment_due')
        self.assertIn('2 days left', n.message)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ['a@example.com'])
        self.assertIn('due soon', mail.outbox[0].subject)
        self.assertIn('I-294', mail.outbox[0].body)

    def test_pending_tolls_count_as_owed(self):
        self.make_toll(status='pending', due_in_days=1)
        self.run_command()
        self.assertEqual(len(mail.outbox), 1)

    def test_overdue_toll_gets_overdue_notice(self):
        self.make_toll(due_in_days=-5)
        self.run_command()
        self.assertEqual(Notification.objects.filter(type='payment_overdue').count(), 1)
        self.assertIn('overdue', mail.outbox[0].subject)
        self.assertIn('5 days overdue', mail.outbox[0].body)

    def test_toll_far_from_due_date_is_left_alone(self):
        self.make_toll(due_in_days=10)
        self.run_command()
        self.assertEqual(Notification.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_paid_toll_is_never_reminded(self):
        self.make_toll(status='paid', due_in_days=-3)
        self.run_command()
        self.assertEqual(len(mail.outbox), 0)

    def test_running_twice_does_not_repeat_anything(self):
        self.make_toll(due_in_days=1)
        self.run_command()
        self.run_command()
        self.assertEqual(Notification.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_one_digest_email_per_user_not_one_per_toll(self):
        self.make_toll(due_in_days=1, ext='A')
        self.make_toll(due_in_days=2, ext='B')
        self.make_toll(due_in_days=-4, ext='C')
        self.run_command()
        self.assertEqual(Notification.objects.count(), 3)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('Total to pay: $13.50', mail.outbox[0].body)

    def test_due_soon_then_overdue_gets_a_second_notice(self):
        toll = self.make_toll(due_in_days=1)
        self.run_command()
        TollTransaction.objects.filter(pk=toll.pk).update(due_date=self.today - timedelta(days=1))
        self.run_command()
        types = sorted(Notification.objects.values_list('type', flat=True))
        self.assertEqual(types, ['payment_due', 'payment_overdue'])
        self.assertEqual(len(mail.outbox), 2)

    def test_each_user_only_gets_their_own_tolls(self):
        other = User.objects.create_user(username='b@example.com', email='b@example.com', password='x-Strong-pass-1')
        ov = Vehicle.objects.create(user=other, license_plate='ZZZ999', state='IL')
        self.make_toll(due_in_days=1, ext='A')
        self.make_toll(due_in_days=1, ext='B', user_vehicle=ov)
        self.run_command()
        self.assertEqual(sorted(m.to[0] for m in mail.outbox), ['a@example.com', 'b@example.com'])
        for m in mail.outbox:
            self.assertNotIn('ZZZ999' if m.to[0] == 'a@example.com' else 'ABC123', m.body)

    def test_user_without_email_still_gets_in_app_alert(self):
        self.user.email = ''
        self.user.save()
        self.make_toll(due_in_days=1)
        self.run_command()
        self.assertEqual(Notification.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 0)


def fake_event(ext, days_ago, status='pending', agency='Illinois Tollway'):
    return {
        'external_id': ext, 'license_plate': 'ABC123', 'agency_name': agency, 'agency_state': 'IL',
        'location': 'I-294 / Touhy Ave', 'amount': 4.5,
        'timestamp': timezone.now() - timedelta(days=days_ago), 'status': status,
    }


class NewTollAlertTests(BaseTollTestCase):
    """Sync tolls: POST /api/tolls/sync/"""

    URL = '/api/tolls/sync/'

    def sync(self, events):
        self.client.force_login(self.user)
        with patch('core.views.generate_mock_events', return_value=events):
            return self.client.post(self.URL)

    def test_new_recent_toll_creates_alert_and_email(self):
        resp = self.sync([fake_event('N1', days_ago=0)])
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['new_tolls'], 1)
        self.assertEqual(Notification.objects.filter(type='new_toll').count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ['a@example.com'])
        self.assertIn('new toll', mail.outbox[0].subject)
        self.assertIn('I-294 / Touhy Ave', mail.outbox[0].body)

    def test_old_backfilled_tolls_do_not_trigger_alerts(self):
        self.sync([fake_event('O1', days_ago=20), fake_event('O2', days_ago=40)])
        self.assertEqual(TollTransaction.objects.count(), 2)
        self.assertEqual(Notification.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_several_new_tolls_make_one_email(self):
        self.sync([fake_event('N1', 0), fake_event('N2', 1)])
        self.assertEqual(Notification.objects.filter(type='new_toll').count(), 2)
        self.assertEqual(len(mail.outbox), 1)

    def test_syncing_the_same_tolls_again_does_not_alert_again(self):
        events = [fake_event('N1', 0)]
        self.sync(events)
        self.sync(events)
        self.assertEqual(Notification.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_synced_tolls_get_real_world_due_dates(self):
        self.sync([
            fake_event('I1', 0, agency='Illinois Tollway'),
            fake_event('S1', 0, agency='Chicago Skyway'),
            fake_event('P1', 0, agency='Indiana Toll Road'),
        ])
        due = {t.toll_agency.name: (t.due_date - t.timestamp.date()).days for t in TollTransaction.objects.all()}
        self.assertEqual(due, {'Illinois Tollway': 14, 'Chicago Skyway': 7, 'Indiana Toll Road': 30})

    def test_real_mock_generator_end_to_end(self):
        """No patching: the real mock API + sync + due dates."""
        self.client.force_login(self.user)
        resp = self.client.post(self.URL)
        self.assertEqual(resp.status_code, 200)
        tolls = TollTransaction.objects.filter(vehicle__user=self.user)
        self.assertTrue(tolls.exists())
        self.assertFalse(tolls.filter(due_date__isnull=True).exists())
        # the always-fresh toll from the mock API produces a new-toll alert
        self.assertGreaterEqual(Notification.objects.filter(type='new_toll').count(), 1)
        self.assertGreaterEqual(len(mail.outbox), 1)

class BulkMarkPaidTests(BaseTollTestCase):
    URL = '/api/tolls/bulk-mark-paid/'

    def setUp(self):
        super().setUp()
        self.client.force_login(self.user)

    def mark_bulk(self, ids):
        return self.client.post(
            self.URL,
            data={'ids': ids},
            content_type='application/json',
        )

    def test_marks_same_agency_tolls_and_sends_one_confirmation(self):
        first = self.make_toll(ext='B1', amount='4.50')
        second = self.make_toll(
            ext='B2', status='pending', amount='6.00'
        )

        response = self.mark_bulk([first.id, second.id])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['updated'], 2)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(first.status, 'paid')
        self.assertEqual(second.status, 'paid')
        self.assertEqual(
            Notification.objects.filter(type='payment_confirmed').count(),
            1,
        )
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('$10.50', mail.outbox[0].body)

    def test_rejects_different_agencies_without_changing_any_toll(self):
        first = self.make_toll(ext='B1')
        second = self.make_toll(ext='B2')
        second.toll_agency = TollAgency.objects.create(
            name='Chicago Skyway', state='IL'
        )
        second.save(update_fields=['toll_agency'])

        response = self.mark_bulk([first.id, second.id])

        self.assertEqual(response.status_code, 400)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(first.status, 'unpaid')
        self.assertEqual(second.status, 'unpaid')
        self.assertFalse(Notification.objects.exists())

    def test_rejects_another_users_toll_without_partial_update(self):
        first = self.make_toll(ext='B1')
        other = User.objects.create_user(
            username='other', password='other-password'
        )
        other_vehicle = Vehicle.objects.create(
            user=other, license_plate='XYZ999', state='WI'
        )
        second = self.make_toll(ext='B2', user_vehicle=other_vehicle)

        response = self.mark_bulk([first.id, second.id])

        self.assertEqual(response.status_code, 400)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(first.status, 'unpaid')
        self.assertEqual(second.status, 'unpaid')

    def test_rejects_already_paid_toll_without_partial_update(self):
        first = self.make_toll(ext='B1')
        second = self.make_toll(ext='B2', status='paid')

        response = self.mark_bulk([first.id, second.id])

        self.assertEqual(response.status_code, 400)
        first.refresh_from_db()
        self.assertEqual(first.status, 'unpaid')
        self.assertEqual(
            Notification.objects.filter(type='payment_confirmed').count(),
            0,
        )

    def test_repeated_confirmation_does_not_create_another_alert(self):
        first = self.make_toll(ext='B1')
        second = self.make_toll(ext='B2')

        self.assertEqual(
            self.mark_bulk([first.id, second.id]).status_code, 200
        )
        self.assertEqual(
            self.mark_bulk([first.id, second.id]).status_code, 400
        )
        self.assertEqual(
            Notification.objects.filter(type='payment_confirmed').count(),
            1,
        )