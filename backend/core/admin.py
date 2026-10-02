
from django.contrib import admin
from .models import Profile, Vehicle, TollAgency, TollTransaction, Notification, PaymentMethod

admin.site.register(Profile)
admin.site.register(Vehicle)
admin.site.register(TollAgency)
admin.site.register(TollTransaction)
admin.site.register(Notification)
admin.site.register(PaymentMethod)