"""
Tollify checkout (mock processor): /api/payments/...

Run:  python manage.py test core.test_payments

Test cards: any valid number works, EXCEPT ones ending in 0002, which the mock
processor always declines.
  4242 4242 4242 4242  -> approved
  4000 0000 0000 0002  -> declined
"""

from datetime import date, timedelta

from django.contrib.auth.models import User
from django.core import mail
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from core.card_utils import card_brand, luhn_ok, validate_card
from core.models import (
    Notification, Payment, PaymentMethod, Profile, TollAgency, TollTransaction, Vehicle,
)

GOOD = '4242424242424242'
DECLINED = '4000000000000002'
NEXT_YEAR = date.today().year + 1


def card(number=GOOD, **over):
    data = {
        'name': 'Pat Driver', 'number': number,
        'exp_month': 12, 'exp_year': NEXT_YEAR, 'cvc': '123', 'zip': '60601',
    }
    data.update(over)
    return data


class CardUtilsTests(SimpleTestCase):
    def test_luhn(self):
        self.assertTrue(luhn_ok(GOOD))
        self.assertFalse(luhn_ok('4242424242424241'))
        self.assertFalse(luhn_ok('4242 4242'))

    def test_brand(self):
        self.assertEqual(card_brand(GOOD), 'Visa')
        self.assertEqual(card_brand('5555555555554444'), 'Mastercard')
        self.assertEqual(card_brand('378282246310005'), 'Amex')

    def test_validate_ok_keeps_only_safe_fields(self):
        clean, errors = validate_card(card())
        self.assertEqual(errors, {})
        self.assertEqual(set(clean), {'brand', 'last4', 'exp_month', 'exp_year'})
        self.assertEqual(clean['last4'], '4242')

    def test_validate_errors(self):
        _, errors = validate_card(card(number='1234', exp_year=2001, cvc='1', zip='', name=''))
        self.assertEqual(set(errors), {'name', 'number', 'expiry', 'cvc', 'zip'})

    def test_amex_needs_four_digit_cvc(self):
        _, errors = validate_card(card(number='378282246310005', cvc='123'))
        self.assertIn('cvc', errors)


class CheckoutBase(TestCase):
    def setUp(self):
        self.user = self.make_user('pat@example.com')
        self.other = self.make_user('other@example.com')
        self.agency = TollAgency.objects.create(name='Illinois Tollway', state='IL')
        self.agency2 = TollAgency.objects.create(name='Indiana Toll Road', state='IN')
        self.t1 = self.make_toll(self.user, self.agency, 'A1', '4.50')
        self.t2 = self.make_toll(self.user, self.agency, 'A2', '3.00')
        self.t3 = self.make_toll(self.user, self.agency2, 'A3', '6.25')
        self.theirs = self.make_toll(self.other, self.agency, 'B1', '2.00')
        self.client.force_login(self.user)
        self.key = 'attempt-0001-abcdef'

    def make_user(self, email):
        user = User.objects.create_user(username=email, email=email, password='x-Strong-pass-1')
        Profile.objects.create(user=user)
        return user

    def make_toll(self, user, agency, ext, amount, status='unpaid'):
        vehicle, _ = Vehicle.objects.get_or_create(
            user=user, license_plate=f'P{user.pk}', state='IL')
        return TollTransaction.objects.create(
            external_id=ext, vehicle=vehicle, toll_agency=agency, location='I-294',
            amount=amount, timestamp=timezone.now() - timedelta(days=2), status=status)

    def post(self, url, data):
        return self.client.post(url, data, content_type='application/json')

    def token(self, number=GOOD):
        res = self.post('/api/payments/tokenize/', card(number))
        self.assertEqual(res.status_code, 200, res.content)
        return res.json()['token']

    def pay(self, tolls, total, key=None, **extra):
        body = {
            'toll_ids': [t.id for t in tolls],
            'expected_total': total,
            'idempotency_key': key or self.key,
        }
        body.update(extra)
        return self.post('/api/payments/pay/', body)


class TokenizeTests(CheckoutBase):
    def test_returns_token_without_card_number(self):
        res = self.post('/api/payments/tokenize/', card())
        self.assertEqual(res.status_code, 200)
        body = res.content.decode()
        self.assertNotIn(GOOD, body)
        self.assertEqual(res.json()['last4'], '4242')

    def test_bad_card_is_400_with_message(self):
        res = self.post('/api/payments/tokenize/', card(number='4242424242424241'))
        self.assertEqual(res.status_code, 400)
        self.assertIn('error', res.json())

    def test_requires_login(self):
        self.client.logout()
        res = self.post('/api/payments/tokenize/', card())
        self.assertIn(res.status_code, (401, 403))


class PayTests(CheckoutBase):
    def test_pay_two_agencies_with_new_card(self):
        res = self.pay([self.t1, self.t2, self.t3], '13.75', card_token=self.token(), save_card=True)
        self.assertEqual(res.status_code, 200, res.content)
        payments = res.json()['payments']
        self.assertEqual(len(payments), 2)
        self.assertTrue(all(p['status'] == 'succeeded' for p in payments))
        self.assertEqual(sum(float(p['amount']) for p in payments), 13.75)
        for toll in (self.t1, self.t2, self.t3):
            toll.refresh_from_db()
            self.assertEqual(toll.status, 'paid')
            self.assertIsNotNone(toll.payment_id)
        self.assertTrue(TollTransaction.objects.get(pk=self.t1.pk).paid_at > self.t1.timestamp)
        self.assertEqual(Payment.objects.filter(user=self.user, status='succeeded').count(), 2)
        self.assertEqual(Notification.objects.filter(user=self.user, type='payment_confirmed').count(), 2)
        self.assertEqual(len(mail.outbox), 2)  # one receipt per agency, not per toll

    def test_declined_card_leaves_tolls_unpaid(self):
        res = self.pay([self.t1], '4.50', card_token=self.token(DECLINED))
        self.assertEqual(res.status_code, 200)
        payment = res.json()['payments'][0]
        self.assertEqual(payment['status'], 'failed')
        self.assertTrue(payment['error'])
        self.t1.refresh_from_db()
        self.assertEqual(self.t1.status, 'unpaid')
        self.assertEqual(len(mail.outbox), 0)

    def test_retry_with_same_key_does_not_charge_twice(self):
        token = self.token()
        first = self.pay([self.t1], '4.50', card_token=token).json()['payments']
        second = self.pay([self.t1], '4.50', card_token=token).json()['payments']
        self.assertEqual(first[0]['reference'], second[0]['reference'])
        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_wrong_total_is_rejected(self):
        res = self.pay([self.t1, self.t2], '1.00', card_token=self.token())
        self.assertEqual(res.status_code, 400)
        self.t1.refresh_from_db()
        self.assertEqual(self.t1.status, 'unpaid')
        self.assertEqual(Payment.objects.count(), 0)

    def test_cannot_pay_someone_elses_toll(self):
        res = self.pay([self.theirs], '2.00', card_token=self.token())
        self.assertEqual(res.status_code, 400)
        self.theirs.refresh_from_db()
        self.assertEqual(self.theirs.status, 'unpaid')

    def test_cannot_pay_a_paid_toll(self):
        paid = self.make_toll(self.user, self.agency, 'P1', '1.00', status='paid')
        res = self.pay([paid], '1.00', card_token=self.token())
        self.assertEqual(res.status_code, 400)

    def test_agency_not_integrated_is_rejected(self):
        self.agency2.is_integrated = False
        self.agency2.save()
        res = self.pay([self.t3], '6.25', card_token=self.token())
        self.assertEqual(res.status_code, 400)

    def test_must_choose_exactly_one_method(self):
        res = self.pay([self.t1], '4.50')
        self.assertEqual(res.status_code, 400)

    def test_token_from_another_user_is_rejected(self):
        token = self.token()
        self.client.force_login(self.other)
        res = self.pay([self.theirs], '2.00', card_token=token)
        self.assertEqual(res.status_code, 400)

    def test_requires_login(self):
        self.client.logout()
        res = self.pay([self.t1], '4.50', card_token='x')
        self.assertIn(res.status_code, (401, 403))


class SavedCardTests(CheckoutBase):
    def test_saved_card_listed_and_reusable(self):
        self.pay([self.t1], '4.50', card_token=self.token(), save_card=True)
        methods = self.client.get('/api/payments/methods/').json()
        self.assertEqual(len(methods), 1)
        self.assertEqual(methods[0]['last4'], '4242')
        self.assertTrue(methods[0]['is_default'])
        self.assertNotIn(GOOD, str(methods))

        res = self.pay([self.t2], '3.00', key='attempt-0002-abcdef', payment_method_id=methods[0]['id'])
        self.assertEqual(res.json()['payments'][0]['status'], 'succeeded')

    def test_not_saved_when_save_card_false(self):
        self.pay([self.t1], '4.50', card_token=self.token(), save_card=False)
        self.assertEqual(PaymentMethod.objects.count(), 0)

    def test_cannot_use_another_users_saved_card(self):
        theirs = PaymentMethod.objects.create(user=self.other, type='credit_card', last4='1111')
        res = self.pay([self.t1], '4.50', payment_method_id=theirs.id)
        self.assertEqual(res.status_code, 400)


class MarkPaidRegressionTests(CheckoutBase):
    def test_mark_paid_saves_paid_at(self):
        res = self.post(f'/api/tolls/{self.t1.pk}/mark-paid/', {})
        self.assertEqual(res.status_code, 200, res.content)
        self.t1.refresh_from_db()
        self.assertEqual(self.t1.status, 'paid')
        self.assertIsNotNone(self.t1.paid_at)
        self.assertGreater(self.t1.paid_at, self.t1.timestamp)


class TollListShowsIntegrationTests(CheckoutBase):
    def test_toll_list_has_agency_integrated(self):
        self.agency.is_integrated = False
        self.agency.save()
        rows = self.client.get('/api/tolls/').json()
        rows = rows['results'] if isinstance(rows, dict) else rows
        by_id = {r['id']: r for r in rows}
        self.assertIs(by_id[self.t1.id]['agency_integrated'], False)
        self.assertIs(by_id[self.t3.id]['agency_integrated'], True)