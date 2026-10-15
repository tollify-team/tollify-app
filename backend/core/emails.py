import logging

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.core.mail import send_mail
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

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


def send_password_reset_email(user):
    """Emails a one-time link that opens the React app on the 'new password'
    screen. The token comes from Django's PasswordResetTokenGenerator: it
    expires after settings.PASSWORD_RESET_TIMEOUT and stops working as soon
    as the password changes (so it can only be used once)."""
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    link = f"{settings.FRONTEND_URL}/?reset_uid={uid}&reset_token={token}"
    minutes = settings.PASSWORD_RESET_TIMEOUT // 60
    return send_email(
        user.email,
        "Reset your Tollify password",
        f"Hi {user.first_name or 'there'},\n\n"
        "We got a request to reset the password for your Tollify account. "
        f"Choose a new password here:\n\n{link}\n\n"
        f"This link expires in {minutes} minutes and can only be used once. "
        "If you didn't ask for this, you can ignore this email and your "
        "password will stay the same.\n\n"
        "— Tollify",
    )


def send_password_changed_email(user):
    """Confirmation sent after a password reset succeeds. It never contains
    the password or any link that could be used to take over the account;
    it just tells the owner what happened and what to do if it wasn't them."""
    when = timezone.now().strftime("%B %d, %Y at %H:%M UTC")
    return send_email(
        user.email,
        "Your Tollify password was changed",
        f"Hi {user.first_name or 'there'},\n\n"
        f"The password for your Tollify account was changed on {when}. "
        "You've been logged out everywhere, so use your new password the "
        "next time you log in.\n\n"
        "If this was you, there's nothing else to do.\n\n"
        "If this wasn't you, someone else may have access to your email. "
        f"Reset your password again right away from {settings.FRONTEND_URL} "
        "(choose \"Forgot password?\"), and change the password on your "
        "email account too.\n\n"
        "— Tollify",
    )

def send_account_deleted_email(to, first_name=""):
    """Tells a person their account was removed by a Tollify administrator.
    Takes the address and first name directly (not a User) because it runs
    right after the account has been deleted from the database."""
    return send_email(
        to,
        "Your Tollify account was deleted",
        f"Hi {first_name or 'there'},\n\n"
        "Your Tollify account was deleted by a Tollify administrator. "
        "Your vehicles, toll history, alerts and other account data have "
        "been permanently removed, and you can no longer log in with this "
        "account.\n\n"
        "If you think this was a mistake, please contact Tollify support. "
        "You're welcome to create a new account at any time: "
        f"{settings.FRONTEND_URL}\n\n"
        "— Tollify",
    )


def send_account_self_deleted_email(to, first_name=""):
    """Confirmation sent after a user deletes their own account. Like
    send_account_deleted_email it takes plain values, because the account is
    already gone from the database when this runs."""
    when = timezone.now().strftime("%B %d, %Y at %H:%M UTC")
    return send_email(
        to,
        "Your Tollify account was deleted",
        f"Hi {first_name or 'there'},\n\n"
        f"Your Tollify account was deleted on {when}, at your request. "
        "Your vehicles, toll history, alerts and other account data have "
        "been permanently removed, and you can no longer log in with this "
        "account.\n\n"
        "If this was you, there's nothing else to do. You're welcome to "
        f"create a new account at any time: {settings.FRONTEND_URL}\n\n"
        "If this wasn't you, someone may have had access to your account "
        "and password. Please contact Tollify support right away and change "
        "the password on your email account.\n\n"
        "— Tollify",
    )


def send_admin_access_email(user):
    """Tells someone they've just been given admin access to Tollify."""
    return send_email(
        user.email,
        "You've been given admin access to Tollify",
        f"Hi {user.first_name or user.get_username() or 'there'},\n\n"
        "You've been assigned administrator access to the Tollify app.\n\n"
        "What you can do as an admin:\n"
        "  - See every registered user and when they last signed in\n"
        "  - Open a user's profile and remove their account\n\n"
        f"To get started, log in at {settings.FRONTEND_URL} with this email "
        "address and your password. If you don't know your password yet, "
        "choose \"Forgot password?\" on the login page to set one.\n\n"
        "Please keep your login private: admin access can permanently delete "
        "other people's accounts.\n\n"
        "If you weren't expecting this, contact the Tollify team right away.\n\n"
        "— Tollify",
    )