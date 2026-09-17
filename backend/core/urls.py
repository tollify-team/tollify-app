from django.urls import path

from . import views
from .views import RegisterView

urlpatterns = [
    path('health/', views.health_check, name='health_check'),
    path('register/', RegisterView.as_view(), name='register'),
    path("health/", views.health_check, name="health_check"),
    path("auth/csrf/", views.csrf_token, name="csrf_token"),
    path("auth/login/", views.login_view, name="login"),
    path("auth/me/", views.me_view, name="me"),
    path("auth/logout/", views.logout_view, name="logout"),
]