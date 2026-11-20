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


# ---------------------------------------------------------------------------
# Toll alerts
# ---------------------------------------------------------------------------

def _toll_line(toll):
    due = f", due {toll.due_date:%b %d, %Y}" if toll.due_date else ""
    return (
        f"  - {toll.timestamp:%b %d}: ${toll.amount} at {toll.location} "
        f"({toll.toll_agency.name}), plate {toll.vehicle.license_plate}{due}"
    )


def send_new_toll_email(user, tolls):
    """One email for the tolls that were just detected on the user's vehicles."""
    count = len(tolls)
    plural = "toll" if count == 1 else "tolls"
    lines = "\n".join(_toll_line(t) for t in tolls)
    return send_email(
        user.email,
        f"Tollify: {count} new {plural} detected",
        f"Hi {user.first_name or 'there'},\n\n"
        f"We detected {count} new {plural} on your vehicles:\n\n{lines}\n\n"
        "Check the details and pay before the due date to avoid extra fees:\n"
        f"{settings.FRONTEND_URL}\n\n"
        "— Tollify",
    )


def send_payment_reminder_email(user, due_soon, overdue, today):
    """One digest email: tolls that are overdue and tolls due very soon."""
    parts, subject_bits = [], []

    if overdue:
        subject_bits.append(f"{len(overdue)} overdue")
        lines = "\n".join(
            f"{_toll_line(t)}  ({(today - t.due_date).days} days overdue)" for t in overdue
        )
        parts.append(
            "OVERDUE - pay these as soon as possible, agencies add fees after the due date:\n"
            f"{lines}"
        )

    if due_soon:
        subject_bits.append(f"{len(due_soon)} due soon")
        def when(t):
            days = (t.due_date - today).days
            return "due today" if days == 0 else f"{days} day{'s' if days != 1 else ''} left"
        lines = "\n".join(f"{_toll_line(t)}  ({when(t)})" for t in due_soon)
        parts.append(f"DUE SOON:\n{lines}")

    total = sum(t.amount for t in list(due_soon) + list(overdue))
    return send_email(
        user.email,
        "Tollify payment reminder: " + ", ".join(subject_bits),
        f"Hi {user.first_name or 'there'},\n\n"
        + "\n\n".join(parts)
        + f"\n\nTotal to pay: ${total:.2f}\n\n"
        f"Pay now: {settings.FRONTEND_URL}\n\n"
        "— Tollify\n",
    )

def send_payment_receipt_email(user, toll, paid_for=None):
    """Receipt for a toll the user confirmed as paid (see confirm_toll_paid in
    notifications.py, the only caller). Replaces the bare one-line email the
    generic Notification signal used to send for 'payment_confirmed'.

    Tollify doesn't process payments: the driver pays the agency on the
    agency's own site and confirms it here, so the email says that plainly
    instead of implying Tollify took the money.

    paid_for is the toll's owner when someone else (a fleet manager) confirmed
    it: the receipt then goes to that person and names the driver."""
    agency = toll.toll_agency.name
    toll_when = timezone.localtime(toll.timestamp).strftime("%b %d, %Y at %H:%M UTC")
    confirmed = timezone.now().strftime("%B %d, %Y at %H:%M UTC")
    if paid_for is not None:
        driver = paid_for.get_full_name().strip() or paid_for.email or paid_for.get_username()
        intro = f"You marked ${toll.amount:.2f} to {agency} as paid for {driver}."
        driver_line = f"  Driver:     {driver}\n"
    else:
        intro = f"Payment of ${toll.amount:.2f} to {agency} marked as paid."
        driver_line = ""
    return send_email(
        user.email,
        "Payment confirmed",
        f"Hi {user.first_name or 'there'},\n\n"
        f"{intro}\n\n"
        "RECEIPT\n"
        f"  Agency:     {agency}\n"
        + driver_line +
        f"  Location:   {toll.location}\n"
        f"  Toll date:  {toll_when}\n"
        f"  Vehicle:    {toll.vehicle.license_plate} ({toll.vehicle.state})\n"
        f"  Amount:     ${toll.amount:.2f}\n"
        f"  Reference:  Tollify toll #{toll.pk}\n"
        f"  Confirmed:  {confirmed}\n\n"
        f"Tollify doesn't process payments: you paid {agency} on its own "
        "website and confirmed it in Tollify. Keep the agency's receipt or "
        "confirmation number as your proof of payment.\n\n"
        "If you didn't confirm this payment, check your toll history at "
        f"{settings.FRONTEND_URL} and change your password if anything "
        "looks wrong.\n\n"
        "— Tollify",
    )


def send_fleet_invite_email(fleet, to):
    link = f"{settings.FRONTEND_URL}/?join_code={fleet.join_code}"
    return send_email(
        to,
        f"You're invited to join {fleet.name} on Tollify",
        f"Hi there,\n\n"
        f"You've been invited to join {fleet.name} on Tollify.\n\n"
        f"Use join code {fleet.join_code} when you sign up, or just open "
        f"this link:\n\n{link}\n\n"
        "— Tollify",
    )

def send_checkout_receipt_email(user, payment, tolls):
    """Receipt for a payment made in Tollify's own checkout (core/payments.py).
    One email per agency payment. Never raises (send_email swallows errors)."""
    if not user.email:
        return False
    agency = payment.toll_agency.name
    lines = "".join(
        f"  - {t.vehicle.license_plate} ({t.vehicle.state}), {t.location}: ${t.amount:.2f}\n"
        for t in tolls
    )
    card = f"{payment.card_brand} ending in {payment.card_last4}".strip()
    paid_on = timezone.localtime(payment.created_at).strftime("%B %d, %Y at %H:%M UTC")
    return send_email(
        user.email,
        "Payment confirmed",
        f"Hi {user.first_name or 'there'},\n\n"
        f"Your ${payment.amount:.2f} payment to {agency} went through.\n\n"
        "RECEIPT\n"
        f"  Reference:  {payment.reference}\n"
        f"  Agency:     {agency}\n"
        f"  Paid with:  {card}\n"
        f"  Paid on:    {paid_on}\n"
        f"  Total:      ${payment.amount:.2f}\n\n"
        "Tolls paid:\n"
        f"{lines}\n"
        "This is a demo payment: Tollify's checkout is a simulation, so no real "
        "money was charged.\n\n"
        "- Tollify",
    )

# ---------------------------------------------------------------------------
# Toll reports (disputes)
# ---------------------------------------------------------------------------

def _dispute_toll_block(dispute):
    toll = dispute.toll
    return (
        f"  Toll:      #{toll.pk} - {toll.location} ({toll.toll_agency.name})\n"
        f"  Vehicle:   {toll.vehicle.license_plate} ({toll.vehicle.state})\n"
        f"  Amount:    ${toll.amount:.2f}\n"
        f"  Reason:    {dispute.get_reason_display()}\n"
    )


def send_dispute_received_email(user, dispute):
    """Confirms to the reporter that Tollify has their report."""
    note = f"\nWhat you told us:\n  {dispute.description}\n" if dispute.description else ""
    return send_email(
        user.email,
        "We received your toll report",
        f"Hi {user.first_name or 'there'},\n\n"
        "Thanks for flagging a toll that looks wrong. A Tollify admin will "
        "review it and we'll email you the outcome.\n\n"
        f"{_dispute_toll_block(dispute)}{note}\n"
        "You don't need to do anything else. Reminders for this toll are "
        "paused while the report is open.\n\n"
        "- Tollify",
    )


def send_dispute_admin_alert_email(admin, dispute):
    """Tells an admin there is a new report waiting in their queue."""
    who = dispute.reporter.get_full_name().strip() or dispute.reporter.email or dispute.reporter.get_username()
    note = f"\nReporter's note:\n  {dispute.description}\n" if dispute.description else ""
    return send_email(
        admin.email,
        "New toll report to review",
        f"Hi {admin.first_name or 'there'},\n\n"
        f"{who} reported a toll:\n\n"
        f"{_dispute_toll_block(dispute)}{note}\n"
        f"Review it in the admin dashboard (Reports): {settings.FRONTEND_URL}\n\n"
        "- Tollify",
    )


def send_dispute_update_email(user, dispute):
    """Tells the reporter how an admin decided their report."""
    outcome = "resolved" if dispute.status == "resolved" else "closed without changes"
    voided_line = (
        "This toll was voided, so you do not owe it and it will not be charged.\n\n"
        if dispute.voided_toll else ""
    )
    return send_email(
        user.email,
        f"Your toll report was {outcome}",
        f"Hi {user.first_name or 'there'},\n\n"
        f"A Tollify admin reviewed your report and marked it {outcome}.\n\n"
        f"{voided_line}"
        f"{_dispute_toll_block(dispute)}\n"
        f"Admin response:\n  {dispute.admin_response}\n\n"
        f"See your tolls at {settings.FRONTEND_URL}\n\n"
        "- Tollify",
    )