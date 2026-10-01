import re

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Notification, Profile, TollTransaction, Vehicle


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

    class Meta:
        model = User
        fields = [
            'email', 'password', 'first_name', 'last_name',
            'phone', 'license_plate', 'plate_state', 'vehicle_class',
        ]

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Invalid email")
        return value

    def create(self, validated_data):
        phone = validated_data.pop('phone', '') or ''
        license_plate = validated_data.pop('license_plate', '') or ''
        plate_state = validated_data.pop('plate_state', '') or ''
        vehicle_class = validated_data.pop('vehicle_class', None) or Vehicle.VehicleClass.PASSENGER

        # The account stays inactive until the user clicks the emailed
        # verification link (see verify_email in views.py).
        user = User.objects.create_user(
            username=validated_data['email'],
            email=validated_data['email'],
            password=validated_data['password'],
            first_name=validated_data.get('first_name', ''),
            last_name=validated_data.get('last_name', ''),
            is_active=False,
        )

        Profile.objects.create(user=user, phone=phone)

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

    class Meta:
        model = TollTransaction
        fields = [
            'id', 'vehicle', 'vehicle_plate', 'vehicle_state', 'toll_agency', 'agency_name',
            'location', 'amount', 'timestamp', 'status',
        ]
        read_only_fields = ['id', 'vehicle_plate', 'vehicle_state', 'agency_name']


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ['id', 'type', 'message', 'is_read', 'created_at']
        read_only_fields = ['id', 'created_at']