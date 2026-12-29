import { useCallback } from "react";
import { Platform } from "react-native";

import { useQuery } from "@tanstack/react-query";
import { isApiRequestError, request, type Schemas } from "@vsolve/api-client";
import { storeKit, type StoreTransaction } from "@vsolve/mobile-store-kit";
import * as Crypto from "expo-crypto";

import { getApiClient } from "../api/client";
import { appKind } from "../config";

/**
 * Apple's in-app purchases. On iPhone the paid plans must be sold through Apple, so Razorpay is
 * never opened for them there. Android and the website keep Razorpay, and so does everything
 * that is a real-world service (bookings, visits, rentals) on every platform.
 *
 * The phone decides nothing: our server names the products, starts each purchase, and checks
 * the transaction Apple signed. It is finished with Apple only after the server has answered,
 * so a paid plan is never lost to a crash or a dropped connection.
 */
export function usesAppStore(): boolean {
  return Platform.OS === "ios";
}

export type AppStoreProduct = Schemas["AppStoreProduct"] & {
  /** What Apple charges this person, in their own currency, tax included. */
  displayPrice: string;
};

/**
 * `delivered`: paid and switched on. `cancelled`: they closed Apple's sheet. `pending`: Apple is
 * waiting for someone's approval. `processing`: paid, but our server has not confirmed it yet;
 * it is sent again by itself.
 */
export type AppStoreOutcome = "delivered" | "cancelled" | "pending" | "processing";

/** Refused for good: sending the same transaction again would get the same answer. */
const PURCHASE_REFUSED = "app_store_purchase_refused";

export const APP_STORE_PRODUCTS_KEY = ["app-store", "products"] as const;

async function fetchProducts(): Promise<AppStoreProduct[]> {
  const store = storeKit();
  if (!store) return [];
  const catalogue = await request(() =>
    getApiClient().GET("/api/v1/app-store/products", { params: { query: { app: appKind() } } }),
  );
  if (!catalogue.enabled || catalogue.products.length === 0) return [];
  const sold = await store.getProducts(catalogue.products.map((product) => product.product_id));
  const prices = new Map(sold.map((product) => [product.id, product.displayPrice]));
  // A plan that is not in App Store Connect yet is simply not offered.
  return catalogue.products.flatMap((product) => {
    const displayPrice = prices.get(product.product_id);
    return displayPrice ? [{ ...product, displayPrice }] : [];
  });
}

const sending = new Map<string, Promise<boolean>>();

/** Hand one signed transaction to our server, then close it with Apple. True when it was delivered. */
function deliver(transaction: StoreTransaction): Promise<boolean> {
  const current = sending.get(transaction.transactionId);
  if (current) return current;
  const work = (async () => {
    const result = await request(() =>
      getApiClient().POST("/api/v1/app-store/transactions", {
        body: { app: appKind(), signed_transaction: transaction.signedTransaction },
      }),
    );
    await storeKit()?.finish(transaction.transactionId);
    return result.delivered;
  })().finally(() => sending.delete(transaction.transactionId));
  sending.set(transaction.transactionId, work);
  return work;
}

/** Deliver one transaction that arrived by itself. A failure waits for the next try. */
export async function deliverQuietly(transaction: StoreTransaction): Promise<boolean> {
  try {
    return await deliver(transaction);
  } catch {
    return false;
  }
}

/** Send everything Apple still holds for us. Returns how many purchases were switched on. */
export async function deliverUnfinishedPurchases(): Promise<number> {
  const store = usesAppStore() ? storeKit() : null;
  if (!store) return 0;
  let delivered = 0;
  for (const transaction of await store.getUnfinished()) {
    if (await deliverQuietly(transaction)) delivered += 1;
  }
  return delivered;
}

export async function buyFromAppStore(
  product: Pick<AppStoreProduct, "product_id">,
  options: { propertyId?: string } = {},
): Promise<AppStoreOutcome> {
  const store = storeKit();
  if (!store) throw new Error("Purchases are not available in this version of the app.");
  // Apple hands back an unfinished purchase instead of selling the same item again, so clear
  // any first: otherwise the new purchase would only return the old one.
  await deliverUnfinishedPurchases();
  const purchase = await request(() =>
    getApiClient().POST("/api/v1/app-store/purchases", {
      body: { product_id: product.product_id, property_id: options.propertyId ?? null },
      headers: { "Idempotency-Key": Crypto.randomUUID() },
    }),
  );
  const result = await store.purchase(purchase.product_id, purchase.payment_attempt_id);
  if (result.status !== "purchased") return result.status;
  try {
    return (await deliver(result.transaction)) ? "delivered" : "processing";
  } catch (error) {
    if (isApiRequestError(error) && error.code === PURCHASE_REFUSED) throw error;
    return "processing";
  }
}

/** The "Restore purchases" button. Apple may ask the person to sign in. */
export async function restoreAppStorePurchases(): Promise<number> {
  await storeKit()?.sync();
  return deliverUnfinishedPurchases();
}

/**
 * What a plan screen needs. `active` is false on Android and the web, where nothing here applies.
 * `find` answers undefined for anything Apple does not sell yet, which must then not be offered.
 */
export function useAppStoreShop(enabled = true) {
  const active = usesAppStore();
  const query = useQuery({
    queryKey: [...APP_STORE_PRODUCTS_KEY, appKind()],
    queryFn: fetchProducts,
    enabled: active && enabled,
    staleTime: 10 * 60 * 1000,
  });
  const products = query.data;
  const find = useCallback(
    (match: Partial<Pick<AppStoreProduct, "kind" | "plan_id" | "period" | "days">>) =>
      products?.find((product) =>
        (Object.keys(match) as (keyof typeof match)[]).every((key) => product[key] === match[key]),
      ),
    [products],
  );
  return { active, isLoading: active && query.isLoading, isError: active && query.isError, find };
}
