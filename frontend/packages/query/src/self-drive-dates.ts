import { useState } from "react";

import { addDays, addMonths, clockLabel, monthOf, shortDay, type IsoDay } from "./day-calendar";
import {
  MAX_DAYS_AHEAD,
  RANGE_TEXT,
  defaultTimes,
  indiaNow,
  problemText,
  rangeDays,
  rangeTaken,
  tapDay,
  timeSlots,
  timesProblem,
  type DayRange,
  type RangeProblem,
  type RentalTimes,
  type VehicleDiary,
} from "./self-drive";

/**
 * Choosing the rental dates (C12) and then the collection time (C13), for the website and the app.
 * `diary` is the vehicle's own, so its booked days and its partner's hours count; null on the
 * search page, where every vehicle has its own.
 */
export function useRentalDates(initial: RentalTimes, diary: VehicleDiary | null) {
  // Dates chosen yesterday may have passed by now.
  const [from] = useState(() => (timesProblem(initial) === "passed" ? defaultTimes() : initial));
  const [today] = useState(() => indiaNow().day);
  const [step, setStep] = useState<1 | 2>(1);
  const [range, setRange] = useState<DayRange>({
    start: from.day,
    end: addDays(from.day, from.days),
  });
  const [time, setTime] = useState(from.time);
  const [month, setMonth] = useState(() => monthOf(from.day));
  const [refused, setRefused] = useState<RangeProblem | null>(null);

  const days = rangeDays(range);
  const problem = refused ?? (rangeTaken(range, diary) ? "booked" : null);
  const parts = days === null ? [] : timeSlots(range.start, days, diary);
  const times: RentalTimes | null = days === null ? null : { day: range.start, time, days };
  const timeProblem = times && timesProblem(times, diary);
  const lastMonth = monthOf(addDays(today, MAX_DAYS_AHEAD));

  return {
    step,
    range,
    days,
    time,
    month,
    /** Shown under the calendar. */
    dateNote: problem
      ? { tone: "warning" as const, text: RANGE_TEXT[problem] }
      : days === null
        ? { tone: "info" as const, text: "Select your return date." }
        : null,
    canChooseTime: days !== null && problem !== "booked",
    parts,
    /** The partner is closed all day on the collection day. */
    closed: days !== null && parts.length === 0,
    timeNote:
      times === null
        ? null
        : parts.length === 0
          ? { tone: "warning" as const, text: `Closed on ${shortDay(times.day)}. Choose a different day.` }
          : timeProblem
            ? { tone: "warning" as const, text: problemText(timeProblem, times) }
            : {
                tone: "info" as const,
                text: `Return by ${clockLabel(time)} on ${shortDay(range.end as IsoDay)}.`,
              },
    /** What to search or book for, once nothing is wrong with it. */
    chosen: times && !timeProblem && parts.length > 0 ? times : null,
    canGoBack: month > monthOf(today),
    canGoOn: month < lastMonth,
    turnMonth: (by: 1 | -1) => setMonth(addMonths(month, by)),
    tap: (day: IsoDay) => {
      const next = tapDay(range, day);
      setRange(next.range);
      setRefused(next.problem);
    },
    /** 1, 2 or 3 days from the chosen start; null to pick the return day by hand. */
    setDays: (count: number | null) => {
      setRefused(null);
      setRange({ start: range.start, end: count === null ? null : addDays(range.start, count) });
    },
    setTime,
    toTimes: () => setStep(2),
    toDates: () => setStep(1),
  };
}

export type RentalDates = ReturnType<typeof useRentalDates>;

/** One sheet at a time. `opened` is each sheet's key, so it always opens with today's choices. */
export function useSheets<Name extends string>() {
  const [state, setState] = useState<{ name: Name | null; opened: number }>({ name: null, opened: 0 });
  return {
    opened: state.opened,
    isOpen: (name: Name) => state.name === name,
    show: (name: Name) => setState((before) => ({ name, opened: before.opened + 1 })),
    close: () => setState((before) => ({ ...before, name: null })),
  };
}
