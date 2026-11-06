from django.contrib import admin
from .models import (
    Profile, Vehicle, TollAgency, TollTransaction, Notification, PaymentMethod,
    FleetOrganization, FleetMembership, Payment,
)

admin.site.register(Profile)
admin.site.register(Vehicle)
admin.site.register(TollAgency)
admin.site.register(TollTransaction)
admin.site.register(Notification)
admin.site.register(PaymentMethod)
admin.site.register(Payment)
admin.site.register(FleetOrganization)
admin.site.register(FleetMembership)