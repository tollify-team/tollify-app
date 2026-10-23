from .mock_toll_api import generate_mock_events
from .models import TollAgency, TollTransaction, Vehicle
from .notifications import notify_new_tolls


def sync_user_tolls(user):
    """Import new mock tolls for one user's vehicles. Return the new count."""
    new_tolls = []

    for vehicle in Vehicle.objects.filter(user=user):
        for event in generate_mock_events(vehicle.license_plate, vehicle.state):
            agency, _ = TollAgency.objects.get_or_create(
                name=event["agency_name"],
                state=event["agency_state"],
            )
            toll, created = TollTransaction.objects.get_or_create(
                external_id=event["external_id"],
                defaults={
                    "vehicle": vehicle,
                    "toll_agency": agency,
                    "location": event["location"],
                    "amount": event["amount"],
                    "timestamp": event["timestamp"],
                    "status": event["status"],
                },
            )
            if created:
                new_tolls.append(toll)

    notify_new_tolls(user, new_tolls)
    return len(new_tolls)