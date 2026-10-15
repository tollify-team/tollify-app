"""
Self-service account deletion for regular users.

    POST /api/auth/delete-account/   {"password": "..."}

The user must be logged in AND re-enter their password, so a stolen or
left-open session can't wipe the account on its own. It's a hard delete: the
existing on_delete=CASCADE rules remove the user's profile, vehicles, tolls,
notifications, payment methods and fleet memberships.
"""

import logging

from django.contrib.auth import get_user_model
from django.contrib.auth import logout as django_logout
from django.core.cache import cache
from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST

from .emails import send_account_self_deleted_email
from .views import _read_json_body

logger = logging.getLogger(__name__)

# Wrong-password guesses allowed per user in each window.
MAX_FAILED_ATTEMPTS = 5
FAILED_WINDOW_SECONDS = 15 * 60


@never_cache
@require_POST
@csrf_protect
def delete_account(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Authentication required."}, status=401)

    data, error = _read_json_body(request)
    if error:
        return error

    password = data.get("password")
    if not isinstance(password, str) or not password:
        return JsonResponse({"error": "Enter your password to confirm."}, status=400)

    User = get_user_model()
    user = User.objects.get(pk=request.user.pk)

    # Admins are removed from the backend, never from the app.
    if user.is_staff or user.is_superuser:
        return JsonResponse(
            {"error": "Admin accounts can't be deleted from the app.", "code": "protected_account"},
            status=403,
        )

    # Deleting a fleet owner would also delete the whole fleet.
    profile = getattr(user, "profile", None)
    if (profile and profile.role == "fleet_manager") or user.owned_fleets.exists():
        return JsonResponse(
            {
                "error": "Fleet manager accounts can't be deleted here. Please contact Tollify support.",
                "code": "protected_account",
            },
            status=403,
        )

    key = f"acctdel:{user.pk}"
    if cache.get(key, 0) >= MAX_FAILED_ATTEMPTS:
        return JsonResponse(
            {"error": "Too many incorrect attempts. Please try again in a few minutes."},
            status=429,
        )

    if not user.check_password(password):
        cache.add(key, 0, FAILED_WINDOW_SECONDS)
        try:
            cache.incr(key)
        except ValueError:
            cache.set(key, 1, FAILED_WINDOW_SECONDS)
        return JsonResponse({"error": "That password isn't correct."}, status=400)

    cache.delete(key)

    email = user.email
    first_name = user.first_name

    with transaction.atomic():
        user.delete()

    django_logout(request)  # clears the session cookie
    logger.info("User %s deleted their own account", email)

    # After the delete has committed. Never raises; a failure is only logged.
    if email:
        send_account_self_deleted_email(email, first_name)

    return JsonResponse({"message": "Your account has been deleted."})