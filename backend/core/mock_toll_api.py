import hashlib
import random
from datetime import timedelta

from django.utils import timezone

# Each agency has its own plazas, so a toll's location always matches the
# agency charging it.
MOCK_AGENCIES = [
    {"name": "Illinois Tollway", "state": "IL", "locations": [
        "I-294 / Touhy Ave", "I-90 / Jane Addams", "I-88 / Reagan Memorial", "I-355 / Veterans Memorial"]},
    {"name": "Indiana Toll Road", "state": "IN", "locations": [
        "Indiana Toll Road MP 15", "Indiana Toll Road MP 56", "Indiana Toll Road MP 144"]},
    {"name": "Chicago Skyway", "state": "IL", "locations": ["Chicago Skyway"]},
    {"name": "Florida's Turnpike (SunPass)", "state": "FL", "locations": [
        "Florida's Turnpike MP 47", "Florida's Turnpike MP 133"]},
    {"name": "E-ZPass New Jersey", "state": "NJ", "locations": [
        "NJ Turnpike Exit 8A", "Garden State Parkway Exit 98"]},
    {"name": "TxTag", "state": "TX", "locations": [
        "SH 130 / Austin", "Dallas North Tollway"]},
    {"name": "FasTrak", "state": "CA", "locations": [
        "SF-Oakland Bay Bridge", "Carquinez Bridge"]},
    {"name": "Ohio Turnpike", "state": "OH", "locations": [
        "Ohio Turnpike MP 59", "Ohio Turnpike MP 142"]},
]


def _pick_agency(source, plate_state):
    """Mostly the plate's home state when it has an agency, sometimes anywhere
    (a road trip). `source` is a random.Random or the random module."""
    home = [a for a in MOCK_AGENCIES if a["state"] == plate_state]
    if home and source.random() < 0.75:
        return source.choice(home)
    return source.choice(MOCK_AGENCIES)


def _make_event(source, external_id, license_plate, plate_state, timestamp, status):
    agency = _pick_agency(source, plate_state)
    return {
        "external_id": external_id,
        "license_plate": license_plate,
        "agency_name": agency["name"],
        "agency_state": agency["state"],
        "location": source.choice(agency["locations"]),
        "amount": round(source.uniform(2.5, 8.5), 2),
        "timestamp": timestamp,
        "status": status,
    }


def generate_mock_events(license_plate, state):
    seed = int(hashlib.sha1(f"{license_plate}{state}".encode()).hexdigest(), 16) % (10**8)
    rng = random.Random(seed)

    events = []
    now = timezone.now()

    # Historical events: same every call for the same plate.
    for i in range(rng.randint(2, 4)):
        days_ago = rng.randint(1, 60)
        hours_ago = rng.randint(0, 23)
        status = rng.choice(["paid", "unpaid", "pending"])
        events.append(_make_event(
            rng, f"MOCK-{seed}-{i}", license_plate, state,
            now - timedelta(days=days_ago, hours=hours_ago), status,
        ))

    # One new event per sync.
    fresh_seed = random.randint(0, 10**9)
    events.append(_make_event(
        random, f"MOCK-{seed}-fresh-{fresh_seed}", license_plate, state, now, "pending",
    ))

    return events