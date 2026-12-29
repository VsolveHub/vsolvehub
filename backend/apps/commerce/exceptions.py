"""Stable public payment-domain failures."""

from rest_framework import status
from rest_framework.exceptions import APIException


class PaymentConflictError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = "payment_conflict"
    default_detail = "Payment state changed. Refresh before trying again."
    safe_message = "Payment state changed. Refresh before trying again."

    def __init__(self, detail: str | None = None) -> None:
        super().__init__(detail or self.default_detail, code=self.default_code)


class PaymentProviderUnavailableError(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "payment_provider_unavailable"
    default_detail = "Payment status is temporarily unavailable. Try again shortly."
    safe_message = "Payment status is temporarily unavailable. Try again shortly."
    retryable = True


class AppStoreUnavailableError(APIException):
    """Apple purchases are off, the product is not sold, or Apple cannot be reached to check."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "app_store_unavailable"
    default_detail = "App Store purchases are not available right now. Try again shortly."
    safe_message = "App Store purchases are not available right now. Try again shortly."
    retryable = True


class AppStorePurchaseRefusedError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = "app_store_purchase_refused"
    default_detail = "This App Store purchase could not be used."

    def __init__(self, detail: str | None = None) -> None:
        super().__init__(detail or self.default_detail, code=self.default_code)
        self.safe_message = str(self.detail)
