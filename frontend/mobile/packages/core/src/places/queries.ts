// Ported from frontend/apps/customer/features/addresses/queries.ts
import { request, type Schemas } from "@vsolve/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";

import { getApiClient } from "../api/client";

export type PlaceSuggestion = Schemas["PlaceSuggestion"];
export type PlacePrediction = Schemas["PlacePrediction"];
export type ResolvedLocation = Schemas["ReverseGeocodeResponse"];
export type ReverseGeocodeRequest = Schemas["ReverseGeocodeRequestRequest"];

/**
 * Turns a coordinate pair into address text.
 */
export function useReverseGeocode() {
  return useMutation({
    mutationFn: (input: ReverseGeocodeRequest) =>
      request(() => getApiClient().POST("/api/v1/geocoding/reverse/", { body: input })),
    retry: false,
  });
}

/**
 * Places matching what the person typed, for picking a pin.
 */
export function usePlaceSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["geocoding", "search", q.toLowerCase()],
    queryFn: () =>
      request(() => getApiClient().GET("/api/v1/geocoding/search/", { params: { query: { q } } })),
    enabled: q.length >= 3,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
}

/** Where suggestions are measured from. `radiusM` also prefers places that close; leave it out for all of India. */
export interface PlaceBias {
  latitude: number;
  longitude: number;
  radiusM?: number;
}

/**
 * Suggestions while typing a pickup or drop, each with its distance from the bias point.
 * `session` is made once per search and sent again with the chosen place, so Google bills it once.
 */
export function usePlaceAutocomplete(query: string, session: string, bias: PlaceBias | null) {
  const q = query.trim();
  // About 100 m cells, as on the server, so a few steps of walking do not search again.
  const cell = bias ? [bias.latitude.toFixed(3), bias.longitude.toFixed(3), bias.radiusM ?? 0] : null;
  return useQuery({
    queryKey: ["geocoding", "autocomplete", q.toLowerCase(), cell],
    queryFn: () =>
      request(() =>
        getApiClient().GET("/api/v1/geocoding/autocomplete/", {
          params: {
            query: {
              q,
              session,
              ...(bias ? { latitude: bias.latitude, longitude: bias.longitude } : {}),
              ...(bias?.radiusM ? { radius_m: bias.radiusM } : {}),
            },
          },
        }),
      ),
    enabled: q.length >= 3,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
}

/** The label and pin of the suggestion the person chose, in the same `session` as the typing. */
export function usePlaceDetails() {
  return useMutation({
    mutationFn: (input: { placeId: string; session: string }) =>
      request(() =>
        getApiClient().GET("/api/v1/geocoding/places/{place_id}/", {
          params: { path: { place_id: input.placeId }, query: { session: input.session } },
        }),
      ),
    retry: false,
  });
}
