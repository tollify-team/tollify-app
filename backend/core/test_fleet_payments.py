"""
Fleet manager paying tolls:  POST /api/fleet/tolls/<id>/mark-paid/

A separate file so it does not touch your existing core/tests.py.
Run:  python manage.py test core.test_fleet_payments
"""

from datetime import timedelta

from django.contrib.auth.models import User
from django.core import mail
from django.test import TestCase
from django.utils import timezone

from core.models import (
    FleetMembership, FleetOrganization, Notification, Profile,
    TollAgency, TollTransaction, Vehicle,
)


def make_user(email, first='Pat', role='individual'):
    user = User.objects.create_user(
        username=email, email=email, password='x-Strong-pass-1', first_name=first
    )
    Profile.objects.create(user=user, role=role)
    return user


class FleetMarkPaidTests(TestCase):
    def setUp(self):
        self.manager = make_user('boss@example.com', 'Boss', role='fleet_manager')
        self.fleet = FleetOrganization.objects.create(name='Acme Fleet', owner=self.manager)
        FleetMembership.objects.create(fleet=self.fleet, user=self.manager, role='manager')

        self.driver = make_user('driver@example.com', 'Dana')
        FleetMembership.objects.create(fleet=self.fleet, user=self.driver, role='driver')

        self.other_driver = make_user('driver2@example.com', 'Dee')   # same fleet
        FleetMembership.objects.create(fleet=self.fleet, user=self.other_driver, role='driver')

        self.outsider = make_user('outsider@example.com', 'Olly')     # NOT in the fleet

        self.agency = TollAgency.objects.create(name='Illinois Tollway', state='IL')
        self.driver_toll = self.make_toll(self.driver, 'D1', 'DRV111')
        self.manager_toll = self.make_toll(self.manager, 'M1', 'MGR111')
        self.outsider_toll = self.make_toll(self.outsider, 'O1', 'OUT111')

    def make_toll(self, user, ext, plate, status='unpaid'):
        vehicle = Vehicle.objects.create(user=user, license_plate=plate, state='IL')
        return TollTransaction.objects.create(
            external_id=ext, vehicle=vehicle, toll_agency=self.agency,
            location='I-294', amount='4.50', timestamp=timezone.now() - timedelta(days=3),
            status=status,
        )

    def url(self, toll):
        return f'/api/fleet/tolls/{toll.pk}/mark-paid/'

    # ---- what a manager CAN do ------------------------------------------

    def test_manager_can_pay_a_drivers_toll(self):
        self.client.force_login(self.manager)
        resp = self.client.post(self.url(self.driver_toll))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['status'], 'paid')
        self.driver_toll.refresh_from_db()
        self.assertEqual(self.driver_toll.status, 'paid')

    def test_manager_can_pay_their_own_toll(self):
        self.client.force_login(self.manager)
        self.assertEqual(self.client.post(self.url(self.manager_toll)).status_code, 200)
        self.manager_toll.refresh_from_db()
        self.assertEqual(self.manager_toll.status, 'paid')

    def test_pending_tolls_can_be_paid_too(self):
        toll = self.make_toll(self.driver, 'D2', 'DRV222', status='pending')
        self.client.force_login(self.manager)
        self.assertEqual(self.client.post(self.url(toll)).status_code, 200)
        toll.refresh_from_db()
        self.assertEqual(toll.status, 'paid')

    def test_driver_gets_the_in_app_alert_so_reminders_stop(self):
        self.client.force_login(self.manager)
        self.client.post(self.url(self.driver_toll))
        self.assertTrue(
            Notification.objects.filter(
                user=self.driver, transaction=self.driver_toll, type='payment_confirmed'
            ).exists()
        )

    # ---- who receives what ----------------------------------------------

    def test_manager_gets_the_receipt_and_driver_only_the_in_app_alert(self):
        mail.outbox.clear()
        self.client.force_login(self.manager)
        resp = self.client.post(self.url(self.driver_toll))
        self.assertTrue(resp.json()['receipt_emailed'])
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.manager.email])
        self.assertIn('as paid for', mail.outbox[0].body)
        self.assertIn(self.driver.first_name, mail.outbox[0].body)
        note = Notification.objects.get(
            user=self.driver, transaction=self.driver_toll, type='payment_confirmed')
        self.assertIn('fleet manager', note.message)

    def test_manager_paying_their_own_toll_gets_the_normal_receipt(self):
        mail.outbox.clear()
        self.client.force_login(self.manager)
        self.client.post(self.url(self.manager_toll))
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.manager.email])
        self.assertNotIn('as paid for', mail.outbox[0].body)

    def test_individual_user_still_gets_the_normal_receipt(self):
        from core.notifications import confirm_toll_paid
        mail.outbox.clear()
        self.driver_toll.refresh_from_db()
        confirm_toll_paid(self.driver_toll)
        self.assertEqual(mail.outbox[0].to, [self.driver.email])
        self.assertNotIn('as paid for', mail.outbox[0].body)

    # ---- exactly one receipt --------------------------------------------

    def test_confirming_twice_does_not_duplicate_alert_or_email(self):
        self.client.force_login(self.manager)
        self.client.post(self.url(self.driver_toll))
        emails_after_first = len(mail.outbox)
        self.client.post(self.url(self.driver_toll))
        self.client.post(self.url(self.driver_toll))
        self.assertEqual(
            Notification.objects.filter(
                transaction=self.driver_toll, type='payment_confirmed'
            ).count(),
            1,
        )
        self.assertEqual(len(mail.outbox), emails_after_first)

    def test_paid_toll_is_not_reminded_afterwards(self):
        from django.core.management import call_command
        from io import StringIO

        TollTransaction.objects.filter(pk=self.driver_toll.pk).update(
            due_date=timezone.localdate() + timedelta(days=1)
        )
        self.client.force_login(self.manager)
        self.client.post(self.url(self.driver_toll))
        mail.outbox.clear()
        Notification.objects.filter(type__in=['payment_due', 'payment_overdue']).delete()
        call_command('send_due_date_reminders', stdout=StringIO())
        self.assertFalse(Notification.objects.filter(
            transaction=self.driver_toll, type__in=['payment_due', 'payment_overdue']).exists())

    # ---- what nobody else may do ----------------------------------------

    def test_manager_cannot_pay_a_toll_outside_their_fleet(self):
        self.client.force_login(self.manager)
        resp = self.client.post(self.url(self.outsider_toll))
        self.assertEqual(resp.status_code, 404)
        self.outsider_toll.refresh_from_db()
        self.assertEqual(self.outsider_toll.status, 'unpaid')

    def test_a_driver_cannot_use_the_fleet_endpoint(self):
        self.client.force_login(self.driver)
        resp = self.client.post(self.url(self.other_driver_toll()))
        self.assertEqual(resp.status_code, 403)

    def test_an_individual_user_cannot_use_the_fleet_endpoint(self):
        self.client.force_login(self.outsider)
        self.assertEqual(self.client.post(self.url(self.driver_toll)).status_code, 403)
        self.driver_toll.refresh_from_db()
        self.assertEqual(self.driver_toll.status, 'unpaid')

    def test_logged_out_requests_are_rejected(self):
        resp = self.client.post(self.url(self.driver_toll))
        self.assertIn(resp.status_code, (401, 403))
        self.driver_toll.refresh_from_db()
        self.assertEqual(self.driver_toll.status, 'unpaid')

    def test_a_manager_of_another_fleet_cannot_pay_this_fleets_tolls(self):
        rival = make_user('rival@example.com', 'Rae', role='fleet_manager')
        rival_fleet = FleetOrganization.objects.create(name='Rival Fleet', owner=rival)
        FleetMembership.objects.create(fleet=rival_fleet, user=rival, role='manager')
        self.client.force_login(rival)
        self.assertEqual(self.client.post(self.url(self.driver_toll)).status_code, 404)

    def test_only_post_is_allowed(self):
        self.client.force_login(self.manager)
        self.assertEqual(self.client.get(self.url(self.driver_toll)).status_code, 405)

    # ---- existing behaviour that must keep working ----------------------

    def test_manager_still_sees_the_whole_fleets_tolls(self):
        self.client.force_login(self.manager)
        ids = {t['id'] for t in self.client.get('/api/fleet/tolls/').json()}
        self.assertEqual(ids, {self.driver_toll.id, self.manager_toll.id})

    def test_individual_pay_flow_is_unchanged(self):
        self.client.force_login(self.outsider)
        resp = self.client.post(f'/api/tolls/{self.outsider_toll.pk}/mark-paid/')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['status'], 'paid')
        # ...and can't be used on someone else's toll
        self.assertEqual(
            self.client.post(f'/api/tolls/{self.driver_toll.pk}/mark-paid/').status_code, 404
        )

    def other_driver_toll(self):
        return self.make_toll(self.other_driver, 'D9', 'DRV999')
