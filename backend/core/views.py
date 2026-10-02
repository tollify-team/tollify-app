import json

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth import get_user_model
from django.contrib.auth import login as django_login
from django.contrib.auth import logout as django_logout
from django.core import signing
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import redirect
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_POST

from rest_framework import generics, permissions, status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response

from .emails import (
    EMAIL_VERIFY_MAX_AGE,
    EMAIL_VERIFY_SALT,
    send_verification_email,
    send_welcome_email,
)
from .models import Notification, TollTransaction, Vehicle
from .serializers import (
    NotificationSerializer,
    RegisterSerializer,
    TollTransactionSerializer,
    VehicleSerializer,
)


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
            .order_by('-timestamp')
        )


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
        "role": profile.role if profile else 'individual',  # 'individual' | 'fleet_manager'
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
###### ANALYTICS PAGE ########
##############################
from django.db.models import Sum
from django.db.models.functions import TruncMonth

class SpendingAnalyticsView(generics.GenericAPIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        data = (
            TollTransaction.objects
            .filter(vehicle__user=request.user)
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