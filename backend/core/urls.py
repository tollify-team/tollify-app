from django.urls import path, include
from rest_framework.routers import SimpleRouter

from . import views
from .account_views import delete_account
from .admin_views import AdminDisputeDetailView, AdminDisputeListView, AdminUserDetailView, AdminUserListView
from .payment_views import PayTollsView, PaymentHistoryView, PaymentMethodListView, TokenizeCardView
from .views import (RegisterView, VehicleViewSet, TollTransactionViewSet, NotificationViewSet, SpendingAnalyticsView,
                    FleetMemberViewSet, FleetVehicleViewSet, FleetAnalyticsView, fleet_info, SyncTollsView,
                    FleetTollViewSet, FleetInviteView, AdminCreateTestTollView, AdminTollAgenciesView,
                    DisputeListView)

router = SimpleRouter()
router.register('vehicles', VehicleViewSet, basename='vehicle')
router.register('tolls', TollTransactionViewSet, basename='toll')
router.register('notifications', NotificationViewSet, basename='notification')
router.register('fleet/members', FleetMemberViewSet, basename='fleet-member')
router.register('fleet/vehicles', FleetVehicleViewSet, basename='fleet-vehicle')
router.register('fleet/tolls', FleetTollViewSet, basename='fleet-toll')


urlpatterns = [
    path('api/tolls/sync/', SyncTollsView.as_view()),
    path('api/', include(router.urls)),
    path("health/", views.health_check, name="health_check"),
    path("auth/register/", RegisterView.as_view(), name="auth_register"),
    path("auth/verify/", views.verify_email, name="verify_email"),
    path("auth/csrf/", views.csrf_token, name="csrf_token"),
    path("auth/login/", views.login_view, name="login"),
    path("auth/me/", views.me_view, name="me"),
    path("auth/logout/", views.logout_view, name="logout"),
    path("auth/delete-account/", delete_account, name="delete_account"),
    path("auth/password-reset/", views.password_reset_request, name="password_reset_request"),
    path("auth/password-reset/confirm/", views.password_reset_confirm, name="password_reset_confirm"),
    path("tolls/sync/", SyncTollsView.as_view(), name="sync_tolls"),
    path("", include(router.urls)),
    path("analytics/spending/", SpendingAnalyticsView.as_view(), name="analytics_spending"),
    path("admin/users/", AdminUserListView.as_view(), name="admin_user_list"),
    path("admin/users/<int:pk>/", AdminUserDetailView.as_view(), name="admin_user_detail"),
    path("fleet/analytics/", FleetAnalyticsView.as_view(), name="fleet_analytics"),
    path("auth/fleet/info/", views.fleet_info, name="fleet_info"),
    path("fleet/invites/", FleetInviteView.as_view(), name="fleet_invites"),
    path("admin/tolls/create-test/", AdminCreateTestTollView.as_view(), name="admin_create_test_toll"),
    path("admin/toll-agencies/", AdminTollAgenciesView.as_view(), name="admin_toll_agencies"),
    path("payments/methods/", PaymentMethodListView.as_view(), name="payment_methods"),
    path("payments/tokenize/", TokenizeCardView.as_view(), name="payment_tokenize"),
    path("payments/pay/", PayTollsView.as_view(), name="payment_pay"),
    path("payments/history/", PaymentHistoryView.as_view(), name="payment_history"),
    path("disputes/", DisputeListView.as_view(), name="dispute_list"),
    path("admin/disputes/", AdminDisputeListView.as_view(), name="admin_dispute_list"),
    path("admin/disputes/<int:pk>/", AdminDisputeDetailView.as_view(), name="admin_dispute_detail"),

]