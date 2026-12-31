// What the customer has chosen so far, kept while they move between the Outstation screens and
// forgotten when the app closes: names of passengers are never written to the phone.
import { create } from "zustand";

import {
  dayOf,
  newPassenger,
  returnLimits,
  samePlace,
  type PassengerDraft,
  type Place,
} from "./model";

export type TripMode = "shared" | "private";
export type RideSort = "earliest" | "price" | "rating" | "nearest";

export interface RideFilters {
  sort: RideSort;
  women_only: boolean;
  instant: boolean;
  large_bags: boolean;
  pets: boolean;
}

export const NO_FILTERS: RideFilters = {
  sort: "earliest",
  women_only: false,
  instant: false,
  large_bags: false,
  pets: false,
};

/** Passenger details for one ride, kept through sign-in and the ID check. */
export interface GroupDraft {
  rideId: string;
  people: PassengerDraft[];
  forSomeoneElse: boolean;
  phone: string;
}

interface OutstationState {
  mode: TripMode;
  from: Place | null;
  to: Place | null;
  /** The shared trip's day, in India. */
  day: string;
  seats: number;
  filters: RideFilters;
  group: GroupDraft | null;
  /** A private trip: stops on the way, when to leave (null for now), and the way back. */
  stops: Place[];
  leaveAt: number | null;
  roundTrip: boolean;
  returnAt: number | null;
  set: (change: Partial<Omit<OutstationState, "set">>) => void;
}

const fresh = () => ({
  mode: "shared" as TripMode,
  from: null,
  to: null,
  day: dayOf(Date.now() + 86_400_000),
  seats: 1,
  filters: NO_FILTERS,
  group: null,
  stops: [],
  leaveAt: null,
  roundTrip: false,
  returnAt: null,
});

export const useOutstation = create<OutstationState>((set) => ({ ...fresh(), set }));

export const resetOutstation = () => useOutstation.setState(fresh());

const read = () => useOutstation.getState();

export type PlaceSlot = "from" | "to" | "stop";

/** Puts a place where it was asked for. Returns why not, when it can't go there. */
export function choosePlace(slot: PlaceSlot, place: Place): string | null {
  const { from, to, stops, set } = read();
  if (slot === "stop") {
    const others = [from, ...stops, to].filter((other) => other !== null);
    if (others.some((other) => samePlace(other, place))) return "This place is already on your trip.";
    set({ stops: [...stops, place] });
    return null;
  }
  const other = slot === "from" ? to : from;
  if (other && samePlace(other, place)) return "Choose two different places.";
  set(slot === "from" ? { from: place } : { to: place });
  return null;
}

export function swapEnds(): void {
  const { from, to, stops, set } = read();
  set({ from: to, to: from, stops: [...stops].reverse() });
}

export function removeStop(index: number): void {
  read().set({ stops: read().stops.filter((_, at) => at !== index) });
}

/** A new leave time. A return that no longer fits is moved to the first time that does. */
export function setLeave(leaveAt: number | null): void {
  const { returnAt, set } = read();
  const limits = returnLimits(leaveAt ?? Date.now());
  const fits = returnAt !== null && returnAt >= limits.from && returnAt <= limits.to;
  set({ leaveAt, returnAt: fits ? returnAt : null });
}

/** The group for a ride: what was typed for it before, with as many people as seats. */
export function groupFor(rideId: string, seats: number, group: GroupDraft | null): GroupDraft {
  const kept = group?.rideId === rideId ? group : null;
  const people = Array.from({ length: seats }, (_, at) => kept?.people[at] ?? newPassenger());
  return { rideId, people, forSomeoneElse: kept?.forSomeoneElse ?? false, phone: kept?.phone ?? "" };
}
