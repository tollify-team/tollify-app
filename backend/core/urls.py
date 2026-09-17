from django.urls import path
from . import views
from .views import RegisterView

urlpatterns = [
    path('health/', views.health_check, name='health_check'),
    path('register/', RegisterView.as_view(), name='register'),
]