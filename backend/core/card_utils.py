"""
Card checks for the MOCK payment flow. Pure Python (no Django) so it is easy
to test. None of this stores anything: the number and CVC are checked and
thrown away, and only brand + last4 + expiry ever leave this module.
"""

from datetime import date

# Test card that the mock processor always declines (like Stripe's test cards).
DECLINE_TEST_LAST4 = '0002'


def luhn_ok(number):
    """True if the digit string passes the Luhn checksum every real card has."""
    if not number.isdigit():
        return False
    total = 0
    for i, ch in enumerate(reversed(number)):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


def card_brand(number):
    if number.startswith('4'):
        return 'Visa'
    if number[:2] in ('51', '52', '53', '54', '55') or (
        len(number) >= 4 and 2221 <= int(number[:4]) <= 2720
    ):
        return 'Mastercard'
    if number[:2] in ('34', '37'):
        return 'Amex'
    if number.startswith('6011') or number.startswith('65'):
        return 'Discover'
    return 'Card'


def validate_card(data, today=None):
    """Returns (clean, errors). errors is {field: message}; clean is only
    meaningful when errors is empty."""
    today = today or date.today()
    errors = {}

    name = str(data.get('name') or '').strip()
    if not name:
        errors['name'] = 'Enter the name on the card.'

    number = ''.join(ch for ch in str(data.get('number') or '') if ch.isdigit())
    if not 13 <= len(number) <= 19 or not luhn_ok(number):
        errors['number'] = 'Enter a valid card number.'

    try:
        exp_month = int(data.get('exp_month'))
        exp_year = int(data.get('exp_year'))
    except (TypeError, ValueError):
        exp_month = exp_year = None
    if exp_month is None or not 1 <= exp_month <= 12:
        errors['expiry'] = 'Enter a valid expiry date.'
    elif exp_year > today.year + 20:
        errors['expiry'] = 'Enter a valid expiry date.'
    elif (exp_year, exp_month) < (today.year, today.month):
        errors['expiry'] = 'This card has expired.'

    brand = card_brand(number) if number else 'Card'
    cvc = str(data.get('cvc') or '').strip()
    cvc_len = 4 if brand == 'Amex' else 3
    if not cvc.isdigit() or len(cvc) != cvc_len:
        errors['cvc'] = f'Enter the {cvc_len}-digit security code.'

    zip_code = str(data.get('zip') or '').strip()
    if not zip_code or len(zip_code) > 10:
        errors['zip'] = 'Enter your billing ZIP code.'

    clean = {
        'brand': brand,
        'last4': number[-4:],
        'exp_month': exp_month,
        'exp_year': exp_year,
    }
    return clean, errors