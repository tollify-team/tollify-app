"""
Tollify's checkout (MOCK processor).

No real money moves. mock_charge() stands in for a payment processor such as
Stripe: it approves every card except the decline test card (last4 0002), so
you can demo both the success and the failure screens.

Safety rules this file keeps:
  * Full card numbers and CVCs are never stored, logged or put in a token.
    The tokenize step reduces a card to brand, last4 and expiry.
  * A checkout is retry-safe: the same idempotency_key never charges twice.
  * The server recomputes the total from the database. The browser's
    expected_total is only a check that the user saw the right amount.
"""

import secrets
from decimal import Decimal

from django.core import signing
from django.db import IntegrityError, transaction
from django.utils import timezone

from .card_utils import DECLINE_TEST_LAST4
from .emails import send_checkout_receipt_email
from .models import Notification, Payment, PaymentMethod, TollTransaction

CARD_TOKEN_SALT = 'tollify-card-token'
CARD_TOKEN_MAX_AGE = 15 * 60  # a token is good for 15 minutes


class CheckoutError(Exception):
    """A problem with the whole request (bad input), reported as HTTP 400."""


def make_card_token(user, clean_card):
    """Signed, expiring token holding ONLY non-sensitive card details."""
    return signing.dumps(
        {
            'u': user.pk,
            'brand': clean_card['brand'],
            'last4': clean_card['last4'],
            'exp_month': clean_card['exp_month'],
            'exp_year': clean_card['exp_year'],
        },
        salt=CARD_TOKEN_SALT,
    )


def read_card_token(user, token):
    try:
        data = signing.loads(token, salt=CARD_TOKEN_SALT, max_age=CARD_TOKEN_MAX_AGE)
    except signing.BadSignature:  # also covers SignatureExpired
        raise CheckoutError('Your card details expired. Please enter the card again.')
    if data.get('u') != user.pk:
        raise CheckoutError('Your card details expired. Please enter the card again.')
    return data


def mock_charge(amount, last4):
    """Pretend processor. Returns (ok, error_message)."""
    if last4 == DECLINE_TEST_LAST4:
        return False, 'Your card was declined. Try a different card.'
    return True, ''


def new_reference():
    return 'TLF-' + secrets.token_hex(5).upper()


def serialize_payment(payment, toll_ids):
    return {
        'agency_id': payment.toll_agency_id,
        'agency_name': payment.toll_agency.name,
        'toll_ids': toll_ids,
        'amount': f'{payment.amount:.2f}',
        'status': payment.status,
        'reference': payment.reference,
        'paid_at': payment.created_at.isoformat() if payment.status == 'succeeded' else None,
        'error': payment.error or None,
    }


def _replay(user, idempotency_key):
    """Result of an earlier checkout with the same key, or None."""
    payments = list(
        Payment.objects.filter(user=user, idempotency_key=idempotency_key)
        .select_related('toll_agency')
        .order_by('id')
    )
    if not payments:
        return None
    out = []
    for p in payments:
        ids = list(p.tolls.values_list('id', flat=True))
        out.append(serialize_payment(p, ids))
    return out


def pay_tolls(user, toll_ids, expected_total, idempotency_key,
              payment_method_id=None, card_token=None, save_card=False):
    """Charge the tolls, one Payment per agency. Returns the list the frontend
    expects. Raises CheckoutError for a bad request."""

    # ---- 1. validate the request ------------------------------------------
    if not isinstance(idempotency_key, str) or not 8 <= len(idempotency_key) <= 64:
        raise CheckoutError('Missing payment attempt id. Please reload the page.')

    replay = _replay(user, idempotency_key)
    if replay is not None:
        return replay

    if not isinstance(toll_ids, list) or not toll_ids:
        raise CheckoutError('Choose at least one toll to pay.')
    if len(toll_ids) > 50:
        raise CheckoutError('You can pay up to 50 tolls at a time.')
    try:
        toll_ids = sorted({int(i) for i in toll_ids})
    except (TypeError, ValueError):
        raise CheckoutError('Those tolls could not be found.')

    if bool(payment_method_id) == bool(card_token):
        raise CheckoutError('Choose a payment method.')

    if card_token:
        card = read_card_token(user, card_token)
    else:
        method = PaymentMethod.objects.filter(user=user, pk=payment_method_id).first() \
            if str(payment_method_id).isdigit() else None
        if method is None:
            raise CheckoutError('That payment method was not found.')
        card = {
            'brand': method.provider or 'Card',
            'last4': method.last4,
            'exp_month': method.exp_month,
            'exp_year': method.exp_year,
        }
        save_card = False

    try:
        expected = Decimal(str(expected_total)).quantize(Decimal('0.01'))
    except Exception:
        raise CheckoutError('The total did not match. Review your tolls and try again.')

    # ---- 2. charge, all or nothing for the database writes -----------------
    try:
        with transaction.atomic():
            tolls = list(
                TollTransaction.objects
                .select_for_update()
                .filter(pk__in=toll_ids, vehicle__user=user)
                .select_related('toll_agency', 'vehicle')
            )
            if len(tolls) != len(toll_ids):
                raise CheckoutError('Those tolls could not be found.')
            if any(t.status == 'voided' for t in tolls):
                raise CheckoutError('One or more of those tolls was voided, so there is nothing to pay. Reload and try again.')
            if any(t.status == 'paid' for t in tolls):
                raise CheckoutError('One or more of those tolls is already paid. Reload and try again.')
            if any(not t.toll_agency.is_integrated for t in tolls):
                raise CheckoutError('One or more agencies cannot be paid inside Tollify yet.')

            total = sum((t.amount for t in tolls), Decimal('0.00'))
            if total != expected:
                raise CheckoutError('The total changed. Review your tolls and try again.')

            by_agency = {}
            for toll in tolls:
                by_agency.setdefault(toll.toll_agency, []).append(toll)

            now = timezone.now()
            results = []
            succeeded_payments = []
            for agency, agency_tolls in by_agency.items():
                amount = sum((t.amount for t in agency_tolls), Decimal('0.00'))
                ok, error = mock_charge(amount, card['last4'])
                payment = Payment.objects.create(
                    user=user,
                    toll_agency=agency,
                    amount=amount,
                    status='succeeded' if ok else 'failed',
                    reference=new_reference(),
                    idempotency_key=idempotency_key,
                    card_brand=card['brand'],
                    card_last4=card['last4'],
                    error=error,
                    created_at=now,
                )
                ids = sorted(t.id for t in agency_tolls)
                if ok:
                    TollTransaction.objects.filter(pk__in=ids).update(
                        status='paid', paid_at=now, payment=payment
                    )
                    # bulk_create on purpose: skips the per-notification email
                    # signal, because we send one receipt per payment below.
                    Notification.objects.bulk_create([
                        Notification(
                            user=user,
                            transaction=agency_tolls[0],
                            type='payment_confirmed',
                            message=f'Paid ${amount:.2f} to {agency.name}. Ref {payment.reference}.',
                        )
                    ])
                    succeeded_payments.append((payment, agency_tolls))
                results.append(serialize_payment(payment, ids))

            if save_card and succeeded_payments and card_token:
                _save_card(user, card)
    except IntegrityError:
        # Two identical requests raced past the replay check; the other one won.
        replay = _replay(user, idempotency_key)
        if replay is not None:
            return replay
        raise

    # ---- 3. receipts go out after the database change has committed --------
    for payment, agency_tolls in succeeded_payments:
        send_checkout_receipt_email(user, payment, agency_tolls)

    return results


def _save_card(user, card):
    existing = PaymentMethod.objects.filter(
        user=user, last4=card['last4'],
        exp_month=card['exp_month'], exp_year=card['exp_year'],
    ).exists()
    if existing:
        return
    PaymentMethod.objects.create(
        user=user,
        type='credit_card',
        provider=card['brand'],
        last4=card['last4'],
        exp_month=card['exp_month'],
        exp_year=card['exp_year'],
        is_default=not PaymentMethod.objects.filter(user=user).exists(),
    )