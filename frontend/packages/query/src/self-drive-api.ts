import { request, type ApiClient } from "@vsolve/api-client";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import {
  newSearch,
  searchQuery,
  startsAt,
  type RentalTimes,
  type SearchPlace,
  type VehicleSearch,
} from "./self-drive";

/** Finding a self-drive vehicle, for the website and the app. Each app passes its own client. */

const PAGE = 20;

export const selfDriveKeys = {
  all: ["self-drive"] as const,
  search: (query: object) => [...selfDriveKeys.all, "search", query] as const,
  count: (query: object) => [...selfDriveKeys.all, "count", query] as const,
  vehicle: (id: string, times: RentalTimes, place: SearchPlace | null) =>
    [...selfDriveKeys.all, "vehicle", id, times, place] as const,
};

// The search, kept while the customer opens a vehicle and comes back. It is never stored: the next
// visit starts again from tomorrow.
let search: VehicleSearch | null = null;
const listeners = new Set<() => void>();

const readSearch = (): VehicleSearch => (search ??= newSearch());

export function updateSearch(change: Partial<VehicleSearch>): void {
  search = { ...readSearch(), ...change };
  listeners.forEach((listener) => listener());
}

/** For tests, and for signing out. */
export function resetSearch(): void {
  search = null;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useVehicleSearch = (): VehicleSearch =>
  useSyncExternalStore(subscribe, readSearch, readSearch);

/** The vehicles free for the chosen times, a page at a time. */
export function useVehicleResults(client: ApiClient, wanted: VehicleSearch) {
  const query = searchQuery(wanted);
  return useInfiniteQuery({
    queryKey: selfDriveKeys.search(query),
    queryFn: ({ pageParam }) =>
      request(() =>
        client.GET("/api/v1/rentals/vehicles", {
          params: { query: { ...query, limit: PAGE, offset: pageParam } },
        }),
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const shown = pages.reduce((sum, page) => sum + page.results.length, 0);
      return last.results.length > 0 && shown < last.count ? shown : undefined;
    },
    staleTime: 30_000,
  });
}

/** How many vehicles a set of filters would show, while they are being chosen. */
export function useVehicleCount(client: ApiClient, wanted: VehicleSearch, enabled: boolean) {
  const query = searchQuery(wanted);
  return useQuery({
    queryKey: selfDriveKeys.count(query),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/rentals/vehicles", { params: { query: { ...query, limit: 1 } } }),
      ),
    select: (page) => page.count,
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

/** One vehicle, with whether it is free for these times. Changing the times keeps it on screen. */
export function usePublicVehicle(
  client: ApiClient,
  id: string,
  times: RentalTimes,
  place: SearchPlace | null,
) {
  return useQuery({
    queryKey: selfDriveKeys.vehicle(id, times, place),
    queryFn: () =>
      request(() =>
        client.GET("/api/v1/rentals/vehicles/{vehicle_id}", {
          params: {
            path: { vehicle_id: id },
            query: {
              starts_at: startsAt(times),
              days: times.days,
              ...(place ? { lat: place.latitude, lng: place.longitude } : {}),
            },
          },
        }),
      ),
    staleTime: 30_000,
    placeholderData: (before) => (before?.id === id ? before : undefined),
  });
}
