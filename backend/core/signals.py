from django.db.models.signals import post_save
from django.dispatch import receiver
from .emails import send_email
from .models import Notification


@receiver(post_save, sender=Notification)
def email_notification(sender, instance, created, **kwargs):
    if created and instance.user.email:
        send_email(instance.user.email, instance.get_type_display(), instance.message)