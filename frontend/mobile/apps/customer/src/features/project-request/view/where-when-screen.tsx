// Ported from frontend/apps/customer/features/project-request/view/where-when-screen.tsx
import { Text } from "@vsolve/mobile-ui";
import { Calendar, MapPin } from "lucide-react-native";
import type { ReactNode } from "react";
import { useState } from "react";
import { View } from "react-native";

import { FieldLabel, ScreenHeading } from "@/features/booking/view/mobile-screen";
import { DateSheet } from "@/features/booking/view/parts/date-sheet";
import { PickerRow, pickerRowIconColor } from "@/features/booking/view/parts/picker-row";
import { Segmented } from "@/features/booking/view/parts/segmented";
import type { RequirementQuestionView } from "@/features/requirement/adapters";

import { iconForOption } from "../model/option-icons";
import { AnsweredOptionalRow, OptionalRow } from "./parts/optional-row";
import { OptionTiles } from "./parts/option-tiles";

/**
 * Step 2 of 3 — Where and when. Address and dates only; the estimate count and visit slots live
 * on step 3.
 *
 * A deadline is an optional row, asked only of people who genuinely have one; flexibility is
 * separate from it. An event has one date (no flexibility, no deadline), and a visit-first (A5)
 * brief asks only when the pro should come.
 */

/** The flexibility bands, in days, as the wire wants them. */
export const FLEXIBILITY_OPTIONS = [
  { value: "0", label: "Exact" },
  { value: "7", label: "± a week" },
  { value: "30", label: "± a month" },
] as const;

export interface SetupAccessControl {
  question: RequirementQuestionView;
  value: string | null;
  onChange: (value: string) => void;
}

export interface WhereWhenScreenProps {
  /** The chosen site as one line, or null. */
  addressLine: string | null;
  onOpenAddress: () => void;
  /** Mounted by the caller so this screen owns no data. */
  addressPicker?: ReactNode;
  /** `YYYY-MM-DD`, or null. */
  requestedStart: string | null;
  onRequestedStart: (isoDate: string) => void;
  /** Days either side the customer can move. */
  flexibilityDays: number;
  onFlexibilityDays: (days: number) => void;
  /** The hard deadline, or null when they have none. */
  serviceBy: string | null;
  onServiceBy: (isoDate: string | null) => void;
  /** Event-shaped brief: venue + event date, no flexibility. */
  eventMode?: boolean;
  /** Visit-first (A5) brief: the date is when the pro should come. */
  visitFirst?: boolean;
  /** The setup-access question, when the catalogue publishes one for an event. */
  setupAccess?: SetupAccessControl | null;
}

/** The one line the visit-first screen says instead of asking more. */
export const VISIT_FIRST_REASSURANCE =
  "A pro visits, measures and quotes in writing. Nothing to fill.";

const DAY = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "long",
});

/** Built from local parts — `new Date(iso)` shifts the day west of UTC. */
function formatDay(isoDate: string | null): string | null {
  if (isoDate === null) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  return DAY.format(new Date(year, month - 1, day));
}

export function WhereWhenScreen({
  addressLine,
  onOpenAddress,
  addressPicker,
  requestedStart,
  onRequestedStart,
  flexibilityDays,
  onFlexibilityDays,
  serviceBy,
  onServiceBy,
  eventMode = false,
  visitFirst = false,
  setupAccess = null,
}: WhereWhenScreenProps) {
  const [startOpen, setStartOpen] = useState(false);
  const [deadlineOpen, setDeadlineOpen] = useState(false);
  // Either shape drops the flexibility band and the deadline row: an event happens on one date,
  // and a visit is booked for one.
  const singleDate = eventMode || visitFirst;

  return (
    <>
      <ScreenHeading title="Where and when" />

      <View>
        <PickerRow
          label={eventMode ? "The venue" : "The site"}
          value={addressLine}
          placeholder={eventMode ? "Choose where the event is" : "Choose where the work is"}
          onOpen={onOpenAddress}
          icon={<MapPin size={20} color={pickerRowIconColor(true)} />}
          trailing="word"
          emphasis
        />
        {eventMode ? (
          <Text className="mt-1.5 text-xs leading-5 text-text-muted">
            Venue not booked yet? Give your home address — the decorator plans with you first.
          </Text>
        ) : null}
      </View>

      <View>
        <PickerRow
          label={
            eventMode ? "Event date" : visitFirst ? "When should the pro come?" : "Ready to start"
          }
          value={formatDay(requestedStart)}
          placeholder={eventMode ? "Choose the date" : "Choose a date"}
          onOpen={() => setStartOpen(true)}
          icon={<Calendar size={20} color={pickerRowIconColor(false)} />}
          trailing="word"
        />
        {visitFirst && !eventMode ? (
          <Text className="mt-1.5 text-xs leading-5 text-text-muted">
            {VISIT_FIRST_REASSURANCE}
          </Text>
        ) : null}
      </View>

      {singleDate ? null : (
        <View>
          <FieldLabel>How firm is that date?</FieldLabel>
          <Segmented
            label="How firm is that date?"
            name="flexibility"
            options={[...FLEXIBILITY_OPTIONS]}
            value={String(flexibilityDays)}
            onChange={(next) => onFlexibilityDays(Number(next))}
          />
        </View>
      )}

      {eventMode && setupAccess !== null ? (
        <View>
          <FieldLabel>{setupAccess.question.label}</FieldLabel>
          <OptionTiles
            label={setupAccess.question.label}
            name={setupAccess.question.code}
            options={(setupAccess.question.options ?? []).map((option) => ({
              value: option.value,
              label: option.label,
              description: option.description,
              icon: iconForOption(option),
            }))}
            value={setupAccess.value}
            onChange={setupAccess.onChange}
          />
          {setupAccess.question.help !== undefined ? (
            <Text className="mt-1.5 text-xs leading-5 text-text-muted">
              {setupAccess.question.help}
            </Text>
          ) : null}
        </View>
      ) : null}

      {singleDate ? null : serviceBy === null ? (
        <OptionalRow
          title="Must finish by a date?"
          description="Optional. Vendors see it as a hard deadline."
          onAdd={() => setDeadlineOpen(true)}
        />
      ) : (
        <AnsweredOptionalRow
          title="Must finish by"
          value={formatDay(serviceBy) ?? serviceBy}
          onRemove={() => onServiceBy(null)}
        />
      )}

      <DateSheet
        open={startOpen}
        onOpenChange={setStartOpen}
        value={requestedStart}
        onSelect={onRequestedStart}
        // An event is booked well ahead and never for today.
        {...(eventMode ? { horizonDays: 180, earliestOffsetDays: 1 } : {})}
      />

      <DateSheet
        open={deadlineOpen}
        onOpenChange={setDeadlineOpen}
        value={serviceBy}
        onSelect={onServiceBy}
        // Further out than the start picker: a deadline is later than the day work begins.
        horizonDays={180}
      />

      {addressPicker}
    </>
  );
}
