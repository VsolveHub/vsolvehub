import type { Schemas } from "@vsolve/api-client";
import { create } from "zustand";

import type { DriverRide } from "./api";

export interface DraftPlace {
  town: string;
  meeting_point: string;
  latitude: number;
  longitude: number;
}

export interface DraftStop extends DraftPlace {
  id?: string | null;
  use: Schemas["SharedStopUseEnum"];
  /** Null until the driver changes the suggested one. */
  price_paise: number | null;
}

export interface RideDraft {
  /** The ride being changed; null while posting a new one. */
  rideId: string | null;
  start: DraftStop | null;
  end: DraftStop | null;
  stops: DraftStop[];
  departsAt: number | null;
  /** Of the ride being changed: stops with a booking, the most seats taken on any part, any booking. */
  lockedStopIds: readonly string[];
  takenSeats: number;
  booked: boolean;
  seats: number;
  note: string;
  instant: boolean;
  women_only: boolean;
  smoking: boolean;
  large_bags: boolean;
  pets: boolean;
}

const fresh = (): RideDraft => ({
  rideId: null,
  start: null,
  end: null,
  stops: [],
  departsAt: null,
  lockedStopIds: [],
  takenSeats: 0,
  booked: false,
  seats: 1,
  note: "",
  instant: true,
  women_only: false,
  smoking: false,
  large_bags: true,
  pets: false,
});

export const useDraft = create<RideDraft>(() => fresh());

export const setDraft = (change: Partial<RideDraft>) => useDraft.setState(change);

export const newStop = (place: DraftPlace): DraftStop => ({ ...place, use: "BOTH", price_paise: null });

export const clearDraft = () => useDraft.setState(fresh());

/** A ride already posted, to change it, or turned round for the journey back. */
export function loadRide(ride: DriverRide, turned = false): void {
  const stops: DraftStop[] = ride.stops.map((stop) => ({
    id: turned ? null : stop.id,
    town: stop.town,
    meeting_point: stop.meeting_point,
    latitude: stop.latitude,
    longitude: stop.longitude,
    use: stop.use,
    price_paise: turned ? null : stop.price_paise,
  }));
  if (turned) stops.reverse();
  useDraft.setState({
    ...fresh(),
    rideId: turned ? null : ride.id,
    start: stops[0] ?? null,
    end: stops[stops.length - 1] ?? null,
    stops: stops.slice(1, -1),
    departsAt: turned ? null : Date.parse(ride.departs_at),
    lockedStopIds: turned ? [] : ride.locked_stop_ids,
    takenSeats: turned ? 0 : Math.max(0, ...ride.sections.map((section) => ride.seats_offered - section.seats_left)),
    booked: turned ? false : ride.is_booked,
    seats: ride.seats_offered,
    note: turned ? "" : ride.meeting_note,
    instant: ride.instant,
    women_only: ride.women_only,
    smoking: ride.smoking,
    large_bags: ride.large_bags,
    pets: ride.pets,
  });
}

/** The same journey as a ride already posted, as a new one: only the day and time are left to pick. */
export function copyRide(ride: DriverRide): void {
  loadRide(ride);
  const { start, end, stops } = useDraft.getState();
  const fresh = (stop: DraftStop | null) => (stop ? { ...stop, id: null } : null);
  useDraft.setState({
    rideId: null,
    departsAt: null,
    lockedStopIds: [],
    takenSeats: 0,
    booked: false,
    start: fresh(start),
    end: fresh(end),
    stops: stops.map((stop) => fresh(stop)!),
  });
}

/** The road the other way: the ends change places and the stops run backwards, priced afresh. */
export function swapEnds(): void {
  const { start, end, stops } = useDraft.getState();
  const unpriced = (stop: DraftStop) => ({ ...stop, price_paise: null });
  useDraft.setState({
    start: end ? unpriced(end) : null,
    end: start ? unpriced(start) : null,
    stops: stops.map(unpriced).reverse(),
  });
}

const sent = (stop: DraftStop) => ({
  id: stop.id ?? null,
  town: stop.town,
  meeting_point: stop.meeting_point,
  latitude: stop.latitude,
  longitude: stop.longitude,
  use: stop.use,
  price_paise: stop.price_paise,
});

/** What the server is asked to price or publish; null until both ends and a time are set. */
export function journeyOf(draft: RideDraft): Schemas["SharedJourneyPlanRequest"] | null {
  if (!draft.start || !draft.end || draft.departsAt === null) return null;
  return {
    start: sent(draft.start),
    end: sent(draft.end),
    stops: draft.stops.map(sent),
    departs_at: new Date(draft.departsAt).toISOString(),
    ...(draft.rideId ? { ride_id: draft.rideId } : {}),
  };
}

export function rideOf(draft: RideDraft): Schemas["SharedRideWriteRequest"] | null {
  const journey = journeyOf(draft);
  if (!journey) return null;
  return {
    start: journey.start,
    end: journey.end,
    stops: journey.stops,
    departs_at: journey.departs_at,
    seats_offered: draft.seats,
    meeting_note: draft.note.trim(),
    instant: draft.instant,
    women_only: draft.women_only,
    smoking: draft.smoking,
    large_bags: draft.large_bags,
    pets: draft.pets,
  };
}
