from django.conf import settings
from django.db import models
from django.db.models import Q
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
    # True = drivers can pay this agency inside Tollify (the Pay Tolls page).
    # False = the page hands them off to the agency's own website instead.
    is_integrated = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class Payment(models.Model):
    """One charge to ONE agency. Paying tolls for two agencies in a single
    checkout creates two Payment rows, so one can succeed while the other fails.

    Only safe details live here (brand, last4). Full card numbers and CVCs are
    never stored anywhere in Tollify."""
    STATUS_CHOICES = [
        ('succeeded', 'Succeeded'),
        ('failed', 'Failed'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payments')
    toll_agency = models.ForeignKey(TollAgency, on_delete=models.PROTECT, related_name='payments')
    amount = models.DecimalField(max_digits=9, decimal_places=2)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES)
    reference = models.CharField(max_length=30, unique=True)
    # Sent by the browser once per checkout attempt. A retry with the same key
    # returns the original result instead of charging twice.
    idempotency_key = models.CharField(max_length=64)
    card_brand = models.CharField(max_length=20, blank=True)
    card_last4 = models.CharField(max_length=4, blank=True)
    error = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        unique_together = ('user', 'idempotency_key', 'toll_agency')
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.reference} {self.amount} ({self.status})'


class TollTransaction(models.Model):
    STATUS_CHOICES = [
        ('paid', 'Paid'),
        ('unpaid', 'Unpaid'),
        ('pending', 'Pending'),
        # An admin decided the toll was wrong and cancelled it (see
        # disputes.decide_dispute). It is never owed, paid, reminded about or
        # counted in spending totals.
        ('voided', 'Voided'),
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
    voided_at = models.DateTimeField(null=True, blank=True)
    # Set when the toll was paid through Tollify's own checkout.
    payment = models.ForeignKey(
        Payment, on_delete=models.SET_NULL, null=True, blank=True, related_name='tolls'
    )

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


class TollDispute(models.Model):
    """A driver or fleet manager telling Tollify that a toll looks wrong.
    Admins review it, answer it, and the reporter is told the outcome. While
    one is open the toll is not sent due-date reminders."""
    REASON_CHOICES = [
        ('wrong_amount', 'The amount is wrong'),
        ('not_my_vehicle', 'This was not my vehicle'),
        ('duplicate_charge', 'I was charged twice'),
        ('wrong_location', 'Wrong location or time'),
        ('already_paid', 'I already paid this'),
        ('other', 'Something else'),
    ]
    STATUS_CHOICES = [
        ('open', 'Open'),
        ('resolved', 'Resolved'),
        ('rejected', 'Rejected'),
    ]

    toll = models.ForeignKey(TollTransaction, on_delete=models.CASCADE, related_name='disputes')
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='toll_disputes')
    reason = models.CharField(max_length=30, choices=REASON_CHOICES)
    description = models.TextField(max_length=1000, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='open')
    admin_response = models.TextField(max_length=1000, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='resolved_toll_disputes',
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    # True when the admin resolved this report by voiding the toll.
    voided_toll = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [
            # Two people (or two clicks) cannot open the same toll twice.
            models.UniqueConstraint(
                fields=['toll'], condition=Q(status='open'), name='one_open_dispute_per_toll'
            ),
        ]

    def __str__(self):
        return f'toll #{self.toll_id}: {self.reason} ({self.status})'


class Notification(models.Model):
    TYPE_CHOICES = [
        ('new_toll', 'New toll detected'),
        ('payment_due', 'Payment due'),
        ('payment_overdue', 'Payment overdue'),
        ('payment_confirmed', 'Payment confirmed'),
        ('dispute_update', 'Toll report update'),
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
    exp_month = models.PositiveSmallIntegerField(null=True, blank=True)
    exp_year = models.PositiveSmallIntegerField(null=True, blank=True)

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