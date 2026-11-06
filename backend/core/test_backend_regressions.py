"""Regression coverage for sync, payment links, analytics and fleet access.

Run: python manage.py test core.test_backend_regressions
No external API requests or real email deliveries are used.
"""
from datetime import datetime, timezone as dt_timezone
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db.models import Sum
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from core.models import (
    FleetMembership, FleetOrganization, Profile, TollAgency, TollTransaction, Vehicle,
)
from core.payment_links import payment_url_for


class PaymentLinkTests(SimpleTestCase):
    def test_supported_agencies_map_to_expected_urls(self):
        expected = {
            'Illinois Tollway': 'https://agency.illinoistollway.com/paybyplate',
            'Indiana Toll Road': 'https://indianatollroad.org/pay-unpaid-toll',
            'Chicago Skyway': 'https://www.chicagoskyway.org/',
            'SunPass': 'https://www.sunpass.com/',
            'E-ZPass': 'https://www.ezpassnj.com/',
            'TxTag': 'https://www.txtag.org/',
            'FasTrak': 'https://www.bayareafastrak.org/',
            'Ohio Turnpike': 'https://www.ohioturnpike.org/',
        }
        for name, url in expected.items():
            with self.subTest(agency=name):
                self.assertEqual(payment_url_for(name), url)

    def test_case_and_operator_suffix_are_supported(self):
        self.assertEqual(
            payment_url_for('  INDIANA TOLL ROAD (ITRCC)  '),
            'https://indianatollroad.org/pay-unpaid-toll',
        )

    def test_unknown_or_missing_agency_has_no_link(self):
        for name in ('Unlisted Test Agency', '', None):
            with self.subTest(agency=name):
                self.assertIsNone(payment_url_for(name))


@override_settings(
    EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
    TIME_ZONE='UTC',
)
class RegressionBase(TestCase):
    def setUp(self):
        self.user = self.make_user('owner')
        self.other = self.make_user('outsider')
        self.vehicle = self.make_vehicle(self.user)
        self.other_vehicle = self.make_vehicle(self.other)
        self.agency = TollAgency.objects.create(name='Illinois Tollway', state='IL')

    def make_user(self, name, role='individual'):
        user = get_user_model().objects.create_user(username=name, password=None)
        Profile.objects.create(user=user, role=role)
        return user

    def make_vehicle(self, user):
        return Vehicle.objects.create(user=user, license_plate=f'TEST{user.pk}', state='IL')

    def make_toll(self, ext, amount='4.50', vehicle=None, timestamp=None, status='unpaid'):
        return TollTransaction.objects.create(
            external_id=ext, vehicle=vehicle or self.vehicle, toll_agency=self.agency,
            location='Regression Plaza', amount=Decimal(amount),
            timestamp=timestamp or timezone.now(), status=status,
        )

    def get_json(self, url):
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def rows(self, url):
        data = self.get_json(url)
        return data['results'] if isinstance(data, dict) else data


class SyncRegressionTests(RegressionBase):
    URL = '/api/tolls/sync/'

    def event(self, ext):
        return {
            'external_id': ext, 'license_plate': self.vehicle.license_plate,
            'agency_name': self.agency.name, 'agency_state': self.agency.state,
            'location': 'Regression Plaza', 'amount': '4.50',
            'timestamp': timezone.now(), 'status': 'pending',
        }

    def sync(self, events):
        with patch('core.views.generate_mock_events', return_value=events):
            response = self.client.post(self.URL)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_repeated_sync_preserves_row_ids_amounts_and_count(self):
        self.client.force_login(self.user)
        events = [self.event('SYNC-1'), self.event('SYNC-2')]
        self.assertEqual(self.sync(events)['new_tolls'], 2)
        before = list(TollTransaction.objects.order_by('pk').values_list('pk', 'external_id', 'amount'))
        self.assertEqual(self.sync(events)['new_tolls'], 0)
        self.assertEqual(
            list(TollTransaction.objects.order_by('pk').values_list('pk', 'external_id', 'amount')),
            before,
        )
        self.assertEqual(TollTransaction.objects.aggregate(total=Sum('amount'))['total'], Decimal('9.00'))

    def test_duplicate_events_in_one_response_create_one_transaction(self):
        self.client.force_login(self.user)
        event = self.event('SYNC-DUP')
        self.assertEqual(self.sync([event, event])['new_tolls'], 1)
        self.assertEqual(TollTransaction.objects.count(), 1)

    def test_sync_does_not_overwrite_locally_confirmed_payment(self):
        self.client.force_login(self.user)
        event = self.event('SYNC-PAID')
        self.sync([event])
        toll = TollTransaction.objects.get(external_id='SYNC-PAID')
        response = self.client.post(f'/api/tolls/{toll.pk}/mark-paid/')
        self.assertEqual(response.status_code, 200, response.content)
        toll.refresh_from_db()
        paid_at = toll.paid_at
        self.assertIsNotNone(paid_at)
        self.assertEqual(self.sync([event])['new_tolls'], 0)
        toll.refresh_from_db()
        self.assertEqual(toll.status, 'paid')
        self.assertEqual(toll.paid_at, paid_at)

    def test_sync_fetches_only_logged_in_users_vehicles(self):
        self.client.force_login(self.user)
        with patch('core.views.generate_mock_events', return_value=[]) as generate:
            response = self.client.post(self.URL)
        self.assertEqual(response.status_code, 200)
        generate.assert_called_once_with(self.vehicle.license_plate, self.vehicle.state)
        self.assertEqual(TollTransaction.objects.count(), 0)

    def test_logged_out_sync_cannot_fetch_or_create_transactions(self):
        with patch('core.views.generate_mock_events') as generate:
            response = self.client.post(self.URL)
        self.assertIn(response.status_code, (401, 403))
        generate.assert_not_called()
        self.assertEqual(TollTransaction.objects.count(), 0)


class PaymentLinkAPIRegressionTests(RegressionBase):
    def test_non_integrated_agency_exposes_external_link(self):
        self.agency.is_integrated = False
        self.agency.save(update_fields=['is_integrated'])
        toll = self.make_toll('LINK-1')
        self.client.force_login(self.user)
        data = self.get_json(f'/api/tolls/{toll.pk}/')
        self.assertIs(data['agency_integrated'], False)
        self.assertEqual(data['agency_payment_url'], 'https://agency.illinoistollway.com/paybyplate')

    def test_unknown_agency_serializes_link_as_null(self):
        self.agency.name = 'Unlisted Test Agency'
        self.agency.save(update_fields=['name'])
        toll = self.make_toll('LINK-UNKNOWN')
        self.client.force_login(self.user)
        self.assertIsNone(self.get_json(f'/api/tolls/{toll.pk}/')['agency_payment_url'])


class SpendingAnalyticsRegressionTests(RegressionBase):
    URL = '/api/analytics/spending/'

    def test_monthly_totals_are_sorted_and_exclude_other_users(self):
        january = datetime(2026, 1, 15, 12, tzinfo=dt_timezone.utc)
        february = datetime(2026, 2, 15, 12, tzinfo=dt_timezone.utc)
        self.make_toll('FEB', amount='8.25', timestamp=february, status='paid')
        self.make_toll('JAN1', amount='0.10', timestamp=january)
        self.make_toll('JAN2', amount='0.20', timestamp=january, status='pending')
        self.make_toll('OTHER', amount='999.00', vehicle=self.other_vehicle, timestamp=january)
        self.client.force_login(self.user)
        self.assertEqual(self.get_json(self.URL), [
            {'month': '2026-01', 'total': 0.30},
            {'month': '2026-02', 'total': 8.25},
        ])

    def test_month_boundary_and_year_transition(self):
        self.make_toll('DEC', amount='2.00', timestamp=datetime(2025, 12, 31, 23, 59, 59, tzinfo=dt_timezone.utc))
        self.make_toll('JAN', amount='3.00', timestamp=datetime(2026, 1, 1, 0, 0, tzinfo=dt_timezone.utc))
        self.client.force_login(self.user)
        self.assertEqual(self.get_json(self.URL), [
            {'month': '2025-12', 'total': 2.0}, {'month': '2026-01', 'total': 3.0},
        ])

    def test_user_without_tolls_gets_empty_result(self):
        self.make_toll('OTHER', vehicle=self.other_vehicle)
        self.client.force_login(self.user)
        self.assertEqual(self.get_json(self.URL), [])

    def test_logged_out_request_is_rejected(self):
        self.assertIn(self.client.get(self.URL).status_code, (401, 403))


class FleetAccessRegressionTests(RegressionBase):
    URL = '/api/fleet/analytics/'

    def setUp(self):
        super().setUp()
        self.manager = self.make_user('manager', role='fleet_manager')
        self.fleet = FleetOrganization.objects.create(name='Test Fleet', owner=self.manager)
        FleetMembership.objects.create(fleet=self.fleet, user=self.manager, role='manager')
        FleetMembership.objects.create(fleet=self.fleet, user=self.user, role='driver')
        self.manager_vehicle = self.make_vehicle(self.manager)
        self.rival = self.make_user('rival', role='fleet_manager')
        self.rival_fleet = FleetOrganization.objects.create(name='Other Fleet', owner=self.rival)
        FleetMembership.objects.create(fleet=self.rival_fleet, user=self.rival, role='manager')
        FleetMembership.objects.create(fleet=self.rival_fleet, user=self.other, role='driver')

    def test_fleet_analytics_totals_and_breakdowns_exclude_other_fleet(self):
        stamp = datetime(2026, 2, 15, 12, tzinfo=dt_timezone.utc)
        self.make_toll('DRIVER', amount='4.50', timestamp=stamp)
        self.make_toll('MANAGER', amount='2.00', vehicle=self.manager_vehicle, timestamp=stamp, status='paid')
        self.make_toll('RIVAL', amount='999.00', vehicle=self.other_vehicle, timestamp=stamp)
        self.client.force_login(self.manager)
        data = self.get_json(self.URL)
        self.assertEqual(data['total_spend'], 6.5)
        self.assertEqual(data['member_count'], 2)
        self.assertEqual(data['vehicle_count'], 2)
        self.assertEqual(data['monthly'], [{'month': '2026-02', 'total': 6.5}])
        self.assertEqual(data['by_status'], {
            'unpaid': {'count': 1, 'total': 4.5}, 'paid': {'count': 1, 'total': 2.0},
        })
        self.assertEqual(
            [(r['user_id'], r['count'], r['total']) for r in data['by_member']],
            [(self.user.pk, 1, 4.5), (self.manager.pk, 1, 2.0)],
        )

    def test_empty_fleet_analytics_returns_zero_and_empty_breakdowns(self):
        self.client.force_login(self.manager)
        self.assertEqual(self.get_json(self.URL), {
            'total_spend': 0.0, 'member_count': 2, 'vehicle_count': 2,
            'monthly': [], 'by_member': [], 'by_status': {},
        })

    def test_driver_cannot_access_fleet_management_lists_or_analytics(self):
        self.client.force_login(self.user)
        for url in (self.URL, '/api/fleet/members/', '/api/fleet/vehicles/'):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 403)

    def test_manager_profile_without_owned_fleet_is_denied(self):
        orphan = self.make_user('orphan', role='fleet_manager')
        self.client.force_login(orphan)
        self.assertEqual(self.client.get(self.URL).status_code, 403)

    def test_manager_vehicle_list_excludes_other_fleet(self):
        self.client.force_login(self.manager)
        self.assertEqual(
            {r['id'] for r in self.rows('/api/fleet/vehicles/')},
            {self.vehicle.pk, self.manager_vehicle.pk},
        )

    def test_manager_cannot_read_other_fleet_member_or_vehicle(self):
        self.client.force_login(self.manager)
        for url in (
            f'/api/fleet/members/{self.other.pk}/',
            f'/api/fleet/vehicles/{self.other_vehicle.pk}/',
        ):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 404)

    def test_manager_cannot_modify_another_fleets_vehicle(self):
        self.client.force_login(self.manager)
        response = self.client.patch(
            f'/api/fleet/vehicles/{self.other_vehicle.pk}/',
            {'nickname': 'Unauthorized change'}, content_type='application/json',
        )
        self.assertEqual(response.status_code, 404)
        self.other_vehicle.refresh_from_db()
        self.assertEqual(self.other_vehicle.nickname, '')

    def test_logged_out_fleet_analytics_is_rejected(self):
        self.assertIn(self.client.get(self.URL).status_code, (401, 403))
