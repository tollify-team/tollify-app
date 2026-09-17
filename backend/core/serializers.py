from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, validators=[validate_password])

    class Meta:
        model = User
        fields = ['email', 'password']

    def validate_email(self, value):
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError("Invalid email")
        return value

    def create(self, validated_data):
        user = User.objects.create_user(
            username=validated_data['email'],  # using email as the username internally
            email=validated_data['email'],
            password=validated_data['password'],  # create_user hashes this automatically
        )
        return user