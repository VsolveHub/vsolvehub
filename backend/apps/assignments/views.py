import logging
from datetime import timedelta
from typing import Any, cast
from uuid import UUID

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.assignments.exceptions import OfferCommandInvalidApiError
from apps.assignments.group_services import (
    accept_unit_offer,
    commit_unit_offer,
    create_manual_unit_offer,
    decline_or_undo_unit_offer,
)
from apps.assignments.models import DispatchOffer, PartnerOffer, Reservation
from apps.assignments.serializers import (
    DispatchOfferSerializer,
    ManualOfferSerializer,
    OfferPageSerializer,
    OfferSerializer,
)
from apps.assignments.services import (
    accept_offer,
    advance_search,
    commit_offer,
    create_manual_offer,
    decline_or_undo_offer,
    start_partner_search,
)
from apps.assignments.tasks import reassign_or_downgrade_booking_task
from apps.carts.models import CheckoutSession
from apps.commerce.models import Booking
from apps.foundation.services import ResponseBody, execute_idempotent
from apps.identity.models import User
from apps.partners.models import PartnerProfile
from apps.partners.permissions import IsOperationsUser, IsPartnerUser
from apps.partners.selectors import partner_profile_for_user
from common.errors.serializers import ApiErrorSerializer
from common.pagination import (
    BoundedCursorQuerySerializer,
    StrictCursorPagination,
    reject_invalid_cursor_query,
)
from common.schema import IDEMPOTENCY_KEY_HEADER, OFFER_ACTION_PATH_PARAMETER, OFFER_ACTIONS

logger = logging.getLogger(__name__)

PARTNER_OFFER_COMMAND_OPERATION = "partner_offer.command"

#: How long an accepted offer stays in the Partner's offer inbox before it is only a job.
ACCEPTED_OFFER_INBOX_GRACE = timedelta(minutes=10)


class PartnerOfferCursorPagination(StrictCursorPagination):
    page_size = 50
    ordering = ("-created_at", "-id")

    def get_paginated_response(self, data: Any) -> Response:
        return Response(
            {
                "next": self.get_next_link(),
                "previous": self.get_previous_link(),
                "results": data,
                "server_now": timezone.now(),
            }
        )


class StartSearchView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(
        tags=["Checkout"], request=None, responses={201: OfferSerializer(allow_null=True)}
    )
    def post(self, request: Request, checkout_id: str) -> Response:
        checkout = get_object_or_404(CheckoutSession, id=checkout_id, customer=request.user)
        try:
            offer = start_partner_search(checkout=checkout)
        except ValueError as exc:
            raise ValidationError(str(exc), code="search_invalid") from exc
        return Response(OfferSerializer(offer).data, status=status.HTTP_201_CREATED)


class PartnerOfferListView(APIView):
    permission_classes = (IsAuthenticated, IsPartnerUser)

    @extend_schema(
        tags=["Partner"],
        operation_id="partner_offer_list",
        parameters=[BoundedCursorQuerySerializer],
        responses={
            200: OfferPageSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
        },
    )
    def get(self, request: Request) -> Response:
        reject_invalid_cursor_query(request)
        profile = partner_profile_for_user(cast(User, request.user))
        if profile is None:
            return Response(
                {
                    "next": None,
                    "previous": None,
                    "results": [],
                    "server_now": timezone.now(),
                }
            )
        offers = (
            PartnerOffer.objects.filter(partner=profile)
            .exclude(
                status__in=(
                    PartnerOffer.Status.DECLINED,
                    PartnerOffer.Status.UNDONE,
                    PartnerOffer.Status.EXPIRED,
                    PartnerOffer.Status.REVOKED,
                )
            )
            # An offer whose clock ran out but which `reconcile_group_dispatch` has
            # not swept yet is still stored as `OFFERED`. `accept_unit_offer` checks
            # `expires_at` independently and refuses it, so reading the stored status
            # alone shows a Partner something as acceptable that accepting would
            # reject. This makes the read side agree with the write side.
            #
            # It does NOT replace the sweep: `reconcile_group_dispatch` is what
            # actually expires the row, releases the reservation and redispatches the
            # unit. Removing that task because this filter exists would leave capacity
            # held by a dead offer forever.
            .exclude(status=PartnerOffer.Status.OFFERED, expires_at__lte=timezone.now())
            # The inbox is offers still waiting on the Partner. An accepted one stays a few
            # minutes, so the screen that accepted it can show "It's yours", and then leaves:
            # the job itself lives under the Partner's jobs. Before this, every accepted offer
            # stayed here for ever, a month-old job sitting above the live one.
            .exclude(
                Q(status=PartnerOffer.Status.COMMITTED)
                & (
                    Q(responded_at__isnull=True)
                    | Q(responded_at__lt=timezone.now() - ACCEPTED_OFFER_INBOX_GRACE)
                )
            )
            .select_related("fulfilment_unit", "fulfilment_unit__booking", "reservation")
            .prefetch_related("fulfilment_unit__lines")
        )
        paginator = PartnerOfferCursorPagination()
        page = paginator.paginate_queryset(offers, request, view=self)
        return paginator.get_paginated_response(OfferSerializer(page, many=True).data)


def _offer_projection(offer_id: UUID) -> dict[str, Any]:
    """Read the commanded offer back as the answer to the command.

    Every command answers with the same offer the Partner acted on, so a replay and a
    first call are the same projection of the same row. A decline still advances
    dispatch to the next candidate, but that candidate's offer belongs to them.
    """
    offer = (
        PartnerOffer.objects.select_related(
            "fulfilment_unit", "fulfilment_unit__booking", "reservation"
        )
        .prefetch_related("fulfilment_unit__lines")
        .get(id=offer_id)
    )
    return cast(dict[str, Any], OfferSerializer(offer).data)


def _run_offer_command(*, offer: PartnerOffer, partner: PartnerProfile, action: str) -> None:
    try:
        if offer.fulfilment_unit_id is not None:
            if action == "accept":
                accept_unit_offer(offer_id=offer.id, partner=partner)
            elif action == "commit":
                commit_unit_offer(offer_id=offer.id, partner=partner)
            else:
                decline_or_undo_unit_offer(
                    offer_id=offer.id, partner=partner, undo=action == "undo"
                )
        elif action == "accept":
            accept_offer(offer_id=offer.id, partner=partner)
        elif action == "commit":
            commit_offer(offer_id=offer.id)
        else:
            decline_or_undo_offer(offer_id=offer.id, partner=partner, undo=action == "undo")
    except PermissionError as exc:
        raise PermissionDenied(str(exc)) from exc
    except ValueError as exc:
        raise OfferCommandInvalidApiError(reason=str(exc)) from exc


class PartnerOfferCommandView(APIView):
    permission_classes = (IsAuthenticated, IsPartnerUser)

    @extend_schema(
        tags=["Partner"],
        operation_id="partner_offers_create",
        parameters=[OFFER_ACTION_PATH_PARAMETER, IDEMPOTENCY_KEY_HEADER],
        request=None,
        responses={
            200: OfferSerializer,
            400: ApiErrorSerializer,
            403: ApiErrorSerializer,
            404: ApiErrorSerializer,
            409: ApiErrorSerializer,
        },
    )
    def post(self, request: Request, offer_id: UUID, action: str) -> Response:
        user = cast(User, request.user)
        profile = partner_profile_for_user(user)
        if profile is None:
            raise PermissionDenied("No Partner profile exists.")
        # Scoping the read to the caller's Partner is the authorization boundary: another
        # Partner's offer is never visible, let alone commandable.
        offer = get_object_or_404(PartnerOffer, id=offer_id, partner=profile)
        if action not in OFFER_ACTIONS:
            raise ValidationError({"action": "Unknown offer action."}, code="offer_action_invalid")
        key = request.headers.get("Idempotency-Key")
        if not key:
            raise ValidationError(
                {"Idempotency-Key": "This header is required."},
                code="idempotency_key_required",
            )

        def command() -> tuple[int, ResponseBody]:
            _run_offer_command(offer=offer, partner=profile, action=action)
            return status.HTTP_200_OK, _offer_projection(offer.id)

        result = execute_idempotent(
            actor=user,
            operation=PARTNER_OFFER_COMMAND_OPERATION,
            key=key,
            request_payload={
                "partner_id": str(profile.id),
                "offer_id": str(offer.id),
                "action": action,
            },
            command=command,
        )
        if not result.replayed:
            return Response(result.body, status=result.status_code)
        # A replay answers with the offer's current truth rather than the frozen body:
        # `expires_at`, `undo_deadline` and `server_now` drive live countdowns, and a
        # stale `server_now` would silently overstate how much of the undo window is left.
        response = Response(_offer_projection(offer.id), status=result.status_code)
        response["Idempotent-Replay"] = "true"
        return response


class ManualOfferView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"], request=ManualOfferSerializer, responses={201: OfferSerializer}
    )
    def post(self, request: Request, checkout_id: str) -> Response:
        serializer = ManualOfferSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            offer = create_manual_offer(
                checkout_id=UUID(checkout_id), partner_id=serializer.validated_data["partner_id"]
            )
        except ValueError as exc:
            raise ValidationError(str(exc), code="offer_invalid") from exc
        return Response(OfferSerializer(offer).data, status=status.HTTP_201_CREATED)


class ManualUnitOfferView(APIView):
    permission_classes = (IsAuthenticated, IsOperationsUser)

    @extend_schema(
        tags=["Operations"],
        operation_id="operations_fulfilment_unit_offer_create",
        request=ManualOfferSerializer,
        responses={201: OfferSerializer},
    )
    def post(self, request: Request, unit_id: str) -> Response:
        serializer = ManualOfferSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            offer = create_manual_unit_offer(
                unit_id=UUID(unit_id),
                partner_id=serializer.validated_data["partner_id"],
            )
        except ValueError as exc:
            raise ValidationError(str(exc), code="offer_invalid") from exc
        return Response(OfferSerializer(offer).data, status=status.HTTP_201_CREATED)


class AdvanceSearchView(APIView):
    permission_classes = (IsAuthenticated,)

    @extend_schema(
        tags=["Checkout"], request=None, responses={200: OfferSerializer(allow_null=True)}
    )
    def post(self, request: Request, checkout_id: str) -> Response:
        checkout = get_object_or_404(CheckoutSession, id=checkout_id, customer=request.user)
        result = advance_search(checkout_id=checkout.id)
        return Response(OfferSerializer(result).data)


class BaseDispatchOfferView(APIView):
    permission_classes = (IsAuthenticated,)

    def _get_offer(self, request: Request, offer_id: UUID) -> tuple[Any, PartnerProfile]:

        user = cast(User, request.user)
        profile = partner_profile_for_user(user)
        if profile is None:
            profile = PartnerProfile.objects.filter(user=user).first()
        if profile is None:
            raise PermissionDenied("User is not associated with an active partner profile.")

        offer = get_object_or_404(
            DispatchOffer.objects.select_related("booking", "partner"),
            id=offer_id,
        )
        if offer.partner_id != profile.id:
            raise PermissionDenied("This offer belongs to another partner.")

        return offer, profile


class DispatchOfferDetailView(BaseDispatchOfferView):
    """Retrieve details of an instant booking dispatch offer."""

    @extend_schema(responses=DispatchOfferSerializer)
    def get(self, request: Request, offer_id: UUID) -> Response:

        offer, profile = self._get_offer(request, offer_id)
        now = timezone.now()
        if (
            offer.status
            in (
                DispatchOffer.Status.PENDING,
                DispatchOffer.Status.SENDING,
                DispatchOffer.Status.SENT,
            )
            and offer.expires_at <= now
        ):
            with transaction.atomic():
                offer_locked = (
                    DispatchOffer.objects.select_for_update()
                    .filter(
                        id=offer_id,
                        status__in=[
                            DispatchOffer.Status.PENDING,
                            DispatchOffer.Status.SENDING,
                            DispatchOffer.Status.SENT,
                        ],
                    )
                    .first()
                )
                if offer_locked and offer_locked.expires_at <= now:
                    offer_locked.status = DispatchOffer.Status.EXPIRED
                    offer_locked.responded_at = now
                    offer_locked.save(update_fields=["status", "responded_at", "updated_at"])
                    offer = offer_locked
                    logger.info(
                        "dispatch_offer_expired",
                        extra={
                            "offer_id": str(offer.id),
                            "booking_id": str(offer.booking_id),
                            "partner_id": str(profile.id),
                        },
                    )

        return Response(DispatchOfferSerializer(offer).data)


class DispatchOfferAcceptView(BaseDispatchOfferView):
    """Accept an instant booking dispatch offer."""

    @extend_schema(request=None, responses=DispatchOfferSerializer)
    def post(self, request: Request, offer_id: UUID) -> Response:

        user = cast(User, request.user)
        profile = partner_profile_for_user(user)
        if profile is None:
            profile = PartnerProfile.objects.filter(user=user).first()
        if profile is None:
            raise PermissionDenied("User is not associated with an active partner profile.")

        now = timezone.now()

        with transaction.atomic():
            offer = (
                DispatchOffer.objects.select_for_update()
                .select_related("booking", "partner")
                .filter(id=offer_id)
                .first()
            )
            if offer is None:
                return Response({"error": "Offer not found."}, status=status.HTTP_404_NOT_FOUND)

            if offer.partner_id != profile.id:
                raise PermissionDenied("This offer belongs to another partner.")

            if offer.status not in (
                DispatchOffer.Status.PENDING,
                DispatchOffer.Status.SENDING,
                DispatchOffer.Status.SENT,
            ):
                return Response(
                    {"error": f"Offer is not active (current status: {offer.status})."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if offer.expires_at <= now:
                offer.status = DispatchOffer.Status.EXPIRED
                offer.responded_at = now
                offer.save(update_fields=["status", "responded_at", "updated_at"])
                logger.info(
                    "dispatch_offer_expired",
                    extra={
                        "offer_id": str(offer.id),
                        "booking_id": str(offer.booking_id),
                        "partner_id": str(profile.id),
                    },
                )
                return Response(
                    {"error": "This offer has expired."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            offer.status = DispatchOffer.Status.ACCEPTED
            offer.responded_at = now
            offer.save(update_fields=["status", "responded_at", "updated_at"])

            booking = Booking.objects.select_for_update().filter(id=offer.booking_id).first()
            if booking is not None:
                booking.partner = profile
                booking.status = Booking.Status.CONFIRMED
                booking.save(update_fields=["partner", "status", "updated_at"])

                if booking.reservation_id:
                    Reservation.objects.filter(id=booking.reservation_id).update(
                        partner=profile,
                        status=Reservation.Status.CONFIRMED,
                    )

            # Cancel any other competing active offers for this booking
            DispatchOffer.objects.filter(
                booking_id=offer.booking_id,
                status__in=[
                    DispatchOffer.Status.PENDING,
                    DispatchOffer.Status.SENDING,
                    DispatchOffer.Status.SENT,
                ],
            ).exclude(id=offer.id).update(
                status=DispatchOffer.Status.CANCELLED,
                responded_at=now,
            )

            logger.info(
                "dispatch_offer_accepted",
                extra={
                    "offer_id": str(offer.id),
                    "booking_id": str(offer.booking_id),
                    "partner_id": str(profile.id),
                    "attempt_number": offer.attempt_number,
                },
            )

        return Response(DispatchOfferSerializer(offer).data, status=status.HTTP_200_OK)


class DispatchOfferDeclineView(BaseDispatchOfferView):
    """Decline an instant booking dispatch offer."""

    @extend_schema(request=None, responses=DispatchOfferSerializer)
    def post(self, request: Request, offer_id: UUID) -> Response:

        user = cast(User, request.user)
        profile = partner_profile_for_user(user)
        if profile is None:
            profile = PartnerProfile.objects.filter(user=user).first()
        if profile is None:
            raise PermissionDenied("User is not associated with an active partner profile.")

        now = timezone.now()

        with transaction.atomic():
            offer = DispatchOffer.objects.select_for_update().filter(id=offer_id).first()
            if offer is None:
                return Response({"error": "Offer not found."}, status=status.HTTP_404_NOT_FOUND)

            if offer.partner_id != profile.id:
                raise PermissionDenied("This offer belongs to another partner.")

            if offer.status not in (
                DispatchOffer.Status.PENDING,
                DispatchOffer.Status.SENDING,
                DispatchOffer.Status.SENT,
            ):
                return Response(
                    {"error": f"Offer is not active (current status: {offer.status})."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            offer.status = DispatchOffer.Status.DECLINED
            offer.responded_at = now
            offer.save(update_fields=["status", "responded_at", "updated_at"])

            logger.info(
                "dispatch_offer_declined",
                extra={
                    "offer_id": str(offer.id),
                    "booking_id": str(offer.booking_id),
                    "partner_id": str(profile.id),
                    "attempt_number": offer.attempt_number,
                },
            )

            # Trigger reassignment or downgrade on transaction commit
            transaction.on_commit(
                lambda: reassign_or_downgrade_booking_task.delay(str(offer.booking_id))
            )

        return Response(DispatchOfferSerializer(offer).data, status=status.HTTP_200_OK)
