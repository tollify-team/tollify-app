from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Profile, Vehicle


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, validators=[validate_password])
    first_name = serializers.CharField(required=False, allow_blank=True)
    last_name = serializers.CharField(required=False, allow_blank=True)
    phone = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    license_plate = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    plate_state = serializers.CharField(required=False, allow_null=True, allow_blank=True)

    class Meta:
        model = User
        fields = [
            'email', 'password', 'first_name', 'last_name',
            'phone', 'license_plate', 'plate_state',
        ]

    def validate_email(self, value):
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError("Invalid email")
        return value

    def create(self, validated_data):
        phone = validated_data.pop('phone', '') or ''
        license_plate = validated_data.pop('license_plate', '') or ''
        plate_state = validated_data.pop('plate_state', '') or ''

        user = User.objects.create_user(
            username=validated_data['email'],
            email=validated_data['email'],
            password=validated_data['password'],
            first_name=validated_data.get('first_name', ''),
            last_name=validated_data.get('last_name', ''),
        )

        Profile.objects.create(user=user, phone=phone)

        if license_plate and plate_state:
            Vehicle.objects.create(
                user=user,
                license_plate=license_plate,
                state=plate_state,
            )

        return user