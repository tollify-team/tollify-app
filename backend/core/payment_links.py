# Where a driver actually pays each agency. Matches on a keyword in the agency
# name, the same way payment_rules.py does.
AGENCY_PAYMENT_URLS = [
    ("illinois tollway", "https://agency.illinoistollway.com/paybyplate"),
    ("indiana toll road", "https://indianatollroad.org/pay-unpaid-toll"),
    ("skyway", "https://www.chicagoskyway.org/"),
    ("sunpass", "https://www.sunpass.com/"),
    ("e-zpass", "https://www.ezpassnj.com/"),
    ("txtag", "https://www.txtag.org/"),
    ("fastrak", "https://www.bayareafastrak.org/"),
    ("ohio turnpike", "https://www.ohioturnpike.org/"),
]


def payment_url_for(agency_name):
    name = (agency_name or "").lower()
    for keyword, url in AGENCY_PAYMENT_URLS:
        if keyword in name:
            return url
    return None