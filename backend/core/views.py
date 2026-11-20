import hashlib
import json

from .mock_toll_api import generate_mock_events
from .notifications import confirm_toll_paid, notify_new_tolls
from .disputes import DisputeAlreadyOpen, open_dispute
from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth import get_user_model
from django.contrib.auth import login as django_login
from django.contrib.auth import logout as django_logout
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import redirect
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_POST
from django.shortcuts import get_object_or_404

from rest_framework.decorators import action
from rest_framework import generics, permissions, status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response
from django.utils import timezone

from .emails import (
    EMAIL_VERIFY_MAX_AGE,
    EMAIL_VERIFY_SALT,
    send_password_changed_email,
    send_password_reset_email,
    send_verification_email,
    send_welcome_email,
)
from .models import Notification, TollAgency, TollTransaction, Vehicle
from .serializers import (
    TollDisputeCreateSerializer,
    TollDisputeSerializer,
    NotificationSerializer,
    RegisterSerializer,
    TollTransactionSerializer,
    VehicleSerializer,
    FleetMemberSerializer,
    FleetMemberUpdateSerializer,
    FleetVehicleSerializer
)

from django.db.models import Count, Sum
from django.db.models.functions import TruncMonth
from rest_framework import permissions
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import FleetMembership, TollTransaction, Vehicle


class VehicleViewSet(viewsets.ModelViewSet):
    # GET    /api/vehicles/       list your vehicles
    # POST   /api/vehicles/       add one
    # PUT    /api/vehicles/<id>/  edit one (all fields)
    # PATCH  /api/vehicles/<id>/  edit one (partial, e.g. just is_active)
    # DELETE /api/vehicles/<id>/  delete one

    serializer_class = VehicleSerializer
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Vehicle.objects.filter(user=self.request.user).order_by('id')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class TollTransactionViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = TollTransactionSerializer
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return (
            TollTransaction.objects
            .filter(vehicle__user=self.request.user)
            .select_related('vehicle', 'toll_agency')
            .prefetch_related('disputes')
            .order_by('-timestamp')
        )

    @action(detail=True, methods=['post'], url_path='report')
    def report(self, request, pk=None):
        # POST /api/tolls/<id>/report/  {reason, description}
        return _report_toll(request, self.get_object())

    @action(detail=True, methods=['post'], url_path='mark-paid')
    def mark_paid(self, request, pk=None):
        toll = self.get_object()  # 404s unless the toll belongs to this user
        if toll.status == 'voided':
            return Response({'error': 'This toll was voided. There is nothing to pay.'},
                            status=status.HTTP_400_BAD_REQUEST)

        # confirm_toll_paid (notifications.py) is the single place a toll
        # becomes paid. It records the in-app alert and emails the receipt
        # only if THIS call actually changed the toll, so confirming twice
        # (double-click, two tabs, a retry) never sends a second email.
        changed, receipt_sent = confirm_toll_paid(toll)

        data = dict(self.get_serializer(toll).data)
        data['receipt_emailed'] = receipt_sent
        return Response(data)


class SyncTollsView(APIView):
    """Pulls mock toll events for every vehicle the logged-in user owns,
    and writes any new ones into TollTransaction."""

    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        vehicles = Vehicle.objects.filter(user=request.user)
        created_count = 0
        new_tolls = []

        for vehicle in vehicles:
            events = generate_mock_events(vehicle.license_plate, vehicle.state)

            for event in events:
                agency, _ = TollAgency.objects.get_or_create(
                    name=event["agency_name"],
                    state=event["agency_state"],
                )

                toll, created = TollTransaction.objects.get_or_create(
                    external_id=event["external_id"],
                    defaults={
                        "vehicle": vehicle,
                        "toll_agency": agency,
                        "location": event["location"],
                        "amount": event["amount"],
                        "timestamp": event["timestamp"],
                        "status": event["status"],
                    },
                )
                if created:
                    created_count += 1
                    new_tolls.append(toll)

        # In-app alert + one email for tolls that just showed up.
        notify_new_tolls(request.user, new_tolls)

        return Response({"new_tolls": created_count})


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    # GET /api/notifications/       list your alerts
    # GET /api/notifications/<id>/  a single alert

    serializer_class = NotificationSerializer
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Notification.objects.filter(user=self.request.user).order_by('-created_at')


def health_check(request):
    return JsonResponse({'status': 'OK'})


########### REGISTRATION LOGIC ###############
# uses serializers.py

class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        if not serializer.is_valid():
            return Response({"errors": serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

        user = serializer.save()  # created with is_active=False
        send_verification_email(user)  # never raises; failures are logged

        return Response(
            {"message": "Account created. Check your email to verify it."},
            status=status.HTTP_201_CREATED,
        )


@never_cache
@require_GET
def verify_email(request):
    """Opened from the link in the verification email. Activates the account,
    then redirects back to the React app."""
    User = get_user_model()
    try:
        data = signing.loads(
            request.GET.get("token", ""),
            salt=EMAIL_VERIFY_SALT,
            max_age=EMAIL_VERIFY_MAX_AGE,
        )
        user = User.objects.get(pk=data["uid"])
    except (signing.BadSignature, User.DoesNotExist, KeyError, TypeError):
        return redirect(f"{settings.FRONTEND_URL}/?verified=0")

    if not user.is_active:
        user.is_active = True
        user.save(update_fields=["is_active"])
        send_welcome_email(user)

    return redirect(f"{settings.FRONTEND_URL}/?verified=1")


def user_data(user):
    profile = getattr(user, 'profile', None)

    fleet_name = None
    if profile and profile.role == 'fleet_manager':
        owned = user.owned_fleets.first()
        fleet_name = owned.name if owned else None

    return {
        "id": user.pk,
        "username": user.get_username(),
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        # 'individual' | 'fleet_manager' | 'admin'
        # Admins are created from the terminal (createsuperuser), never via signup.
        "role": 'admin' if user.is_staff else (profile.role if profile else 'individual'),
        "fleet_name": fleet_name,
    }


@never_cache
@require_GET
def csrf_token(request):
    return JsonResponse({"csrfToken": get_token(request)})


@never_cache
@require_POST
@csrf_protect
def login_view(request):
    if request.content_type != "application/json":
        return JsonResponse(
            {"error": "Content-Type must be application/json."},
            status=415,
        )

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({"error": "Invalid JSON."}, status=400)

    if not isinstance(data, dict):
        return JsonResponse({"error": "Expected a JSON object."}, status=400)

    username = data.get("username")
    email = data.get("email")
    password = data.get("password")

    # React sends email. Keep username support for existing API tests.
    if email is not None:
        if not isinstance(email, str) or not email.strip():
            return JsonResponse({"error": "Email is required."}, status=400)

        User = get_user_model()
        matches = list(User.objects.filter(email__iexact=email.strip())[:2])

        # Never pick an arbitrary account if emails are duplicated.
        if len(matches) != 1:
            return JsonResponse({"error": "Invalid email or password."}, status=401)

        username = matches[0].get_username()

    if (
            not isinstance(username, str)
            or not username.strip()
            or not isinstance(password, str)
            or not password
    ):
        return JsonResponse(
            {"error": "Username and password are required."},
            status=400,
        )

    user = authenticate(
        request,
        username=username.strip(),
        password=password,
    )

    if user is None:
        # authenticate() also returns None for inactive (unverified) users.
        # Only reveal "not verified" when the password was correct, so this
        # doesn't leak which emails are registered.
        pending = get_user_model().objects.filter(
            username=username.strip(), is_active=False
        ).first()
        if pending and pending.check_password(password):
            return JsonResponse(
                {"error": "Please verify your email first. Check your inbox for the link."},
                status=403,
            )
        return JsonResponse({"error": "Invalid login credentials."}, status=401)

    django_login(request, user)

    return JsonResponse({
        "user": user_data(user),
        "csrfToken": get_token(request),
    })


@never_cache
@require_GET
def me_view(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Authentication required."}, status=401)

    return JsonResponse({"user": user_data(request.user)})


@never_cache
@require_POST
@csrf_protect
def logout_view(request):
    django_logout(request)
    return JsonResponse({"message": "Logged out successfully."})


##############################
###### PASSWORD RESET ########
##############################
# Flow:
#   1. React "Forgot password?" -> POST /api/auth/password-reset/ {email}
#      Always answers with the same message so it can't be used to discover
#      which emails have accounts. If exactly one active account matches, a
#      reset link is emailed (see send_password_reset_email in emails.py).
#   2. The link opens the React app (?reset_uid=...&reset_token=...), which
#      shows a "choose a new password" form.
#   3. React -> POST /api/auth/password-reset/confirm/ {uid, token, password}
#      The token is checked, the password is run through the same validators
#      as signup, then saved. Saving a new password also logs out every
#      existing session for that account and kills the token (it can't be
#      reused).

PASSWORD_RESET_REQUEST_MESSAGE = (
    "If an account exists for that email, we've sent a password reset link. "
    "Check your inbox and spam folder."
)
INVALID_RESET_LINK_MESSAGE = (
    "This reset link is invalid or has expired. Please request a new one."
)
# At most one reset email per address every this many seconds (stops someone
# from flooding a person's inbox or burning through the email quota).
PASSWORD_RESET_COOLDOWN_SECONDS = 60


def _read_json_body(request):
    """Same checks login_view makes. Returns (data, error_response)."""
    if request.content_type != "application/json":
        return None, JsonResponse(
            {"error": "Content-Type must be application/json."},
            status=415,
        )
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None, JsonResponse({"error": "Invalid JSON."}, status=400)
    if not isinstance(data, dict):
        return None, JsonResponse({"error": "Expected a JSON object."}, status=400)
    return data, None


@never_cache
@require_POST
@csrf_protect
def password_reset_request(request):
    data, error = _read_json_body(request)
    if error:
        return error

    email = data.get("email")
    if not isinstance(email, str) or not email.strip():
        return JsonResponse({"error": "Email is required."}, status=400)

    email = email.strip().lower()

    # Only the first request per address in each cooldown window sends mail.
    # Everyone gets the identical response either way.
    if len(email) <= 254:
        cache_key = "pwreset:" + hashlib.sha256(email.encode("utf-8")).hexdigest()
        if cache.add(cache_key, True, PASSWORD_RESET_COOLDOWN_SECONDS):
            User = get_user_model()
            # Active accounts only: an unverified account has to verify its
            # email first, so a reset can't be used to skip verification.
            matches = list(User.objects.filter(email__iexact=email, is_active=True)[:2])
            # Never pick an arbitrary account if emails are duplicated.
            if len(matches) == 1 and matches[0].has_usable_password():
                send_password_reset_email(matches[0])  # never raises

    return JsonResponse({"message": PASSWORD_RESET_REQUEST_MESSAGE})


@never_cache
@require_POST
@csrf_protect
def password_reset_confirm(request):
    data, error = _read_json_body(request)
    if error:
        return error

    uid = data.get("uid")
    token = data.get("token")
    password = data.get("password")

    if (
            not isinstance(uid, str) or not uid
            or not isinstance(token, str) or not token
            or not isinstance(password, str) or not password
    ):
        return JsonResponse(
            {"error": "uid, token and password are required."},
            status=400,
        )

    User = get_user_model()
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)), is_active=True)
    except (TypeError, ValueError, OverflowError, UnicodeDecodeError, User.DoesNotExist):
        user = None

    if user is None or not default_token_generator.check_token(user, token):
        return JsonResponse(
            {"error": INVALID_RESET_LINK_MESSAGE, "code": "invalid_link"},
            status=400,
        )

    try:
        validate_password(password, user)
    except DjangoValidationError as exc:
        return JsonResponse(
            {
                "error": "Please choose a stronger password.",
                "errors": {"password": list(exc.messages)},
            },
            status=400,
        )

    user.set_password(password)
    user.save(update_fields=["password"])

    # Tell the owner it happened (never raises; a failure is only logged, so
    # the password change itself is never rolled back or reported as failed).
    send_password_changed_email(user)

    return JsonResponse({"message": "Password updated. You can now log in."})


##############################
###### ANALYTICS PAGE ########
##############################
from django.db.models import Sum
from django.db.models.functions import TruncMonth


class SpendingAnalyticsView(generics.GenericAPIView):
    queryset = TollTransaction.objects.none()
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        data = (
            TollTransaction.objects
            .filter(vehicle__user=request.user)
            .exclude(status='voided')  # a cancelled toll is not spending
            .annotate(month=TruncMonth('timestamp'))
            .values('month')
            .annotate(total=Sum('amount'))
            .order_by('month')
        )
        results = [
            {"month": entry["month"].strftime("%Y-%m"), "total": float(entry["total"])}
            for entry in data
        ]
        return Response(results)


class IsFleetManager(permissions.BasePermission):
    def has_permission(self, request, view):
        profile = getattr(request.user, 'profile', None)
        return bool(
            profile and profile.role == 'fleet_manager' and request.user.owned_fleets.exists()
        )


def _managed_fleet(request):
    return request.user.owned_fleets.first()


class FleetMemberViewSet(viewsets.ViewSet):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, IsFleetManager]

    def list(self, request):
        fleet = _managed_fleet(request)
        memberships = (
            FleetMembership.objects.filter(fleet=fleet)
            .select_related('user', 'user__profile')
            .order_by('user__first_name')
        )
        return Response(FleetMemberSerializer(memberships, many=True).data)

    def retrieve(self, request, pk=None):
        fleet = _managed_fleet(request)
        membership = get_object_or_404(
            FleetMembership.objects.select_related('user', 'user__profile'),
            fleet=fleet, user__pk=pk,
        )
        vehicles = Vehicle.objects.filter(user=membership.user).order_by('id')
        tolls = (
            TollTransaction.objects.filter(vehicle__user=membership.user)
            .select_related('vehicle', 'toll_agency')
            .order_by('-timestamp')[:100]
        )
        return Response({
            "member": FleetMemberSerializer(membership).data,
            "vehicles": VehicleSerializer(vehicles, many=True).data,
            "tolls": TollTransactionSerializer(tolls, many=True).data,
        })

    def partial_update(self, request, pk=None):
        fleet = _managed_fleet(request)
        membership = get_object_or_404(
            FleetMembership.objects.select_related('user', 'user__profile'),
            fleet=fleet, user__pk=pk,
        )
        serializer = FleetMemberUpdateSerializer(membership, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(FleetMemberSerializer(membership).data)

    def destroy(self, request, pk=None):
        fleet = _managed_fleet(request)
        membership = get_object_or_404(FleetMembership, fleet=fleet, user__pk=pk)
        if membership.user_id == request.user.id:
            return Response(
                {"error": "You can\u2019t remove yourself from the fleet."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        membership.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class FleetVehicleViewSet(viewsets.ModelViewSet):
    http_method_names = ['get', 'patch', 'head', 'options']
    serializer_class = FleetVehicleSerializer
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, IsFleetManager]

    def get_queryset(self):
        fleet = _managed_fleet(self.request)
        return (
            Vehicle.objects.filter(user__fleet_memberships__fleet=fleet)
            .select_related('user')
            .order_by('id')
        )


class FleetAnalyticsView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, IsFleetManager]

    def get(self, request):
        fleet = _managed_fleet(request)
        base = (
            TollTransaction.objects.filter(vehicle__user__fleet_memberships__fleet=fleet)
            .exclude(status='voided')  # a cancelled toll is not spending
        )

        monthly = [
            {"month": e["month"].strftime("%Y-%m"), "total": float(e["total"])}
            for e in (
                base.annotate(month=TruncMonth('timestamp'))
                .values('month')
                .annotate(total=Sum('amount'))
                .order_by('month')
            )
        ]

        by_member = [
            {
                "user_id": e["vehicle__user__id"],
                "name": f"{e['vehicle__user__first_name']} {e['vehicle__user__last_name']}".strip(),
                "total": float(e["total"]),
                "count": e["count"],
            }
            for e in (
                base.values('vehicle__user__id', 'vehicle__user__first_name', 'vehicle__user__last_name')
                .annotate(total=Sum('amount'), count=Count('id'))
                .order_by('-total')
            )
        ]

        by_status = {
            e['status']: {"total": float(e['total']), "count": e['count']}
            for e in base.values('status').annotate(total=Sum('amount'), count=Count('id'))
        }

        return Response({
            "total_spend": float(base.aggregate(total=Sum('amount'))['total'] or 0),
            "vehicle_count": Vehicle.objects.filter(user__fleet_memberships__fleet=fleet).count(),
            "member_count": FleetMembership.objects.filter(fleet=fleet).count(),
            "monthly": monthly,
            "by_member": by_member,
            "by_status": by_status,
        })


from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET

from .models import FleetMembership, Vehicle


@never_cache
@require_GET
def fleet_info(request):
    """GET /api/auth/fleet/info/ - the manager's join code + headline counts."""
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Authentication required."}, status=401)

    fleet = request.user.owned_fleets.first()
    if not fleet:
        return JsonResponse({"error": "Not a fleet manager."}, status=403)

    return JsonResponse({
        "name": fleet.name,
        "join_code": fleet.join_code,
        "member_count": FleetMembership.objects.filter(fleet=fleet).count(),
        "vehicle_count": Vehicle.objects.filter(user__fleet_memberships__fleet=fleet).count(),
    })


import uuid

from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import TollAgency
from .notifications import notify_new_tolls
from .serializers import AdminCreateTollSerializer, TollAgencySerializer


class AdminTollAgenciesView(generics.ListAPIView):
    serializer_class = TollAgencySerializer
    queryset = TollAgency.objects.all().order_by('name')
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAdminUser]


class AdminCreateTestTollView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAdminUser]

    def post(self, request):
        serializer = AdminCreateTollSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        vehicle = data['vehicle']
        agency, _ = TollAgency.objects.get_or_create(
            name=data['agency_name'], state=data['agency_state'],
        )

        toll = TollTransaction.objects.create(
            vehicle=vehicle,
            toll_agency=agency,
            location=data['location'],
            amount=data['amount'],
            status=data['status'],
            timestamp=data.get('timestamp') or timezone.now(),
            due_date=data.get('due_date'),
            external_id=f"admin-test-{uuid.uuid4().hex}",
        )

        notify_new_tolls(vehicle.user, [toll])  # same alert/email pipeline as a real sync

        return Response(TollTransactionSerializer(toll).data, status=status.HTTP_201_CREATED)


from django.contrib.auth import get_user_model
from rest_framework import permissions, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response
from rest_framework.views import APIView

from .emails import send_fleet_invite_email
from .models import FleetMembership
from .serializers import FleetInviteCreateSerializer


class FleetInviteView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, IsFleetManager]

    def post(self, request):
        fleet = _managed_fleet(request)
        serializer = FleetInviteCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        emails = serializer.validated_data['emails']

        User = get_user_model()
        results = []

        for email in emails:
            if FleetMembership.objects.filter(fleet=fleet, user__email__iexact=email).exists():
                results.append({"email": email, "status": "error", "message": "Already in your fleet."})
                continue

            existing_user = User.objects.filter(email__iexact=email).first()
            if existing_user and (
                    FleetMembership.objects.filter(user=existing_user).exists()
                    or existing_user.owned_fleets.exists()
            ):
                results.append({
                    "email": email,
                    "status": "error",
                    "message": "This email is already associated with a fleet.",
                })
                continue

            send_fleet_invite_email(fleet, email)  # never raises; failures are logged
            results.append({"email": email, "status": "sent", "message": "Invite sent."})

        return Response(results, status=status.HTTP_200_OK)


class FleetTollViewSet(viewsets.ReadOnlyModelViewSet):
    # GET  /api/fleet/tolls/                list every toll on the fleet's vehicles
    # POST /api/fleet/tolls/<id>/mark-paid/ confirm payment of one of them

    serializer_class = TollTransactionSerializer
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated, IsFleetManager]

    def get_queryset(self):
        fleet = _managed_fleet(self.request)
        return (
            TollTransaction.objects.filter(vehicle__user__fleet_memberships__fleet=fleet)
            .select_related('vehicle', 'toll_agency')
            .prefetch_related('disputes')
            .order_by('-timestamp')
        )

    @action(detail=True, methods=['post'], url_path='report')
    def report(self, request, pk=None):
        # POST /api/fleet/tolls/<id>/report/  - a manager flags any toll in the fleet.
        # get_object() 404s for tolls outside this manager's fleet.
        return _report_toll(request, self.get_object())

    @action(detail=True, methods=['post'], url_path='mark-paid')
    def mark_paid(self, request, pk=None):
        # get_object() only finds tolls on vehicles of members of THIS manager's
        # fleet (see get_queryset), so any other toll is a 404, and anyone who
        # is not a fleet manager is stopped by IsFleetManager above.
        toll = self.get_object()
        if toll.status == 'voided':
            return Response({'error': 'This toll was voided. There is nothing to pay.'},
                            status=status.HTTP_400_BAD_REQUEST)

        # Same single place a toll becomes paid as for individual users, so a
        # toll is confirmed once: one alert and one receipt email, however many
        # times this is called (double-click, two tabs, a retry).
        changed, receipt_sent = confirm_toll_paid(toll, confirmed_by=request.user)

        data = dict(self.get_serializer(toll).data)
        data['receipt_emailed'] = receipt_sent
        return Response(data)


##############################
######## TOLL REPORTS ########
##############################

def _report_toll(request, toll):
    """Shared by the driver and fleet-manager report endpoints. The caller has
    already proven (via get_object) that this person may see this toll."""
    if toll.status == 'voided':
        return Response({"error": "This toll was already voided."}, status=status.HTTP_400_BAD_REQUEST)
    serializer = TollDisputeCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        dispute = open_dispute(
            toll, request.user,
            serializer.validated_data['reason'], serializer.validated_data['description'],
        )
    except DisputeAlreadyOpen:
        return Response(
            {"error": "This toll already has an open report. We'll email you when an admin decides it."},
            status=status.HTTP_409_CONFLICT,
        )
    return Response(TollDisputeSerializer(dispute).data, status=status.HTTP_201_CREATED)


class DisputeListView(generics.ListAPIView):
    """GET /api/disputes/ - reports you filed. A fleet manager also sees the
    reports filed on any toll in their fleet."""
    serializer_class = TollDisputeSerializer
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        from django.db.models import Q
        from .models import TollDispute
        user = self.request.user
        q = Q(reporter=user)
        if IsFleetManager().has_permission(self.request, self):
            q |= Q(toll__vehicle__user__fleet_memberships__fleet=_managed_fleet(self.request))
        return (
            TollDispute.objects.filter(q).distinct()
            .select_related('toll', 'toll__vehicle', 'toll__toll_agency')
            .order_by('-created_at', '-id')
        )