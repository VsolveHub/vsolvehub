"""Stable API failures for Rides commands, rendered through the shared error envelope."""

from rest_framework import status
from rest_framework.exceptions import APIException


class RidesApiError(APIException):
    """A domain refusal with a stable ``code`` the apps can branch on."""

    default_code = "rides_error"
    error_code = "rides_error"
    retryable = False

    def __init__(self, *, code: str, message: str) -> None:
        self.error_code = code
        self.default_code = code
        self.safe_message = message
        super().__init__(detail=message, code=code)


class RidesNotOpenError(RidesApiError):
    """Rides is not open to this user yet (`RIDES_ACCESS`, see `apps.rides.access`)."""

    status_code = status.HTTP_403_FORBIDDEN

    def __init__(self) -> None:
        super().__init__(code="rides_not_open", message="Rides isn't open yet.")


class CaptainNotApprovedError(RidesApiError):
    status_code = status.HTTP_403_FORBIDDEN

    def __init__(
        self, message: str = "Your captain application can't be changed right now."
    ) -> None:
        super().__init__(code="captain_not_approved", message=message)


class FeeDueError(RidesApiError):
    status_code = status.HTTP_403_FORBIDDEN

    def __init__(self) -> None:
        super().__init__(code="fee_due", message="Pay your daily fee to go on duty.")


class NoFeeDueError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(code="no_fee_due", message="You have no fee to pay.")


class PassAlreadyActiveError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="pass_already_active",
            message="You already have an active pass. Buy the next one when it ends.",
        )


class PassPurchasePendingError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="pass_purchase_pending", message="Your last pass payment is still going through."
        )


class PlanNotForVehicleError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(code="plan_not_for_vehicle", message="This pass is not for your vehicle.")


class AreaNotServedError(RidesApiError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(code="area_not_served", message="Rides aren't available here yet.")


class RentalPackageUnavailableError(RidesApiError):
    """No vehicle here offers the rental package asked for (Taxi brief §4.4)."""

    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(
            code="rental_package_unavailable", message="This package isn't available here."
        )


class OutstationTooShortError(RidesApiError):
    """An outstation trip is at least `RIDES_OUTSTATION_MIN_KM` by road (D12)."""

    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(code="outstation_too_short", message="For trips under 40 km, use Ride.")


class InvalidPickupTimeError(RidesApiError):
    """A trip is booked 60 minutes to 7 days ahead, in 15-minute steps (D6)."""

    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(
            code="invalid_pickup_time",
            message="Choose a pickup time from 1 hour to 7 days ahead.",
        )


class BookAheadNotAllowedError(RidesApiError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(
            code="book_ahead_not_allowed", message="Pick up & Drop can't be booked for later."
        )


class TooManyBookedError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="too_many_booked",
            message="You already have the most booked trips allowed. Cancel one to book another.",
        )


class InvalidReturnTimeError(RidesApiError):
    """A round trip returns after pickup, within `RIDES_OUTSTATION_MAX_TRIP_DAYS` (D14)."""

    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(
            code="invalid_return_time",
            message="Choose a return time after pickup, within 7 days.",
        )


class RoutingUnavailableApiError(RidesApiError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    retryable = True

    def __init__(self) -> None:
        super().__init__(
            code="routing_unavailable",
            message="We couldn't work out this trip right now. Please try again.",
        )


class NotOnDutyError(RidesApiError):
    """A ping from a captain the server has taken off duty: the app stops and says so."""

    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(code="not_on_duty", message="You're off duty. Go on duty to get rides.")


class LocationStaleError(RidesApiError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self, message: str = "This location is too old to use.") -> None:
        super().__init__(code="location_stale", message=message)


class LocationUnavailableError(RidesApiError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    retryable = True

    def __init__(self) -> None:
        super().__init__(
            code="location_unavailable",
            message="We couldn't save your location right now. It will retry.",
        )


class RateCardExistsError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="rate_card_exists",
            message="This area already has an active card for this vehicle. Edit that card.",
        )


class VehicleNotAllowedForKindError(RidesApiError):
    """Each kind offers only its own vehicle types (Taxi brief D3)."""

    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="vehicle_not_allowed_for_kind",
            message="This vehicle type isn't offered for this kind of trip.",
        )


class VehicleLockedError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="vehicle_locked",
            message="The vehicle type can only be changed before approval.",
        )


class RateCardInactiveError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="rate_card_inactive",
            message="Only the active card can be changed. Create a new card instead.",
        )


class QuoteExpiredError(RidesApiError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(
            code="quote_expired", message="This price has expired. Check the fares again."
        )


class QuoteUsedError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="quote_used", message="This price was already used. Check the fares again."
        )


class VehicleUnavailableError(RidesApiError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(
            code="vehicle_unavailable",
            message="This vehicle type can't be booked here right now.",
        )


class VehicleNotEligibleError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="vehicle_not_eligible",
            message="Pick up & Drop is for bike and auto captains.",
        )


class ParcelDetailsRequiredError(RidesApiError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY

    def __init__(self) -> None:
        super().__init__(
            code="parcel_details_required",
            message="Add a name and phone number for the pickup and the drop.",
        )


class RideAlreadyOpenError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(code="ride_already_open", message="You already have a ride in progress.")


class RideNoLongerAvailableError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="ride_no_longer_available", message="This ride is no longer available."
        )


class InvalidTransitionError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="invalid_transition", message="That isn't possible at this stage of the ride."
        )


class NotAtPickupError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(code="not_at_pickup", message="You are not at the pickup yet.")


class NotAtDropError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(code="not_at_drop", message="You are not at the drop yet.")


class WaitNotOverError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="wait_not_over",
            message="Wait for the free waiting time at the drop to finish.",
        )


class PaymentNotCollectedError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="payment_not_collected",
            message="Collect the payment from the receiver before handing over the parcel.",
        )


class RegistrationAlreadyUsedError(RidesApiError):
    status_code = status.HTTP_409_CONFLICT

    def __init__(self) -> None:
        super().__init__(
            code="registration_already_used",
            message="This registration number is already registered to another captain.",
        )
