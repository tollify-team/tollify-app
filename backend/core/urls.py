from django.urls import path, include

from . import views
from rest_framework.routers import SimpleRouter
from .views import RegisterView
from .views import VehicleViewSet, TollTransactionViewSet

router = SimpleRouter()
router.register('vehicles', VehicleViewSet, basename='vehicle')
router.register('tolls', TollTransactionViewSet, basename='toll')

urlpatterns = [
    path("health/", views.health_check, name="health_check"),
    path("auth/register/", RegisterView.as_view(), name="register"),
    path("auth/csrf/", views.csrf_token, name="csrf_token"),
    path("auth/login/", views.login_view, name="login"),
    path("auth/me/", views.me_view, name="me"),
    path("auth/logout/", views.logout_view, name="logout"),
    path("", include(router.urls)),
]