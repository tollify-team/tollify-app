"""Voided tolls: an admin resolves a report AND cancels the toll.
Run:  python manage.py test core.test_voided"""

from datetime import timedelta

from django.core import mail
from django.utils import timezone

from core.models import Notification, TollDispute, TollTransaction
from core.notifications import send_due_reminders
from core.test_disputes import DisputeBase


class VoidBase(DisputeBase):
    def decide(self, dispute, status='resolved', response='Agency confirmed the error.', **extra):
        self.client.force_login(self.admin)
        body = {'status': status, 'admin_response': response}
        body.update(extra)
        return self.client.patch(
            f'/api/admin/disputes/{dispute.pk}/', body, content_type='application/json'
        )

    def open_report(self, toll=None, user=None, fleet=False):
        toll = toll or self.solo_toll
        self.report(user or self.solo, toll, fleet=fleet)
        mail.outbox.clear()
        Notification.objects.all().delete()
        return TollDispute.objects.get(toll=toll, status='open')

    def post(self, user, url, data=None):
        self.client.force_login(user)
        return self.client.post(url, data or {}, content_type='application/json')


class VoidingTests(VoidBase):
    def test_resolve_with_void_cancels_the_toll(self):
        dispute = self.open_report()
        res = self.decide(dispute, void_toll=True)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.json()['voided_toll'])
        self.solo_toll.refresh_from_db()
        self.assertEqual(self.solo_toll.status, 'voided')
        self.assertIsNotNone(self.solo_toll.voided_at)
        dispute.refresh_from_db()
        self.assertEqual((dispute.status, dispute.voided_toll), ('resolved', True))

    def test_reporter_is_told_the_toll_was_voided(self):
        dispute = self.open_report()
        self.decide(dispute, void_toll=True)
        note = Notification.objects.get(user=self.solo, type='dispute_update')
        self.assertIn('voided', note.message)
        to_solo = [m for m in mail.outbox if m.to == ['solo@example.com']]
        self.assertEqual(len(to_solo), 1)
        self.assertIn('voided', to_solo[0].body)

    def test_fleet_owner_is_told_too_when_a_manager_reported(self):
        dispute = self.open_report(self.driver_toll, self.manager, fleet=True)
        self.decide(dispute, void_toll=True)
        owner_note = Notification.objects.get(user=self.driver, type='dispute_update')
        self.assertIn('voided', owner_note.message)

    def test_resolve_without_void_leaves_the_toll_alone(self):
        dispute = self.open_report()
        self.decide(dispute)
        self.solo_toll.refresh_from_db()
        self.assertEqual(self.solo_toll.status, 'unpaid')
        self.assertIsNone(self.solo_toll.voided_at)
        dispute.refresh_from_db()
        self.assertFalse(dispute.voided_toll)

    def test_reject_cannot_void(self):
        dispute = self.open_report()
        res = self.decide(dispute, status='rejected', void_toll=True)
        self.assertEqual(res.status_code, 400)
        dispute.refresh_from_db()
        self.assertEqual(dispute.status, 'open')

    def test_paid_toll_cannot_be_voided_and_report_stays_open(self):
        paid = self.make_toll(self.solo, 'SOLO22', 'S2', status='paid')
        dispute = self.open_report(paid)
        res = self.decide(dispute, void_toll=True)
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()['code'], 'not_voidable')
        paid.refresh_from_db()
        dispute.refresh_from_db()
        self.assertEqual(paid.status, 'paid')
        self.assertEqual(dispute.status, 'open')  # rolled back, admin can retry
        self.assertEqual(len(mail.outbox), 0)

    def test_non_admin_cannot_void(self):
        dispute = self.open_report()
        self.client.force_login(self.solo)
        res = self.client.patch(
            f'/api/admin/disputes/{dispute.pk}/',
            {'status': 'resolved', 'admin_response': 'I want it gone.', 'void_toll': True},
            content_type='application/json',
        )
        self.assertEqual(res.status_code, 403)
        self.solo_toll.refresh_from_db()
        self.assertEqual(self.solo_toll.status, 'unpaid')

    def test_cannot_decide_twice_or_void_twice(self):
        dispute = self.open_report()
        self.assertEqual(self.decide(dispute, void_toll=True).status_code, 200)
        self.assertEqual(self.decide(dispute, void_toll=True).status_code, 409)

    def test_voided_toll_cannot_be_reported_again(self):
        dispute = self.open_report()
        self.decide(dispute, void_toll=True)
        res = self.report(self.solo, self.solo_toll)
        self.assertEqual(res.status_code, 400)

    def test_admin_create_test_toll_cannot_make_a_voided_toll(self):
        self.client.force_login(self.admin)
        vehicle = self.solo_toll.vehicle
        res = self.client.post('/api/admin/tolls/create-test/', {
            'vehicle': vehicle.pk, 'agency_name': 'Illinois Tollway', 'agency_state': 'IL',
            'location': 'I-90', 'amount': '3.00', 'status': 'voided',
        }, content_type='application/json')
        self.assertEqual(res.status_code, 400)


class VoidedTollIsNeverOwedTests(VoidBase):
    def void(self, toll, user=None):
        TollTransaction.objects.filter(pk=toll.pk).update(status='voided', voided_at=timezone.now())
        toll.refresh_from_db()

    def test_mark_paid_refuses_a_voided_toll(self):
        self.void(self.solo_toll)
        res = self.post(self.solo, f'/api/tolls/{self.solo_toll.pk}/mark-paid/')
        self.assertEqual(res.status_code, 400)
        self.solo_toll.refresh_from_db()
        self.assertEqual(self.solo_toll.status, 'voided')
        self.assertIsNone(self.solo_toll.paid_at)

    def test_fleet_mark_paid_refuses_a_voided_toll(self):
        self.void(self.driver_toll)
        res = self.post(self.manager, f'/api/fleet/tolls/{self.driver_toll.pk}/mark-paid/')
        self.assertEqual(res.status_code, 400)
        self.driver_toll.refresh_from_db()
        self.assertEqual(self.driver_toll.status, 'voided')

    def test_checkout_refuses_a_voided_toll(self):
        self.void(self.solo_toll)
        self.client.force_login(self.solo)
        token = self.client.post('/api/payments/tokenize/', {
            'name': 'Sol', 'number': '4242424242424242', 'exp_month': 12,
            'exp_year': timezone.now().year + 1, 'cvc': '123', 'zip': '60601',
        }, content_type='application/json').json()['token']
        res = self.client.post('/api/payments/pay/', {
            'toll_ids': [self.solo_toll.pk], 'expected_total': '4.50',
            'idempotency_key': 'attempt-void-0001', 'card_token': token,
        }, content_type='application/json')
        self.assertEqual(res.status_code, 400)
        self.solo_toll.refresh_from_db()
        self.assertEqual(self.solo_toll.status, 'voided')

    def test_no_due_date_reminders_for_a_voided_toll(self):
        overdue = self.make_toll(self.solo, 'SOLO33', 'S3', due_in_days=-3)
        self.void(overdue)
        self.void(self.solo_toll)
        send_due_reminders()
        # Other users' owed tolls are still reminded (that is correct); the
        # voided tolls belong to self.solo, who must get nothing.
        self.assertEqual(
            Notification.objects.filter(user=self.solo, type__in=('payment_due', 'payment_overdue')).count(),
            0,
        )
        self.assertFalse(
            Notification.objects.filter(transaction__in=[overdue, self.solo_toll]).exists()
        )

    def test_spending_analytics_ignores_voided_tolls(self):
        extra = self.make_toll(self.solo, 'SOLO44', 'S4')
        TollTransaction.objects.filter(pk=extra.pk).update(amount='10.00')
        self.void(extra)
        self.client.force_login(self.solo)
        rows = self.client.get('/api/analytics/spending/').json()
        self.assertEqual(round(sum(r['total'] for r in rows), 2), 4.50)

    def test_fleet_analytics_ignores_voided_tolls(self):
        self.client.force_login(self.manager)
        before = self.client.get('/api/fleet/analytics/').json()['total_spend']
        self.void(self.driver_toll)
        after = self.client.get('/api/fleet/analytics/').json()
        self.assertEqual(round(before - after['total_spend'], 2), 4.50)
        self.assertNotIn('voided', after['by_status'])

    def test_voided_status_is_visible_to_the_driver(self):
        self.void(self.solo_toll)
        self.client.force_login(self.solo)
        rows = self.client.get('/api/tolls/').json()
        rows = rows['results'] if isinstance(rows, dict) else rows
        row = next(r for r in rows if r['id'] == self.solo_toll.pk)
        self.assertEqual(row['status'], 'voided')
        self.assertIsNotNone(row['voided_at'])