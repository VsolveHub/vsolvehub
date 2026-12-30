"use client";

/**
 * The pay box, shared by the Customer website and the Expo app: a coupon, V Coins, the wallet and
 * To pay, for any payment that takes them.
 *
 * The coupon starts as the one the Customer chose at checkout: until they touch it here, the
 * request leaves it out and Django answers with that one. Removing it sends a blank code.
 *
 * Every amount comes from `POST /api/v1/customer/payment-preview/`. Nothing here adds, subtracts
 * or rounds money; this only holds what the Customer has chosen and asks Django what it comes to.
 *
 * The API client is passed in, as in `session.ts`, because each app builds its own.
 */

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, request, type ApiClient, type Schemas } from "@vsolve/api-client";
import { useCallback, useState } from "react";

import { EXPIRING_STATE } from "./freshness";
import { queryKeys } from "./keys";

export type PaymentPreview = Schemas["PaymentPreview"];
export type CouponOffer = Schemas["CouponOffer"];

type ReferenceKind = Schemas["PaymentPreviewRequestKindEnum"];

/** How a payment is named before it starts. A self-pickup rental has no booking id yet. */
export type PaymentReference =
  | { kind: Exclude<ReferenceKind, "SELF_PICKUP_RENTAL">; reference_id: string }
  | {
      kind: "SELF_PICKUP_RENTAL";
      asset_id: string;
      start_date: string;
      end_date: string;
      quantity: number;
    };

/** The fields every request that starts a payment takes. */
export interface PaymentFunding {
  coupon_code: string;
  coin_burn_amount: number;
  expected_to_pay_paise: number;
}

/**
 * What to send when starting the payment the Customer is looking at.
 *
 * The code is the one the server accepted, so a refused code is never sent. Fixed-price bookings
 * also send `preview.wallet.applied_paise` as `wallet_amount_paise`.
 */
export function paymentFunding(preview: PaymentPreview): PaymentFunding {
  return {
    coupon_code: preview.coupon?.code ?? "",
    coin_burn_amount: preview.coins.applied_coins,
    expected_to_pay_paise: preview.to_pay_paise,
  };
}

/** The payment would no longer come to what was shown. Nothing was charged. */
export function isPaymentPreviewChanged(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "payment_preview_changed";
}

export function usePaymentBox(client: ApiClient, reference: PaymentReference | null) {
  const queryClient = useQueryClient();
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [useCoins, setUseCoins] = useState(false);
  const [useWallet, setUseWallet] = useState(false);

  const query = useQuery({
    queryKey: queryKeys.payment.preview(reference, { couponCode, useCoins, useWallet }),
    queryFn: () =>
      request(() =>
        client.POST("/api/v1/customer/payment-preview/", {
          body: {
            quantity: 1,
            ...reference!,
            ...(couponCode === null ? {} : { coupon_code: couponCode }),
            use_coins: useCoins,
            use_wallet: useWallet,
          },
        }),
      ),
    enabled: reference !== null,
    // Keeps the box on screen while a switch is re-priced. `ready` stays false until it lands.
    placeholderData: keepPreviousData,
    ...EXPIRING_STATE,
  });

  const applyCoupon = useCallback((code: string) => setCouponCode(code.trim().toUpperCase()), []);
  const removeCoupon = useCallback(() => setCouponCode(""), []);
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.payment.previews() }),
    [queryClient],
  );

  const preview = query.data ?? null;
  const ready = query.isSuccess && !query.isFetching && !query.isPlaceholderData;

  return {
    preview,
    /** `null` until the amounts on screen are current: keep the Pay button disabled. */
    funding: ready && preview ? paymentFunding(preview) : null,
    ready,
    /** The payment already started, so its coupon and V Coins can't be changed. */
    locked: preview?.payment_attempt_id != null,
    isLoading: query.isPending && reference !== null,
    error: query.error,
    refetch: query.refetch,
    /** Call after a payment start fails with `isPaymentPreviewChanged`, and after one ends. */
    refresh,
    applyCoupon,
    removeCoupon,
    useCoins,
    setUseCoins,
    useWallet,
    setUseWallet,
  };
}

export type PaymentBox = ReturnType<typeof usePaymentBox>;

/** "Offers for this payment". Pass `enabled` only while the coupon sheet is open. */
export function usePaymentOffers(
  client: ApiClient,
  reference: PaymentReference | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKeys.payment.offers(reference),
    queryFn: async () => {
      const data = await request(() =>
        client.GET("/api/v1/customer/coupons/offers/", { params: { query: reference! } }),
      );
      return data.results;
    },
    enabled: enabled && reference !== null,
    ...EXPIRING_STATE,
  });
}
