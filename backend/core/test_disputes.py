"""Tests for toll reports (disputes): core/disputes.py and its endpoints.
Run:  python manage.py test core.test_disputes"""

from datetime import timedelta
from io import StringIO

from django.contrib.auth.models import User
from django.core import mail
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from core.models import (
    FleetMembership, FleetOrganization, Notification, Profile, TollAgency, TollDispute,
    TollTransaction, Vehicle,
)


def make_user(email, first='Pat', role='individual', staff=False):
    user = User.objects.create_user(
        username=email, email=email, password='x-Strong-pass-1', first_name=first, is_staff=staff
    )
    Profile.objects.create(user=user, role=role)
    return user


class DisputeBase(TestCase):
    def setUp(self):
        self.agency = TollAgency.objects.create(name='Illinois Tollway', state='IL')
        self.today = timezone.localdate()

        self.admin = make_user('admin@example.com', 'Ada', staff=True)
        self.manager = make_user('boss@example.com', 'Boss', role='fleet_manager')
        self.driver = make_user('driver@example.com', 'Dana')
        self.solo = make_user('solo@example.com', 'Sol')

        fleet = FleetOrganization.objects.create(name='Acme', owner=self.manager)
        FleetMembership.objects.create(fleet=fleet, user=self.manager, role='manager')
        FleetMembership.objects.create(fleet=fleet, user=self.driver, role='driver')

        self.solo_toll = self.make_toll(self.solo, 'SOLO11', 'S1')
        self.driver_toll = self.make_toll(self.driver, 'DRV111', 'D1')
        self.manager_toll = self.make_toll(self.manager, 'MGR111', 'M1')
        mail.outbox.clear()
        Notification.objects.all().delete()

    def make_toll(self, user, plate, ext, status='unpaid', due_in_days=2):
        vehicle = Vehicle.objects.create(user=user, license_plate=plate, state='IL')
        return TollTransaction.objects.create(
            external_id=ext, vehicle=vehicle, toll_agency=self.agency, location='I-294',
            amount='4.50', timestamp=timezone.now(), status=status,
            due_date=self.today + timedelta(days=due_in_days),
        )

    def report(self, user, toll, reason='wrong_amount', description='', fleet=False):
        self.client.force_login(user)
        base = '/api/fleet/tolls/' if fleet else '/api/tolls/'
        return self.client.post(
            f'{base}{toll.pk}/report/', {'reason': reason, 'description': description},
            content_type='application/json',
        )


class ReportingTests(DisputeBase):
    def test_individual_can_report_their_toll(self):
        resp = self.report(self.solo, self.solo_toll, 'wrong_amount', 'Charged $4.50, sign said $2.')
        self.assertEqual(resp.status_code, 201)
        body = resp.json()
        self.assertEqual(body['status'], 'open')
        self.assertEqual(body['reason_label'], 'The amount is wrong')
        self.assertEqual(TollDispute.objects.count(), 1)
        d = TollDispute.objects.get()
        self.assertEqual((d.reporter, d.toll), (self.solo, self.solo_toll))

    def test_reporter_gets_in_app_alert_and_one_confirmation_email(self):
        self.report(self.solo, self.solo_toll)
        self.assertEqual(Notification.objects.filter(user=self.solo, type='dispute_update').count(), 1)
        to_solo = [m for m in mail.outbox if m.to == ['solo@example.com']]
        self.assertEqual(len(to_solo), 1)
        self.assertIn('received your toll report', to_solo[0].subject)

    def test_every_admin_is_alerted_about_a_new_report(self):
        self.report(self.solo, self.solo_toll, 'other', 'The gantry is on a different road entirely.')
        to_admin = [m for m in mail.outbox if m.to == ['admin@example.com']]
        self.assertEqual(len(to_admin), 1)
        self.assertIn('New toll report', to_admin[0].subject)
        self.assertIn('different road', to_admin[0].body)

    def test_other_reason_needs_a_description(self):
        self.assertEqual(self.report(self.solo, self.solo_toll, 'other', '').status_code, 400)
        self.assertEqual(self.report(self.solo, self.solo_toll, 'other', 'too short').status_code, 400)
        self.assertEqual(TollDispute.objects.count(), 0)

    def test_unknown_reason_is_rejected(self):
        self.assertEqual(self.report(self.solo, self.solo_toll, 'nope').status_code, 400)

    def test_description_is_capped(self):
        self.assertEqual(self.report(self.solo, self.solo_toll, 'other', 'x' * 1001).status_code, 400)

    def test_second_report_on_same_toll_is_refused_without_extra_emails(self):
        self.report(self.solo, self.solo_toll)
        emails_after_first = len(mail.outbox)
        resp = self.report(self.solo, self.solo_toll)
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(TollDispute.objects.count(), 1)
        self.assertEqual(len(mail.outbox), emails_after_first)

    def test_database_itself_refuses_two_open_reports_on_one_toll(self):
        TollDispute.objects.create(toll=self.solo_toll, reporter=self.solo, reason='other')
        with self.assertRaises(IntegrityError), transaction.atomic():
            TollDispute.objects.create(toll=self.solo_toll, reporter=self.solo, reason='other')

    def test_cannot_report_someone_elses_toll(self):
        self.assertEqual(self.report(self.solo, self.driver_toll).status_code, 404)
        self.assertEqual(TollDispute.objects.count(), 0)

    def test_logged_out_cannot_report(self):
        resp = self.client.post(
            f'/api/tolls/{self.solo_toll.pk}/report/', {'reason': 'wrong_amount'},
            content_type='application/json',
        )
        self.assertIn(resp.status_code, (401, 403))

    def test_a_paid_toll_can_still_be_reported(self):
        paid = self.make_toll(self.solo, 'SOLO22', 'S2', status='paid')
        self.assertEqual(self.report(self.solo, paid, 'duplicate_charge').status_code, 201)

    def test_toll_list_shows_dispute_status(self):
        self.report(self.solo, self.solo_toll)
        self.client.force_login(self.solo)
        rows = self.client.get('/api/tolls/').json()
        self.assertEqual(rows[0]['dispute_status'], 'open')

    def test_toll_without_a_report_has_no_dispute_status(self):
        self.client.force_login(self.solo)
        self.assertIsNone(self.client.get('/api/tolls/').json()[0]['dispute_status'])


class FleetReportingTests(DisputeBase):
    def test_manager_can_report_a_drivers_toll(self):
        resp = self.report(self.manager, self.driver_toll, 'not_my_vehicle', fleet=True)
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(TollDispute.objects.get().reporter, self.manager)

    def test_manager_gets_the_email_and_driver_only_an_in_app_alert(self):
        self.report(self.manager, self.driver_toll, fleet=True)
        self.assertTrue([m for m in mail.outbox if m.to == ['boss@example.com']])
        self.assertFalse([m for m in mail.outbox if m.to == ['driver@example.com']])
        note = Notification.objects.get(user=self.driver, type='dispute_update')
        self.assertIn('problem was reported', note.message)

    def test_manager_can_report_their_own_toll_with_a_single_alert(self):
        self.report(self.manager, self.manager_toll, fleet=True)
        self.assertEqual(Notification.objects.filter(user=self.manager).count(), 1)

    def test_manager_cannot_report_a_toll_outside_the_fleet(self):
        self.assertEqual(self.report(self.manager, self.solo_toll, fleet=True).status_code, 404)

    def test_non_manager_cannot_use_the_fleet_endpoint(self):
        self.assertEqual(self.report(self.driver, self.driver_toll, fleet=True).status_code, 403)

    def test_driver_can_still_report_their_own_toll(self):
        self.assertEqual(self.report(self.driver, self.driver_toll).status_code, 201)

    def test_fleet_toll_list_shows_dispute_status(self):
        self.report(self.manager, self.driver_toll, fleet=True)
        self.client.force_login(self.manager)
        rows = {r['id']: r for r in self.client.get('/api/fleet/tolls/').json()}
        self.assertEqual(rows[self.driver_toll.pk]['dispute_status'], 'open')
        self.assertIsNone(rows[self.manager_toll.pk]['dispute_status'])


class MyReportsTests(DisputeBase):
    def get(self, user):
        self.client.force_login(user)
        return self.client.get('/api/disputes/').json()

    def test_you_only_see_your_own_reports(self):
        self.report(self.solo, self.solo_toll)
        self.assertEqual(len(self.get(self.solo)), 1)
        self.assertEqual(self.get(self.driver), [])

    def test_manager_also_sees_reports_filed_in_their_fleet(self):
        self.report(self.driver, self.driver_toll)
        rows = self.get(self.manager)
        self.assertEqual([r['toll'] for r in rows], [self.driver_toll.pk])

    def test_manager_does_not_see_other_fleets_or_solo_reports(self):
        self.report(self.solo, self.solo_toll)
        self.assertEqual(self.get(self.manager), [])

    def test_logged_out_is_refused(self):
        self.client.logout()
        self.assertIn(self.client.get('/api/disputes/').status_code, (401, 403))


class AdminReviewTests(DisputeBase):
    def setUp(self):
        super().setUp()
        self.report(self.solo, self.solo_toll, 'wrong_amount', 'Sign said $2.')
        self.dispute = TollDispute.objects.get()
        mail.outbox.clear()
        Notification.objects.all().delete()

    def decide(self, user, status='resolved', response='We corrected the amount.', dispute=None):
        self.client.force_login(user)
        return self.client.patch(
            f'/api/admin/disputes/{(dispute or self.dispute).pk}/',
            {'status': status, 'admin_response': response}, content_type='application/json',
        )

    def test_admin_sees_every_report_with_reporter_details(self):
        self.client.force_login(self.admin)
        rows = self.client.get('/api/admin/disputes/').json()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['reporter_email'], 'solo@example.com')
        self.assertEqual(rows[0]['owner_email'], 'solo@example.com')
        self.assertEqual(rows[0]['status'], 'open')

    def test_non_admins_cannot_read_or_decide(self):
        for user in (self.solo, self.manager, self.driver):
            self.client.force_login(user)
            self.assertEqual(self.client.get('/api/admin/disputes/').status_code, 403)
            self.assertEqual(self.decide(user).status_code, 403)
        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, 'open')

    def test_admin_resolves_and_reporter_is_told(self):
        resp = self.decide(self.admin, 'resolved', 'We corrected the amount.')
        self.assertEqual(resp.status_code, 200)
        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, 'resolved')
        self.assertEqual(self.dispute.resolved_by, self.admin)
        self.assertIsNotNone(self.dispute.resolved_at)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ['solo@example.com'])
        self.assertIn('resolved', mail.outbox[0].subject)
        self.assertIn('We corrected the amount.', mail.outbox[0].body)
        self.assertEqual(Notification.objects.filter(user=self.solo, type='dispute_update').count(), 1)

    def test_admin_can_reject(self):
        self.decide(self.admin, 'rejected', 'The toll matches the agency record.')
        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, 'rejected')
        self.assertIn('closed without changes', mail.outbox[0].subject)

    def test_a_response_is_required(self):
        self.assertEqual(self.decide(self.admin, 'resolved', '').status_code, 400)
        self.assertEqual(self.decide(self.admin, 'resolved', '   ').status_code, 400)
        self.assertEqual(self.decide(self.admin, 'resolved', 'ok').status_code, 400)

    def test_status_must_be_resolved_or_rejected(self):
        self.assertEqual(self.decide(self.admin, 'open').status_code, 400)
        self.assertEqual(self.decide(self.admin, 'banana').status_code, 400)

    def test_deciding_twice_conflicts_and_sends_no_second_email(self):
        self.decide(self.admin, 'resolved')
        emails = len(mail.outbox)
        self.assertEqual(self.decide(self.admin, 'rejected', 'Changed my mind.').status_code, 409)
        self.assertEqual(len(mail.outbox), emails)
        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, 'resolved')

    def test_unknown_report_is_404(self):
        self.client.force_login(self.admin)
        resp = self.client.patch(
            '/api/admin/disputes/99999/', {'status': 'resolved', 'admin_response': 'whatever ok'},
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 404)

    def test_toll_can_be_reported_again_after_a_decision(self):
        self.decide(self.admin)
        self.assertEqual(self.report(self.solo, self.solo_toll).status_code, 201)
        self.assertEqual(TollDispute.objects.count(), 2)

    def test_fleet_report_decision_tells_manager_by_email_and_driver_in_app(self):
        self.report(self.manager, self.driver_toll, fleet=True)
        d = TollDispute.objects.get(toll=self.driver_toll)
        mail.outbox.clear()
        Notification.objects.all().delete()
        self.decide(self.admin, 'resolved', 'Fixed for the driver.', dispute=d)
        self.assertEqual([m.to for m in mail.outbox], [['boss@example.com']])
        self.assertTrue(Notification.objects.filter(user=self.driver, type='dispute_update').exists())
        self.assertTrue(Notification.objects.filter(user=self.manager, type='dispute_update').exists())


class ReminderInteractionTests(DisputeBase):
    def run_reminders(self):
        call_command('send_due_date_reminders', stdout=StringIO())

    def test_no_reminder_while_a_report_is_open(self):
        self.report(self.solo, self.solo_toll)
        mail.outbox.clear()
        Notification.objects.all().delete()
        self.run_reminders()
        self.assertFalse(Notification.objects.filter(
            transaction=self.solo_toll, type__in=['payment_due', 'payment_overdue']).exists())
        self.assertFalse([m for m in mail.outbox if m.to == ['solo@example.com']])

    def test_reminders_resume_once_the_report_is_decided(self):
        self.report(self.solo, self.solo_toll)
        TollDispute.objects.update(status='resolved')
        Notification.objects.all().delete()
        mail.outbox.clear()
        self.run_reminders()
        self.assertEqual(Notification.objects.filter(transaction=self.solo_toll, type='payment_due').count(), 1)

    def test_other_tolls_are_still_reminded(self):
        self.report(self.solo, self.solo_toll)
        Notification.objects.all().delete()
        self.run_reminders()
        self.assertTrue(Notification.objects.filter(transaction=self.driver_toll, type='payment_due').exists())
