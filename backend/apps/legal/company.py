"""Who V Solve Hub is, as every legal document states it. The one place these values are kept.

The public pages name the area of the registered office, not the full street address: the owner
chose not to publish the building number. The full address goes only on GST tax invoices, where
the law requires it, through `DOCUMENT_ISSUER_ADDRESS`.
"""

from datetime import date
from typing import Final

COMPANY_NAME: Final = "V SOLVE HUB PRIVATE LIMITED"
REGISTERED_OFFICE: Final = "Jawahar Nagar, Khairatabad, Hyderabad, Telangana 500045, India"
SUPPORT_EMAIL: Final = "support@vsolvehub.com"
SUPPORT_PHONE: Final = "+91 879 056 4634"
SUPPORT_PHONE_E164: Final = "+918790564634"
SUPPORT_HOURS: Final = "9am–9pm, every day"  # noqa: RUF001 - the dash the site prints
GRIEVANCE_OFFICER: Final = "Hanumakonda Ramya"

# Every document is published once, on this date, as one set. A receipt names this version.
EFFECTIVE_DATE: Final = date(2026, 12, 17)
DOCUMENTS_VERSION: Final = EFFECTIVE_DATE.isoformat()
