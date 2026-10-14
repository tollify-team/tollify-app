"""
Signal receivers for the core app.

1. email_notification: emails the user whenever a Notification is created.
2. remember_staff_state / email_new_admin: emails a person when their account
   is given admin access (is_staff goes False -> True), however that happens:

       python manage.py createsuperuser
       user.is_staff = True; user.save()          (Django shell)
       ticking "Staff status" in the Django admin site

   Note: queryset .update(is_staff=True) skips Django's signals by design, so
   no email is sent that way. Use .save() instead.
"""

import logging

from django.conf import settings
from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from .emails import send_admin_access_email, send_email
from .models import Notification

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Existing: email a user when a new Notification is created
# ---------------------------------------------------------------------------

@receiver(post_save, sender=Notification)
def email_notification(sender, instance, created, **kwargs):
    if created and instance.user.email:
        send_email(instance.user.email, instance.get_type_display(), instance.message)


# ---------------------------------------------------------------------------
# New: email a person when they are given admin access
# ---------------------------------------------------------------------------

@receiver(pre_save, sender=settings.AUTH_USER_MODEL)
def remember_staff_state(sender, instance, **kwargs):
    # Brand-new user (or a fixture load): there is no earlier state.
    if kwargs.get('raw') or not instance.pk:
        instance._was_staff = False
        return

    # Saves that don't touch is_staff (login updating last_login, password
    # changes, email verification...) can't grant admin: skip the extra query.
    update_fields = kwargs.get('update_fields')
    if update_fields is not None and 'is_staff' not in update_fields:
        instance._was_staff = instance.is_staff
        return

    instance._was_staff = bool(
        sender.objects.filter(pk=instance.pk).values_list('is_staff', flat=True).first()
    )


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def email_new_admin(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    if not instance.is_staff or getattr(instance, '_was_staff', False):
        return

    # Make sure a later save() doesn't send it again.
    instance._was_staff = True

    if not instance.email:
        logger.warning(
            "%s was given admin access but has no email address, so no "
            "notification was sent.", instance.get_username(),
        )
        return

    # Only after the save has committed. Never raises; failures are logged.
    transaction.on_commit(lambda: send_admin_access_email(instance))