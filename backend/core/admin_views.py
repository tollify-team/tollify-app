"""
Admin-only API: list users, view one user, hard-delete a user.

Who is an "admin"?  Anyone with User.is_staff = True. Those accounts can only
be created from the terminal (python manage.py createsuperuser). The signup
serializer never sets is_staff / is_superuser, so nobody can promote
themselves from the frontend.

Endpoints (all need an active session of a staff user):
    GET    /api/admin/users/        every registered user
    GET    /api/admin/users/<id>/   one user's profile details
    DELETE /api/admin/users/<id>/   permanently delete that user
    GET    /api/admin/disputes/       every toll report, newest first
    PATCH  /api/admin/disputes/<id>/  decide one: {status, admin_response}
"""

import logging

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count
from rest_framework import permissions, status
from rest_framework.authentication import SessionAuthentication
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from .disputes import DisputeAlreadyDecided, TollNotVoidable, decide_dispute
from .emails import send_account_deleted_email
from .models import FleetOrganization, TollDispute, TollTransaction
from .serializers import AdminTollDisputeDecisionSerializer, AdminTollDisputeSerializer

logger = logging.getLogger(__name__)
User = get_user_model()


def _role(user):
    if user.is_staff:
        return 'admin'
    profile = getattr(user, 'profile', None)
    return profile.role if profile else 'individual'


def _summary(user):
    return {
        'id': user.pk,
        'username': user.get_username(),
        'email': user.email,
        'first_name': user.first_name,
        'last_name': user.last_name,
        'role': _role(user),
        'is_active': user.is_active,
        'is_staff': user.is_staff,
        'date_joined': user.date_joined,
        'last_login': user.last_login,
    }


class AdminBase(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [permissions.IsAdminUser]  # is_staff only


class AdminUserListView(AdminBase):
    def get(self, request):
        users = (
            User.objects
            .select_related('profile')
            .annotate(vehicle_count=Count('vehicles', distinct=True))
            .order_by('-date_joined')
        )
        return Response([
            {**_summary(u), 'vehicle_count': u.vehicle_count}
            for u in users
        ])


class AdminUserDetailView(AdminBase):
    def get(self, request, pk):
        user = get_object_or_404(User.objects.select_related('profile'), pk=pk)
        profile = getattr(user, 'profile', None)

        vehicles = list(
            user.vehicles.order_by('id').values(
                'id', 'license_plate', 'state', 'make', 'model',
                'vehicle_class', 'is_active',
            )
        )

        memberships = [
            {'fleet': m.fleet.name, 'role': m.role}
            for m in user.fleet_memberships.select_related('fleet')
        ]

        owned_fleets = [
            {'name': f.name, 'member_count': f.member_count}
            for f in FleetOrganization.objects
            .filter(owner=user)
            .annotate(member_count=Count('memberships'))
        ]

        return Response({
            **_summary(user),
            'phone': profile.phone if profile else '',
            'vehicles': vehicles,
            'toll_count': TollTransaction.objects.filter(vehicle__user=user).count(),
            'fleet_memberships': memberships,
            'owned_fleets': owned_fleets,
        })

    def delete(self, request, pk):
        user = get_object_or_404(User, pk=pk)

        # Guards against locking yourself (or every admin) out.
        if user.pk == request.user.pk:
            return Response(
                {'detail': "You can't delete your own account.", 'code': 'protected_account'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if user.is_staff or user.is_superuser:
            return Response(
                {
                    'detail': "Admin accounts can't be deleted from the app. "
                              "Remove them from the backend instead.",
                    'code': 'protected_account',
                },
                status=status.HTTP_403_FORBIDDEN,
            )

        email = user.email
        first_name = user.first_name
        # Hard delete. Existing on_delete=CASCADE rules remove the user's
        # profile, vehicles, toll transactions, notifications, payment
        # methods, fleet memberships and any fleet they own.
        with transaction.atomic():
            user.delete()

        logger.info("Admin %s deleted user %s", request.user.get_username(), email)

        # Sent only after the delete has committed. Never raises: if the email
        # fails it is logged, and the deletion still counts as successful.
        if email:
            send_account_deleted_email(email, first_name)

        return Response(status=status.HTTP_204_NO_CONTENT)


_DISPUTE_RELATED = ('toll', 'toll__vehicle', 'toll__vehicle__user', 'toll__toll_agency', 'reporter')


class AdminDisputeListView(AdminBase):
    def get(self, request):
        disputes = (
            TollDispute.objects.select_related(*_DISPUTE_RELATED)
            .order_by('-created_at', '-id')[:500]
        )
        return Response(AdminTollDisputeSerializer(disputes, many=True).data)


class AdminDisputeDetailView(AdminBase):
    def patch(self, request, pk):
        dispute = get_object_or_404(TollDispute.objects.select_related(*_DISPUTE_RELATED), pk=pk)
        serializer = AdminTollDisputeDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            dispute = decide_dispute(
                dispute, request.user,
                serializer.validated_data['status'], serializer.validated_data['admin_response'],
                void_toll=serializer.validated_data.get('void_toll', False),
            )
        except TollNotVoidable:
            return Response(
                {'detail': 'This toll is already paid or voided, so it cannot be voided. '
                           'Resolve the report without voiding it.',
                 'code': 'not_voidable'},
                status=status.HTTP_409_CONFLICT,
            )
        except DisputeAlreadyDecided:
            return Response(
                {'detail': 'This report was already decided.', 'code': 'already_decided'},
                status=status.HTTP_409_CONFLICT,
            )
        logger.info("Admin %s %s toll report #%s", request.user.get_username(), dispute.status, dispute.pk)
        return Response(AdminTollDisputeSerializer(dispute).data)