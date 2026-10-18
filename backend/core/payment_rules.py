"""
How long a driver really has to pay a toll, per agency.

Tolls that were not paid at the gantry (no transponder / pay-by-plate) have to
be paid within a window set by each agency. due_date = toll date + window.

Windows below come from each agency's published rules (checked October 2026).
Agencies change these, so confirm with the agency before relying on them in
production. Anything not listed falls back to DEFAULT_PAYMENT_WINDOW_DAYS.
"""

DEFAULT_PAYMENT_WINDOW_DAYS = 30

# (lowercase keyword found in the agency name, days to pay)
AGENCY_PAYMENT_WINDOWS = [
    # Illinois Tollway: 14 days from the date of travel to set up Pay By Plate
    # (after that an invoice is mailed). agency.illinoistollway.com/paybyplate
    ("illinois tollway", 14),
    # Indiana Toll Road: "Payment is due within 30 days of travel."
    # indianatollroad.org/pay-unpaid-toll
    ("indiana toll road", 30),
    # Chicago Skyway: 7-day grace period for the base toll, then fees are added
    # (from a third-party summary of the agency's rules; verify on
    # chicagoskyway.org).
    ("skyway", 7),
    # Florida (SunPass / Florida's Turnpike): 10 days after use to pay or open
    # an account, then an invoice with 20 days to pay = about 30 days.
    # Fla. Admin. Code R. 14-100.005
    ("sunpass", 30),
    # E-ZPass New Jersey toll-by-mail: first bill due within 30 days of issue
    # (representative figure; check the specific authority).
    ("e-zpass", 30),
]


def payment_window_days(agency_name):
    name = (agency_name or "").lower()
    for keyword, days in AGENCY_PAYMENT_WINDOWS:
        if keyword in name:
            return days
    return DEFAULT_PAYMENT_WINDOW_DAYS
