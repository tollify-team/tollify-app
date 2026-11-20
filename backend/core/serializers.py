import re

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import (
    FleetMembership, FleetOrganization, Notification, Profile, TollDispute, TollTransaction, Vehicle,
)
from django.db.models import Sum
from .payment_links import payment_url_for


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, validators=[validate_password])
    first_name = serializers.CharField(required=False, allow_blank=True)
    last_name = serializers.CharField(required=False, allow_blank=True)
    phone = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    license_plate = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    plate_state = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    vehicle_class = serializers.ChoiceField(
        choices=Vehicle.VehicleClass.choices, required=False, allow_null=True
    )

    account_type = serializers.ChoiceField(
        choices=['individual', 'create_fleet', 'join_fleet'],
        write_only=True,
        default='individual',
    )
    fleet_name = serializers.CharField(write_only=True, required=False, allow_null=True, allow_blank=True)
    join_code = serializers.CharField(write_only=True, required=False, allow_null=True, allow_blank=True)

    class Meta:
        model = User
        fields = [
            'email', 'password', 'first_name', 'last_name',
            'phone', 'license_plate', 'plate_state', 'vehicle_class',
            'account_type', 'fleet_name', 'join_code',
        ]

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Invalid email")
        return value

    def validate(self, attrs):
        account_type = attrs.get('account_type', 'individual')

        if account_type == 'create_fleet' and not (attrs.get('fleet_name') or '').strip():
            raise serializers.ValidationError({'fleet_name': 'Enter a name for your fleet.'})

        if account_type == 'join_fleet':
            code = (attrs.get('join_code') or '').strip().upper()
            if not code:
                raise serializers.ValidationError({'join_code': 'Enter the fleet join code.'})
            if not FleetOrganization.objects.filter(join_code=code).exists():
                raise serializers.ValidationError({'join_code': 'That join code wasn\u2019t found.'})
            attrs['join_code'] = code

        return attrs

    def create(self, validated_data):
        phone = validated_data.pop('phone', '') or ''
        license_plate = validated_data.pop('license_plate', '') or ''
        plate_state = validated_data.pop('plate_state', '') or ''
        vehicle_class = validated_data.pop('vehicle_class', None) or Vehicle.VehicleClass.PASSENGER

        account_type = validated_data.pop('account_type', 'individual')
        fleet_name = validated_data.pop('fleet_name', '') or ''
        join_code = validated_data.pop('join_code', '') or ''

        user = User.objects.create_user(
            username=validated_data['email'],
            email=validated_data['email'],
            password=validated_data['password'],
            first_name=validated_data.get('first_name', ''),
            last_name=validated_data.get('last_name', ''),
            is_active=False,
        )

        if account_type == 'create_fleet':
            fleet = FleetOrganization.objects.create(name=fleet_name.strip(), owner=user)
            FleetMembership.objects.create(fleet=fleet, user=user, role='manager')
            profile_role = 'fleet_manager'
        elif account_type == 'join_fleet':
            # Already confirmed to exist in validate(), so .get() is safe here.
            fleet = FleetOrganization.objects.get(join_code=join_code)
            FleetMembership.objects.create(fleet=fleet, user=user, role='driver')
            profile_role = 'individual'
        else:
            profile_role = 'individual'

        Profile.objects.create(user=user, phone=phone, role=profile_role)

        if license_plate and plate_state:
            Vehicle.objects.create(
                user=user,
                license_plate=license_plate,
                state=plate_state,
                vehicle_class=vehicle_class,
            )

        return user


PLATE_STATES = [
    'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID',
    'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO',
    'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
    'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
]


class VehicleSerializer(serializers.ModelSerializer):
    license_plate = serializers.CharField(max_length=10)
    state = serializers.ChoiceField(choices=PLATE_STATES)
    make = serializers.CharField(max_length=50, required=False, allow_blank=True)
    model = serializers.CharField(max_length=50, required=False, allow_blank=True)
    vehicle_class = serializers.ChoiceField(choices=Vehicle.VehicleClass.choices)
    is_rental = serializers.BooleanField(required=False)
    is_active = serializers.BooleanField(required=False)

    class Meta:
        model = Vehicle
        fields = [
            'id', 'license_plate', 'state',
            'make', 'model', 'vehicle_class', 'is_rental', 'is_active', 'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def validate_license_plate(self, value):
        value = value.strip().upper()
        if not re.fullmatch(r'[A-Z0-9][A-Z0-9 -]*', value):
            raise serializers.ValidationError(
                'Use letters, numbers, spaces, or hyphens only.'
            )
        return value

    def validate(self, attrs):
        plate = attrs.get('license_plate', getattr(self.instance, 'license_plate', None))
        state = attrs.get('state', getattr(self.instance, 'state', None))
        user = self.context['request'].user

        duplicates = Vehicle.objects.filter(
            user=user, license_plate=plate, state=state
        )
        if self.instance:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if duplicates.exists():
            raise serializers.ValidationError(
                {'license_plate': 'You already added this plate.'}
            )
        return attrs


class TollTransactionSerializer(serializers.ModelSerializer):
    vehicle_plate = serializers.CharField(source='vehicle.license_plate', read_only=True)
    vehicle_state = serializers.CharField(source='vehicle.state', read_only=True)
    agency_name = serializers.CharField(source='toll_agency.name', read_only=True)
    agency_payment_url = serializers.SerializerMethodField()
    agency_integrated = serializers.BooleanField(source='toll_agency.is_integrated', read_only=True)
    dispute_status = serializers.SerializerMethodField()

    class Meta:
        model = TollTransaction
        fields = [
            'id', 'vehicle', 'vehicle_plate', 'vehicle_state', 'toll_agency', 'agency_name',
            'agency_payment_url', 'agency_integrated', 'location', 'amount', 'timestamp', 'due_date', 'status',
            'paid_at', 'voided_at', 'dispute_status',
        ]
        read_only_fields = ['id', 'vehicle_plate', 'vehicle_state', 'agency_name', 'paid_at']

    def get_agency_payment_url(self, obj):
        return payment_url_for(obj.toll_agency.name)

    def get_dispute_status(self, obj):
        """Status of the newest report on this toll ('open', 'resolved',
        'rejected') or None. Querysets prefetch 'disputes' so this is free."""
        disputes = list(obj.disputes.all())
        return disputes[0].status if disputes else None


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ['id', 'type', 'message', 'is_read', 'created_at']
        read_only_fields = ['id', 'created_at']


class FleetVehicleSerializer(VehicleSerializer):  # VehicleSerializer: your existing one
    owner_name = serializers.SerializerMethodField()
    owner_email = serializers.SerializerMethodField()

    class Meta(VehicleSerializer.Meta):
        fields = VehicleSerializer.Meta.fields + ['owner_name', 'owner_email']

    def get_owner_name(self, obj):
        full = f'{obj.user.first_name} {obj.user.last_name}'.strip()
        return full or obj.user.get_username()

    def get_owner_email(self, obj):
        return obj.user.email


class FleetMemberUpdateSerializer(serializers.Serializer):
    first_name = serializers.CharField(required=False, allow_blank=True)
    last_name = serializers.CharField(required=False, allow_blank=True)
    phone = serializers.CharField(required=False, allow_blank=True)

    def update(self, instance, validated_data):
        user = instance.user
        if 'first_name' in validated_data:
            user.first_name = validated_data['first_name']
        if 'last_name' in validated_data:
            user.last_name = validated_data['last_name']
        user.save()

        if 'phone' in validated_data:
            profile, _ = Profile.objects.get_or_create(user=user)
            profile.phone = validated_data['phone']
            profile.save()

        return instance


class FleetMemberSerializer(serializers.Serializer):
    id = serializers.IntegerField(source='user.id')
    first_name = serializers.CharField(source='user.first_name')
    last_name = serializers.CharField(source='user.last_name')
    email = serializers.EmailField(source='user.email')
    phone = serializers.SerializerMethodField()
    role = serializers.CharField()
    vehicle_count = serializers.SerializerMethodField()
    toll_total = serializers.SerializerMethodField()

    def get_phone(self, obj):
        profile = getattr(obj.user, 'profile', None)
        return profile.phone if profile else ''

    def get_vehicle_count(self, obj):
        return obj.user.vehicles.count()

    def get_toll_total(self, obj):
        total = TollTransaction.objects.filter(
            vehicle__user=obj.user
        ).exclude(status='voided').aggregate(
            total=Sum('amount')
        )['total']
        return float(total or 0)


class FleetInviteCreateSerializer(serializers.Serializer):
    emails = serializers.ListField(
        child=serializers.EmailField(), allow_empty=False, max_length=25
    )

    def validate_emails(self, value):
        seen = set()
        cleaned = []
        for email in value:
            email = email.strip().lower()
            if email and email not in seen:
                seen.add(email)
                cleaned.append(email)
        if not cleaned:
            raise serializers.ValidationError('Enter at least one email.')
        return cleaned


from decimal import Decimal

from rest_framework import serializers

from .models import TollAgency, TollTransaction, Vehicle


class TollAgencySerializer(serializers.ModelSerializer):
    class Meta:
        model = TollAgency
        fields = ['id', 'name', 'state']


class AdminCreateTollSerializer(serializers.Serializer):
    vehicle = serializers.PrimaryKeyRelatedField(queryset=Vehicle.objects.all())
    agency_name = serializers.CharField(max_length=150)
    agency_state = serializers.CharField(max_length=2)
    location = serializers.CharField(max_length=150)
    amount = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal('0.01'))
    # A toll can only become 'voided' through an admin resolving a report.
    status = serializers.ChoiceField(
        choices=[c for c in TollTransaction.STATUS_CHOICES if c[0] != 'voided'], default='unpaid'
    )
    timestamp = serializers.DateTimeField(required=False)
    due_date = serializers.DateField(required=False, allow_null=True)

# ----------------------------- toll reports (disputes) -----------------------------

class TollDisputeCreateSerializer(serializers.Serializer):
    reason = serializers.ChoiceField(choices=TollDispute.REASON_CHOICES)
    description = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')

    def validate(self, attrs):
        attrs['description'] = (attrs.get('description') or '').strip()
        if attrs['reason'] == 'other' and len(attrs['description']) < 10:
            raise serializers.ValidationError(
                {'description': 'Please describe the problem (at least 10 characters).'}
            )
        return attrs


class TollDisputeSerializer(serializers.ModelSerializer):
    """What a reporter sees about their own report."""
    reason_label = serializers.CharField(source='get_reason_display', read_only=True)
    location = serializers.CharField(source='toll.location', read_only=True)
    amount = serializers.DecimalField(source='toll.amount', max_digits=8, decimal_places=2, read_only=True)
    agency_name = serializers.CharField(source='toll.toll_agency.name', read_only=True)
    vehicle_plate = serializers.CharField(source='toll.vehicle.license_plate', read_only=True)
    toll_timestamp = serializers.DateTimeField(source='toll.timestamp', read_only=True)

    class Meta:
        model = TollDispute
        fields = [
            'id', 'toll', 'reason', 'reason_label', 'description', 'status', 'admin_response',
            'created_at', 'resolved_at', 'voided_toll', 'location', 'amount', 'agency_name',
            'vehicle_plate', 'toll_timestamp',
        ]
        read_only_fields = fields


class AdminTollDisputeSerializer(TollDisputeSerializer):
    """Same, plus who reported it and whose toll it is, for the admin queue."""
    reporter_name = serializers.SerializerMethodField()
    reporter_email = serializers.EmailField(source='reporter.email', read_only=True)
    owner_email = serializers.EmailField(source='toll.vehicle.user.email', read_only=True)
    toll_status = serializers.CharField(source='toll.status', read_only=True)

    class Meta(TollDisputeSerializer.Meta):
        fields = TollDisputeSerializer.Meta.fields + [
            'reporter_name', 'reporter_email', 'owner_email', 'toll_status',
        ]
        read_only_fields = fields

    def get_reporter_name(self, obj):
        full = f'{obj.reporter.first_name} {obj.reporter.last_name}'.strip()
        return full or obj.reporter.get_username()


class AdminTollDisputeDecisionSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['resolved', 'rejected'])
    admin_response = serializers.CharField(max_length=1000)
    # Resolve AND cancel the toll so the driver does not have to pay it.
    void_toll = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if attrs.get('void_toll') and attrs['status'] != 'resolved':
            raise serializers.ValidationError(
                {'void_toll': 'Only a resolved report can void the toll.'}
            )
        return attrs

    def validate_admin_response(self, value):
        value = value.strip()
        if len(value) < 5:
            raise serializers.ValidationError('Write a short explanation for the reporter.')
        return value