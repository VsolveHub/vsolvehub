// Ported from frontend/apps/customer/features/crew/queries.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clearIdempotencyKey, getStableIdempotencyKey, request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import {
  CREW_VENDOR_NO_SHOW_REASON,
  CUSTOMER_REPORTS_CREW_PARTY,
  M2_FRESHNESS,
  boundedPoll,
  invalidateForM2Command,
  isRateCardSettled,
  m2QueryKeys,
  m2RateCardKeys,
  shouldRetryM2Read,
  type BookingFee,
  type PaymentFunding,
  type RateCardState,
} from "@vsolve/query/native";

export type { RateCardState, BookingFee };

export function useRateCardState(requirementId: string | null, enabled = true) {
  return useQuery({
    queryKey: m2RateCardKeys.state(requirementId ?? ""),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/requirements/{requirement_id}/rate-card/", {
          params: { path: { requirement_id: requirementId! } },
        }),
      ),
    enabled: requirementId !== null && enabled,
    ...M2_FRESHNESS.unlock,
    ...boundedPoll<RateCardState>({ isSettled: isRateCardSettled }),
    retry: shouldRetryM2Read,
  });
}

export function useRateCardPreview(
  requirementId: string | null,
  size: { headcount: number; days: number } | null,
) {
  const headcount = size?.headcount ?? 0;
  const days = size?.days ?? 0;

  return useQuery({
    queryKey: m2RateCardKeys.preview(requirementId ?? "", headcount, days),
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/requirements/{requirement_id}/rate-card/", {
          params: {
            path: { requirement_id: requirementId! },
            query: { headcount, days },
          },
        }),
      ),
    enabled: requirementId !== null && size !== null,
    placeholderData: (previous) => previous,
    ...M2_FRESHNESS.unlock,
    retry: shouldRetryM2Read,
  });
}

const BOOK_SCOPE = "m2-rate-card-book";

export function bookAtRateKey(requirementId: string): string {
  return getStableIdempotencyKey(`${BOOK_SCOPE}:${requirementId}`);
}

export function clearBookAtRateKey(requirementId: string): void {
  clearIdempotencyKey(`${BOOK_SCOPE}:${requirementId}`);
}

export interface BookAtPublishedRateInput {
  requirementId: string;
  allowDuplicate: boolean;
}

export function useBookAtPublishedRate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: BookAtPublishedRateInput) =>
      request(() =>
        getApiClient().POST("/api/v1/requirements/{requirement_id}/rate-card/book/", {
          params: {
            path: { requirement_id: input.requirementId },
            header: { "Idempotency-Key": bookAtRateKey(input.requirementId) },
          },
          body: { allow_duplicate: input.allowDuplicate },
        }),
      ),
    onSuccess: (state: RateCardState, input) => {
      queryClient.setQueryData(m2RateCardKeys.state(input.requirementId), state);
      void queryClient.invalidateQueries({ queryKey: m2QueryKeys.requirements.all });
    },
    retry: false,
  });
}

const FEE_CHECKOUT_SCOPE = "m2-booking-fee-checkout";

export function bookingFeeCheckoutKey(bookingId: string, funding?: PaymentFunding): string {
  return getStableIdempotencyKey(feeCheckoutScope(bookingId, funding));
}

/** A different coupon, coins or total is a different command, so it gets its own key. */
function feeCheckoutScope(bookingId: string, funding?: PaymentFunding): string {
  const base = `${FEE_CHECKOUT_SCOPE}:${bookingId}`;
  return funding
    ? `${base}:${funding.coupon_code}:${funding.coin_burn_amount}:${funding.expected_to_pay_paise}`
    : base;
}

export interface StartBookingFeeCheckoutInput {
  requirementId: string;
  bookingId: string;
  isRetryAfterFailure: boolean;
  /** The coupon, V Coins and "To pay" the Customer was shown. */
  funding: PaymentFunding;
}

export function useStartBookingFeeCheckout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: StartBookingFeeCheckoutInput) => {
      if (input.isRetryAfterFailure) {
        clearIdempotencyKey(feeCheckoutScope(input.bookingId, input.funding));
      }
      return request(() =>
        getApiClient().POST("/api/v1/requirements/{requirement_id}/booking-fee/checkout/", {
          params: {
            path: { requirement_id: input.requirementId },
            header: { "Idempotency-Key": bookingFeeCheckoutKey(input.bookingId, input.funding) },
          },
          body: input.funding,
        }),
      );
    },
    onSettled: (_data, _error, input) => {
      if (input) {
        void queryClient.invalidateQueries({
          queryKey: m2RateCardKeys.state(input.requirementId),
        });
      }
    },
    retry: false,
  });
}

export interface CancelBookingInput {
  requirementId: string;
}

export function useCancelBooking() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CancelBookingInput) =>
      request(() =>
        getApiClient().POST("/api/v1/requirements/{requirement_id}/booking-fee/cancel/", {
          params: {
            path: { requirement_id: input.requirementId },
            header: {
              "Idempotency-Key": getStableIdempotencyKey(
                `m2-booking-fee-cancel:${input.requirementId}`,
              ),
            },
          },
        }),
      ),
    onSettled: (_data, _error, input) => {
      if (input) {
        void queryClient.invalidateQueries({
          queryKey: m2RateCardKeys.state(input.requirementId),
        });
      }
    },
    retry: false,
  });
}

export interface CrewDayInput {
  requirementId: string;
}

export function useConfirmCrewArrival() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CrewDayInput) =>
      request(() =>
        getApiClient().POST("/api/v1/requirements/{requirement_id}/crew/arrival/", {
          params: {
            path: { requirement_id: input.requirementId },
            header: {
              "Idempotency-Key": getStableIdempotencyKey(
                `m2-crew-arrival:${input.requirementId}`,
              ),
            },
          },
        }),
      ),
    onSettled: (_data, _error, input) => {
      if (input) {
        void invalidateForM2Command(queryClient, "confirm_shift_arrival", {
          requirementId: input.requirementId,
        });
        void queryClient.invalidateQueries({
          queryKey: m2QueryKeys.requirements.timeline(input.requirementId),
        });
      }
    },
    retry: false,
  });
}

export function useReportCrewNoShow() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CrewDayInput) =>
      request(() =>
        getApiClient().POST("/api/v1/requirements/{requirement_id}/crew/no-show/", {
          params: {
            path: { requirement_id: input.requirementId },
            header: {
              "Idempotency-Key": getStableIdempotencyKey(
                `m2-crew-no-show:${input.requirementId}`,
              ),
            },
          },
          body: {
            party: CUSTOMER_REPORTS_CREW_PARTY,
            reason_code: CREW_VENDOR_NO_SHOW_REASON,
          },
        }),
      ),
    onSettled: (_data, _error, input) => {
      if (input) {
        void invalidateForM2Command(queryClient, "report_crew_no_show", {
          requirementId: input.requirementId,
        });
      }
    },
    retry: false,
  });
}

/* --------------------------------------------------------------------------
   After nobody accepted at the published rate: search wider, get quotes, or
   cancel the request. Ported from the website's `useRateCardRecovery`.
   -------------------------------------------------------------------------- */

export interface RateCardRecoveryInput {
  requirementId: string;
}

function useRateCardRecovery(
  path:
    | "/api/v1/requirements/{requirement_id}/rate-card/retry/"
    | "/api/v1/requirements/{requirement_id}/rate-card/cancel/",
  scope: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: RateCardRecoveryInput) =>
      request(() =>
        getApiClient().POST(path, {
          params: {
            path: { requirement_id: input.requirementId },
            header: {
              "Idempotency-Key": getStableIdempotencyKey(`${scope}:${input.requirementId}`),
            },
          },
        }),
      ),
    onSettled: (_data, _error, input) => {
      void queryClient.invalidateQueries({ queryKey: m2RateCardKeys.state(input.requirementId) });
      void queryClient.invalidateQueries({
        queryKey: m2QueryKeys.requirements.detail(input.requirementId),
      });
    },
    retry: false,
  });
}

/** Offer the job to crews again, at the same published rate, further out. */
export function useRetryCrewSearch() {
  return useRateCardRecovery(
    "/api/v1/requirements/{requirement_id}/rate-card/retry/",
    "m2-rate-card-retry",
  );
}

// As on web: no "take quotes instead" command. The screens stopped offering it on 1 Dec 2026
// (owner) because partners have no crew quote form; "Talk to us" took its place.

/** Close the request after nobody accepted. Nothing has been charged. */
export function useCancelUnmatchedRequest() {
  return useRateCardRecovery(
    "/api/v1/requirements/{requirement_id}/rate-card/cancel/",
    "m2-rate-card-cancel",
  );
}
