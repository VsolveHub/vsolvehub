import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Platform } from "react-native";

import { discardTemporaryStayPhoto, prepareNativeStayPhoto } from "@/features/stays/stay-photo-file";

import type {
  CreateAssetRequest,
  PartnerBookingActionRequest,
  PartnerRentalAsset,
  PartnerRentalBooking,
  PickupDayInput,
  PickupHours,
  TaxonomySubcategory,
  TransportTrip,
  UpdateAssetRequest,
} from "./model";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface RequestParams {
  query?: Record<string, string | number | boolean | undefined>;
  path?: Record<string, string>;
}

interface RequestInitOptions {
  params?: RequestParams;
  body?: unknown;
  bodySerializer?: (body: unknown) => unknown;
}

type ApiOperation<T> = (
  path: string,
  init?: RequestInitOptions,
) => Promise<{ data?: T; error?: unknown; response: Response }>;

function getClientMethod<T>(client: object, method: HttpMethod): ApiOperation<T> {
  const methodFn = Reflect.get(client, method) as ApiOperation<T>;
  return methodFn;
}

export function callRentalApi<T>(
  method: HttpMethod,
  path: string,
  options?: RequestInitOptions,
): Promise<T> {
  const client = getApiClient();
  const methodFn = getClientMethod<T>(client, method);
  return request(() => Reflect.apply(methodFn, client, [path, options]) as Promise<{
    data?: T;
    error?: unknown;
    response: Response;
  }>);
}

export async function fetchPartnerDefaultLocation(): Promise<string> {
  try {
    const data = await callRentalApi<{ default_location_text?: string }>("GET", "/api/v1/partner/me/");
    return (data?.default_location_text ?? "").trim();
  } catch {
    return "";
  }
}

export async function fetchPartnerRentalAssets(): Promise<PartnerRentalAsset[]> {
  const data = await callRentalApi<PartnerRentalAsset[] | { results?: PartnerRentalAsset[] }>("GET", "/api/v1/partner/rentals/assets");
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { results?: PartnerRentalAsset[] }).results)) {
    return (data as { results: PartnerRentalAsset[] }).results;
  }
  return [];
}

export async function fetchPartnerRentalBookings(status?: string): Promise<PartnerRentalBooking[]> {
  const data = await callRentalApi<PartnerRentalBooking[] | { results?: PartnerRentalBooking[] }>("GET", "/api/v1/partner/rentals/bookings", {
    params: status && status !== "ALL" ? { query: { status } } : undefined,
  });
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { results?: PartnerRentalBooking[] }).results)) {
    return (data as { results: PartnerRentalBooking[] }).results;
  }
  return [];
}

async function uploadRentalPhoto<T>(kind: "ad" | "dispute", uri: string, fileName: string): Promise<T> {
  const form = new FormData();
  const send = () =>
    callRentalApi<T>("POST", "/api/v1/partner/rentals/photos", {
      body: form,
      bodySerializer: () => form,
    });
  form.append("kind", kind);

  if (Platform.OS === "web") {
    // This fetch reads the local picker blob, never the API.
    form.append("file", await fetch(uri).then((response) => response.blob()), fileName);
    return send();
  }

  // Expo's fetch cannot encode React Native's `{ uri, name, type }` parts: it throws before
  // anything is sent. It needs a File, whose bytes it can read.
  const { file, temporary } = await prepareNativeStayPhoto({ uri });
  try {
    form.append("file", file);
    return await send();
  } finally {
    if (temporary) discardTemporaryStayPhoto(temporary);
  }
}

export function uploadPartnerRentalPhoto(
  uri: string,
  fileName?: string,
): Promise<{ upload_id: string; url: string }> {
  return uploadRentalPhoto("ad", uri, fileName || "rental_photo.jpg");
}

export function uploadPartnerDisputePhoto(
  uri: string,
  fileName?: string,
): Promise<{ upload_id: string }> {
  return uploadRentalPhoto("dispute", uri, fileName || "dispute_photo.jpg");
}

export async function createPartnerRentalAsset(
  payload: CreateAssetRequest,
): Promise<PartnerRentalAsset> {
  const data = await callRentalApi<PartnerRentalAsset>(
    "POST",
    "/api/v1/partner/rentals/assets",
    {
      body: payload,
    },
  );
  return data;
}

export async function updatePartnerRentalAsset(
  assetId: string,
  payload: UpdateAssetRequest,
): Promise<PartnerRentalAsset> {
  const data = await callRentalApi<PartnerRentalAsset>(
    "PATCH",
    "/api/v1/partner/rentals/assets/{asset_id}",
    {
      params: { path: { asset_id: assetId } },
      body: payload,
    },
  );
  return data;
}

export async function submitPartnerRentalAsset(assetId: string): Promise<PartnerRentalAsset> {
  const data = await callRentalApi<PartnerRentalAsset>(
    "POST",
    "/api/v1/partner/rentals/assets/{asset_id}/{action}",
    {
      params: { path: { asset_id: assetId, action: "submit" } },
    },
  );
  return data;
}

export async function partnerRentalAssetAction(
  assetId: string,
  action: "submit" | "pause" | "resume",
): Promise<PartnerRentalAsset> {
  const data = await callRentalApi<PartnerRentalAsset>(
    "POST",
    "/api/v1/partner/rentals/assets/{asset_id}/{action}",
    {
      params: { path: { asset_id: assetId, action } },
    },
  );
  return data;
}

export async function deletePartnerRentalAsset(assetId: string): Promise<void> {
  await callRentalApi<void>("DELETE", "/api/v1/partner/rentals/assets/{asset_id}", {
    params: { path: { asset_id: assetId } },
  });
}

export async function deletePartnerRentalAssetMedia(
  assetId: string,
  mediaId: string,
): Promise<void> {
  await callRentalApi<void>(
    "DELETE",
    "/api/v1/partner/rentals/assets/{asset_id}/media/{media_id}",
    {
      params: { path: { asset_id: assetId, media_id: mediaId } },
    },
  );
}

export async function partnerRentalBookingAction(
  bookingId: string,
  action: "handover" | "return" | "release-deposit" | "dispute-deposit" | "cancel",
  payload?: PartnerBookingActionRequest,
): Promise<PartnerRentalBooking> {
  const data = await callRentalApi<PartnerRentalBooking>(
    "POST",
    "/api/v1/partner/rentals/bookings/{booking_id}/{action}",
    {
      params: { path: { booking_id: bookingId, action } },
      body: {
        pin: payload?.pin ?? "",
        reason: payload?.reason ?? "",
        consume_paise: payload?.consume_paise ?? 0,
        photo_ids: payload?.photo_ids ?? [],
      },
    },
  );
  return data;
}

export async function fetchRentalTaxonomy(): Promise<TaxonomySubcategory[]> {
  const data = await callRentalApi<TaxonomySubcategory[] | { results?: TaxonomySubcategory[] }>("GET", "/api/v1/rentals/taxonomy");
  if (Array.isArray(data)) return data;
  if (data && Array.isArray((data as { results?: TaxonomySubcategory[] }).results)) {
    return (data as { results: TaxonomySubcategory[] }).results;
  }
  return [];
}

export async function fetchPartnerPickupHours(): Promise<PickupHours> {
  const data = await callRentalApi<PickupHours>("GET", "/api/v1/partner/rentals/pickup-hours");
  return data;
}

export async function savePartnerPickupHours(
  days: PickupDayInput[],
  closedDates: string[],
): Promise<PickupHours> {
  const data = await callRentalApi<PickupHours>("PUT", "/api/v1/partner/rentals/pickup-hours", {
    body: { days, closed_dates: closedDates },
  });
  return data;
}

export async function partnerRentalTransportAction(
  bookingId: string,
  action: "quote" | "decline" | "out-for-delivery",
  body: { amount_paise?: number; trip?: TransportTrip; note?: string } = {},
): Promise<PartnerRentalBooking> {
  const data = await callRentalApi<PartnerRentalBooking>(
    "POST",
    "/api/v1/partner/rentals/bookings/{booking_id}/transport/{action}",
    {
      params: { path: { booking_id: bookingId, action } },
      body: {
        amount_paise: body.amount_paise ?? 0,
        trip: body.trip ?? "ONE_WAY",
        note: body.note ?? "",
      },
    },
  );
  return data;
}

export async function fetchTransportFeePercent(): Promise<number> {
  try {
    const data = await callRentalApi<{ transport_fee_percent?: number }>("GET", "/api/v1/rentals/platform-fee");
    return data?.transport_fee_percent ?? 0;
  } catch {
    return 0;
  }
}
