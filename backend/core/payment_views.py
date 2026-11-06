"""
Endpoints behind the Pay Tolls page (frontend: usePayments.js).

  GET  /api/payments/methods/    saved cards (brand, last4, expiry only)
  POST /api/payments/tokenize/   MOCK: check a card, return a short-lived token
  POST /api/payments/pay/        charge the chosen tolls, one result per agency
  GET  /api/payments/history/    past payments (receipts)

See core/payments.py for the rules the charge follows.
"""

from django.utils.decorators import method_decorator
from django.views.decorators.debug import sensitive_post_parameters
from rest_framework import permissions, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response
from rest_framework.views import APIView

from .card_utils import validate_card
from .models import Payment, PaymentMethod
from .payments import CheckoutError, make_card_token, pay_tolls, serialize_payment


class _PaymentsAPIView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]


class PaymentMethodListView(_PaymentsAPIView):
    def get(self, request):
        methods = PaymentMethod.objects.filter(user=request.user).order_by('-is_default', '-id')
        return Response([
            {
                'id': m.id,
                'type': m.type,
                'provider': m.provider,
                'last4': m.last4,
                'is_default': m.is_default,
                'exp_month': m.exp_month,
                'exp_year': m.exp_year,
            }
            for m in methods
        ])


# Keeps the card number and CVC out of Django's error pages and error emails.
@method_decorator(sensitive_post_parameters('number', 'cvc'), name='dispatch')
class TokenizeCardView(_PaymentsAPIView):
    """MOCK / DEV ONLY. With a real processor (Stripe) the browser talks to the
    processor directly and this endpoint goes away. Here we check the card,
    keep nothing, and hand back a signed token with brand, last4 and expiry."""

    def post(self, request):
        clean, errors = validate_card(request.data)
        if errors:
            first = next(iter(errors.values()))
            return Response({'error': first, **errors}, status=status.HTTP_400_BAD_REQUEST)
        return Response({
            'token': make_card_token(request.user, clean),
            'brand': clean['brand'],
            'last4': clean['last4'],
        })


class PayTollsView(_PaymentsAPIView):
    def post(self, request):
        data = request.data
        try:
            payments = pay_tolls(
                request.user,
                toll_ids=data.get('toll_ids'),
                expected_total=data.get('expected_total'),
                idempotency_key=data.get('idempotency_key'),
                payment_method_id=data.get('payment_method_id'),
                card_token=data.get('card_token'),
                save_card=bool(data.get('save_card')),
            )
        except CheckoutError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'payments': payments})


class PaymentHistoryView(_PaymentsAPIView):
    def get(self, request):
        payments = (
            Payment.objects.filter(user=request.user, status='succeeded')
            .select_related('toll_agency')
            .prefetch_related('tolls')
        )
        return Response([
            serialize_payment(p, [t.id for t in p.tolls.all()]) | {
                'card': f'{p.card_brand} ending in {p.card_last4}'.strip(),
            }
            for p in payments
        ])