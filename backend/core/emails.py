import logging

from django.conf import settings
from django.core import signing
from django.core.mail import send_mail

logger = logging.getLogger(__name__)

EMAIL_VERIFY_SALT = "email-verify"
EMAIL_VERIFY_MAX_AGE = 60 * 60 * 24  # link is valid for 24 hours


def send_email(to, subject, body):
    try:
        send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [to], fail_silently=False)
        return True
    except Exception:
        logger.exception("Email to %s failed", to)
        return False  # an email failure should never break the request


def send_verification_email(user):
    token = signing.dumps({"uid": user.pk}, salt=EMAIL_VERIFY_SALT)
    link = f"{settings.BACKEND_URL}/api/auth/verify/?token={token}"
    return send_email(
        user.email,
        "Verify your Tollify email",
        f"Hi {user.first_name or 'there'},\n\n"
        f"Confirm your email to activate your Tollify account:\n\n{link}\n\n"
        "This link expires in 24 hours. If you didn't sign up, you can ignore this email.\n\n"
        "— Tollify",
    )


def send_welcome_email(user):
    return send_email(
        user.email,
        "Welcome to Tollify",
        f"Hi {user.first_name or 'there'},\n\n"
        "Your email is verified and your Tollify account is ready. "
        "Add your vehicles and we'll alert you about tolls.\n\n"
        "— Tollify",
    )