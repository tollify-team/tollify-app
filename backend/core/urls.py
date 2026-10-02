from django.urls import path, include
from rest_framework.routers import SimpleRouter

from . import views
from .views import RegisterView, VehicleViewSet, TollTransactionViewSet, NotificationViewSet, SpendingAnalyticsView


router = SimpleRouter()
router.register('vehicles', VehicleViewSet, basename='vehicle')
router.register('tolls', TollTransactionViewSet, basename='toll')
router.register('notifications', NotificationViewSet, basename='notification')


urlpatterns = [
    path("health/", views.health_check, name="health_check"),
    path("auth/register/", RegisterView.as_view(), name="auth_register"),
    path("auth/verify/", views.verify_email, name="verify_email"),
    path("auth/csrf/", views.csrf_token, name="csrf_token"),
    path("auth/login/", views.login_view, name="login"),
    path("auth/me/", views.me_view, name="me"),
    path("auth/logout/", views.logout_view, name="logout"),
    path("", include(router.urls)),
    path("analytics/spending/", SpendingAnalyticsView.as_view(), name="analytics_spending"),
]