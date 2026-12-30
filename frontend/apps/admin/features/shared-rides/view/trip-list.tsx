"use client";

import { usePagedList } from "@vsolve/query";
import { Badge, EmptyState, LoadMore, Select, Spinner, formatMoney } from "@vsolve/ui";
import Link from "next/link";
import { useId, useState } from "react";

import { FilterGroup, Stacked, Table, Td, Th, Toolbar } from "@/features/rides/view/layout";
import { useLiveRefresh } from "@/features/rides/view/use-live-refresh";

import {
  DAY_FILTERS,
  RIDE_STATUS,
  TRIP_FILTERS,
  dayOf,
  dayText,
  many,
  timeText,
  type DayFilterKey,
  type TripFilterKey,
} from "../ops-model";
import { fetchTrips, sharedKeys, useSharedRoutes } from "../ops-queries";
import { LoadProblem, StatusBadge } from "./parts";

/** Operations › Rides › Shared trips: every trip a car owner posted. */
export function SharedTripList() {
  const [filterKey, setFilterKey] = useState<TripFilterKey>("now");
  const [dayKey, setDayKey] = useState<DayFilterKey>("all");
  const [route, setRoute] = useState("");
  const routeId = useId();
  const routes = useSharedRoutes();
  const filter = TRIP_FILTERS.find((one) => one.key === filterKey) ?? TRIP_FILTERS[0];
  const day = dayOf(dayKey);
  const list = usePagedList([...sharedKeys.trips, filter.key, day ?? "", route], (cursor) =>
    fetchTrips({ status: filter.status, leaving_on: day, route: route || undefined }, cursor),
  );
  useLiveRefresh(list.refetch, filterKey === "now" || filterKey === "live");

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <FilterGroup label="Status" options={TRIP_FILTERS} value={filterKey} onChange={setFilterKey} />
        <FilterGroup label="Leaving" options={DAY_FILTERS} value={dayKey} onChange={setDayKey} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={routeId} className="text-xs font-medium text-text-secondary">
            Route
          </label>
          <Select id={routeId} value={route} onChange={(event) => setRoute(event.target.value)}>
            <option value="">All routes</option>
            {(routes.data ?? []).map((one) => (
              <option key={one.id} value={one.id}>
                {one.stops[0]?.town} – {one.stops.at(-1)?.town}
              </option>
            ))}
          </Select>
        </div>
      </Toolbar>

      {list.isLoading ? (
        <Spinner />
      ) : list.error ? (
        <LoadProblem what="shared trips" error={list.error} onRetry={list.refetch} />
      ) : list.items.length === 0 ? (
        <EmptyState title="No shared trips here" description="Change the filters to see other trips." />
      ) : (
        <Table
          head={
            <>
              <Th>Trip</Th>
              <Th>Status</Th>
              <Th>Leaves</Th>
              <Th>Driver</Th>
              <Th>Seats booked</Th>
              <Th numeric>Driver earns</Th>
            </>
          }
        >
          {list.items.map((trip) => (
            <tr key={trip.id} className="relative hover:bg-surface-sunken">
              <Td>
                <Stacked
                  main={
                    <Link
                      href={`/operations/rides/shared/${trip.id}`}
                      className="font-semibold text-text-link after:absolute after:inset-0 hover:underline"
                    >
                      {trip.from_town} → {trip.to_town}
                    </Link>
                  }
                  sub={trip.stops_between ? `${trip.code} · ${many(trip.stops_between, "stop")}` : trip.code}
                />
              </Td>
              <Td>
                <div className="flex flex-wrap gap-1.5">
                  <StatusBadge shown={RIDE_STATUS[trip.status]} />
                  {trip.women_only ? <Badge tone="info">Women only</Badge> : null}
                </div>
              </Td>
              <Td className="whitespace-nowrap">
                <Stacked main={dayText(trip.departs_at)} sub={timeText(trip.departs_at)} />
              </Td>
              <Td>
                <Stacked main={trip.driver_name} sub={trip.car_name} />
              </Td>
              <Td>
                <Stacked main={`${trip.seats_booked} of ${trip.seats_offered}`} sub={many(trip.bookings, "booking")} />
              </Td>
              <Td numeric>{trip.driver_earns_paise ? formatMoney(trip.driver_earns_paise) : "—"}</Td>
            </tr>
          ))}
        </Table>
      )}
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more trips" />
    </div>
  );
}
