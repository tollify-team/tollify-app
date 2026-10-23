import hashlib
import random
from datetime import timedelta

from django.utils import timezone

MOCK_AGENCIES = [
    ("Illinois Tollway", "IL"),
    ("Indiana Toll Road", "IN"),
    ("Chicago Skyway", "IL"),
]

MOCK_LOCATIONS = [
    "I-294 / Touhy Ave",
    "I-90 / Jane Addams",
    "Indiana Toll Road MP 15",
    "Chicago Skyway",
]


def generate_mock_events(license_plate, state):
    seed = int(hashlib.sha1(f"{license_plate}{state}".encode()).hexdigest(), 16) % (10**8)
    rng = random.Random(seed)

    events = []
    now = timezone.now()

    for i in range(rng.randint(2, 4)):
        agency_name, agency_state = rng.choice(MOCK_AGENCIES)
        days_ago = rng.randint(1, 60)
        events.append({
            "external_id": f"MOCK-{seed}-{i}",
            "license_plate": license_plate,
            "agency_name": agency_name,
            "agency_state": agency_state,
            "location": rng.choice(MOCK_LOCATIONS),
            "amount": round(rng.uniform(2.5, 8.5), 2),
            "timestamp": now - timedelta(days=days_ago, hours=rng.randint(0, 23)),
            "status": rng.choice(["paid", "unpaid", "pending"]),
        })

    fresh_day = timezone.localdate().isoformat()
    fresh_rng = random.Random(f"{seed}:{fresh_day}")
    agency_name, agency_state = fresh_rng.choice(MOCK_AGENCIES)
    events.append({
        "external_id": f"MOCK-{seed}-fresh-{fresh_day}",
        "license_plate": license_plate,
        "agency_name": agency_name,
        "agency_state": agency_state,
        "location": fresh_rng.choice(MOCK_LOCATIONS),
        "amount": round(fresh_rng.uniform(2.5, 8.5), 2),
        "timestamp": now,
        "status": "pending",
    })

    return events