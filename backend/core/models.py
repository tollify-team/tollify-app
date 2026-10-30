from django.conf import settings
from django.db import models
from django.utils import timezone

from .payment_rules import payment_window_days
import secrets
from datetime import timedelta



class Profile(models.Model):
    ROLE_CHOICES = [
        ('individual', 'Individual'),
        ('fleet_manager', 'Fleet manager'),
    ]

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='profile')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='individual')
    phone = models.CharField(max_length=20, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.user.get_username()


class Vehicle(models.Model):
    class VehicleClass(models.TextChoices):
        PASSENGER = 'passenger', 'Passenger car or SUV'
        PICKUP = 'pickup', 'Pickup truck'
        VAN = 'van', 'Van'
        MOTORCYCLE = 'motorcycle', 'Motorcycle'
        RV = 'rv', 'RV or motorhome'
        TRUCK = 'truck', 'Commercial truck'
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='vehicles')
    license_plate = models.CharField(max_length=15)
    state = models.CharField(max_length=2)
    make = models.CharField(max_length=50, blank=True)
    model = models.CharField(max_length=50, blank=True)
    nickname = models.CharField(max_length=50, blank=True)
    created_at = models.DateTimeField(default=timezone.now, editable=False)
    vehicle_class = models.CharField(
        max_length=20,
        choices=VehicleClass.choices,
        default=VehicleClass.PASSENGER,
    )
    is_rental = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f'{self.license_plate} ({self.state})'


class TollAgency(models.Model):
    name = models.CharField(max_length=150)
    state = models.CharField(max_length=2)
    contact_info = models.CharField(max_length=255, blank=True)

    def __str__(self):
        return self.name


class TollTransaction(models.Model):
    STATUS_CHOICES = [
        ('paid', 'Paid'),
        ('unpaid', 'Unpaid'),
        ('pending', 'Pending'),
    ]

    external_id = models.CharField(max_length=100, unique=True, null=True, blank=True)
    vehicle = models.ForeignKey(Vehicle, on_delete=models.CASCADE, related_name='transactions')
    toll_agency = models.ForeignKey(TollAgency, on_delete=models.CASCADE, related_name='transactions')
    location = models.CharField(max_length=150)
    amount = models.DecimalField(max_digits=8, decimal_places=2)
    timestamp = models.DateTimeField()
    due_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='pending')
    paid_at = models.DateTimeField(null=True, blank=True)

    def save(self, *args, **kwargs):
        if self.due_date is None and self.timestamp:
            agency_name = self.toll_agency.name if self.toll_agency_id else None
            self.due_date = self.timestamp.date() + timedelta(days=payment_window_days(agency_name))
        # A toll that arrives already paid (transponder, auto-pay) counts as
        # paid when it happened. Tolls paid through the app set paid_at themselves.
        if self.status == 'paid' and self.paid_at is None:
            self.paid_at = self.timestamp
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.vehicle} - {self.amount} ({self.status})'


class Notification(models.Model):
    TYPE_CHOICES = [
        ('new_toll', 'New toll detected'),
        ('payment_due', 'Payment due'),
        ('payment_overdue', 'Payment overdue'),
        ('payment_confirmed', 'Payment confirmed'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='notifications')
    transaction = models.ForeignKey(
        TollTransaction, on_delete=models.CASCADE, related_name='notifications',
        null=True, blank=True
    )
    type = models.CharField(max_length=30, choices=TYPE_CHOICES)
    message = models.CharField(max_length=255)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'{self.type} -> {self.user}'


class PaymentMethod(models.Model):
    TYPE_CHOICES = [
        ('credit_card', 'Credit card'),
        ('debit_card', 'Debit card'),
        ('bank_account', 'Bank account'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payment_methods')
    type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    provider = models.CharField(max_length=50, blank=True)
    last4 = models.CharField(max_length=4)
    is_default = models.BooleanField(default=False)

    def __str__(self):
        return f'{self.type} ending in {self.last4}'


class FleetOrganization(models.Model):
    name = models.CharField(max_length=150)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='owned_fleets')
    join_code = models.CharField(max_length=8, unique=True, editable=False, blank=True)
 
    def save(self, *args, **kwargs):
        if not self.join_code:
            for _ in range(5):
                code = secrets.token_hex(4).upper()
                if not FleetOrganization.objects.filter(join_code=code).exists():
                    self.join_code = code
                    break
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class FleetMembership(models.Model):
    ROLE_CHOICES = [
        ('manager', 'Manager'),
        ('driver', 'Driver'),
    ]

    fleet = models.ForeignKey(FleetOrganization, on_delete=models.CASCADE, related_name='memberships')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='fleet_memberships')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='driver')

    class Meta:
        unique_together = ('fleet', 'user')

    def __str__(self):
        return f'{self.user} in {self.fleet} as {self.role}'