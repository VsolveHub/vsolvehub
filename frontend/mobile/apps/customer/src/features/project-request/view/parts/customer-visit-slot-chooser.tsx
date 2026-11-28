// Ported from frontend/apps/customer/features/project-request/view/parts/customer-visit-slot-chooser.tsx
import { Button, EmptyState, ErrorState, Sheet, Skeleton, Text } from "@vsolve/mobile-ui";
import { CalendarClock, CheckCircle2 } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import { GridRows } from "@/features/booking/view/parts/grid-rows";

import {
  findCustomerVisitSlot,
  slotOverlapsAnotherSelection,
  type CustomerVisitSlotGridView,
} from "../../model/customer-visit-slots";

/**
 * One Customer-owned time per requested estimate.
 *
 * The times are the server's grid — never a list built on the phone — and each choice is posted
 * back as the grid's signed token before the request is sent. Matching offers each visit to
 * professionals at exactly this time; a visit without one is never offered.
 */
export interface CustomerVisitSlotChooserProps {
  planSize: number | null;
  grid: CustomerVisitSlotGridView | null;
  selectedStarts: readonly (string | null)[];
  onChange: (visitIndex: number, startsAt: string) => void;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  /** What to call each row, when the rows are not visits 1..N of a new request. */
  visitNumbers?: readonly number[];
  /** Times held by visits this picker is not editing — greyed out rather than refused later. */
  blockedStarts?: readonly string[];
  /** Overrides the wizard's heading when this is a re-pick rather than a first pick. */
  title?: string;
  description?: string;
}

/** `text-action-active`, `text-success-text`. */
const ACTION_ACTIVE = "#d65e00";
const SUCCESS_TEXT = "#0e7c3a";

export function CustomerVisitSlotChooser({
  planSize,
  grid,
  selectedStarts,
  onChange,
  isLoading,
  error,
  onRetry,
  visitNumbers,
  blockedStarts,
  title = "Choose each visit time",
  description = "The professional accepts your time or passes. They cannot move it.",
}: CustomerVisitSlotChooserProps) {
  const [openVisitIndex, setOpenVisitIndex] = useState<number | null>(null);
  const [draftStart, setDraftStart] = useState<string | null>(null);
  const [activeDay, setActiveDay] = useState<string | null>(null);

  if (planSize === null) return null;

  const visits = Array.from({ length: planSize }, (_, index) => index);
  const visitNumber = (index: number): number => visitNumbers?.[index] ?? index + 1;
  const chosenCount = visits.filter((index) => {
    const slot = findCustomerVisitSlot(grid, selectedStarts[index] ?? null);
    return slot?.isAvailable === true;
  }).length;
  const currentVisitIndex =
    openVisitIndex !== null && openVisitIndex < planSize ? openVisitIndex : null;

  function openPicker(visitIndex: number) {
    const selectedStart = selectedStarts[visitIndex] ?? null;
    const selectedDay = grid?.days.find((day) =>
      day.slots.some((slot) => slot.startsAt === selectedStart),
    );
    const firstOpenDay = grid?.days.find((day) => day.openCount > 0);
    setDraftStart(selectedStart);
    setActiveDay(selectedDay?.date ?? firstOpenDay?.date ?? grid?.days[0]?.date ?? null);
    setOpenVisitIndex(visitIndex);
  }

  function closePicker() {
    setOpenVisitIndex(null);
    setDraftStart(null);
  }

  return (
    <View className="rounded-card border border-line bg-surface p-4">
      <View className="flex-row items-start gap-3">
        <View className="size-10 shrink-0 items-center justify-center rounded-[11px] bg-action-surface">
          <CalendarClock size={20} color={ACTION_ACTIVE} />
        </View>
        <View className="min-w-0 flex-1">
          <Text accessibilityRole="header" className="text-base font-extrabold text-text">
            {title}
          </Text>
          <Text className="mt-0.5 text-sm leading-5 text-text-secondary">{description}</Text>
        </View>
      </View>

      <View className="mt-4">
        {isLoading ? (
          <View className="gap-2" accessibilityLabel="Loading available visit times">
            {visits.map((index) => (
              <Skeleton key={index} className="h-14 w-full rounded-card" />
            ))}
          </View>
        ) : error !== null && error !== undefined ? (
          <ErrorState
            inline
            title="We could not load visit times"
            message="Nothing has been selected. Check your connection and try again."
            actionLabel="Try again"
            onAction={onRetry}
          />
        ) : grid === null || grid.openCount === 0 ? (
          <EmptyState
            compact
            title="No visit times are open right now"
            description="Try again shortly. Nothing has been sent or charged."
            action={
              <Button variant="outline" size="sm" onPress={onRetry}>
                Refresh times
              </Button>
            }
          />
        ) : (
          <View className="gap-2">
            {visits.map((visitIndex) => {
              const selected = findCustomerVisitSlot(grid, selectedStarts[visitIndex] ?? null);
              const complete = selected?.isAvailable === true;
              const day = grid.days.find((candidate) =>
                candidate.slots.some((slot) => slot.startsAt === selected?.startsAt),
              );
              return (
                <Pressable
                  key={visitIndex}
                  accessibilityRole="button"
                  accessibilityLabel={
                    complete
                      ? `Visit ${visitNumber(visitIndex)}. ${day?.label ?? ""}, ${selected.label}. Change time.`
                      : `Visit ${visitNumber(visitIndex)}. Choose a time.`
                  }
                  onPress={() => openPicker(visitIndex)}
                  className={`min-h-14 w-full flex-row items-center gap-3 rounded-card px-3 py-2 ${
                    complete
                      ? "border border-line bg-surface active:bg-surface-hover"
                      : "border-[1.5px] border-action bg-action-surface active:bg-signal-100"
                  }`}
                >
                  <View
                    className={`size-8 shrink-0 items-center justify-center rounded-[10px] ${
                      complete ? "bg-success-surface" : "bg-signal-100"
                    }`}
                  >
                    {complete ? (
                      <CheckCircle2 size={16} color={SUCCESS_TEXT} />
                    ) : (
                      <Text className="text-sm font-extrabold tabular-nums text-signal-700">
                        {visitNumber(visitIndex)}
                      </Text>
                    )}
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text className="text-[11px] font-semibold text-text-muted">
                      {`Visit ${visitNumber(visitIndex)}`}
                    </Text>
                    <Text
                      numberOfLines={1}
                      className={`text-sm font-semibold ${complete ? "text-text" : "text-warning-text"}`}
                    >
                      {complete
                        ? `${day?.label ?? ""} · ${selected.label}`
                        : selected === null
                          ? "Choose a time"
                          : "That time is no longer available"}
                    </Text>
                  </View>
                  <Text
                    className={`shrink-0 text-sm font-semibold ${
                      complete ? "text-text-link" : "text-warning-text"
                    }`}
                  >
                    {complete ? "Change" : "Choose"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {grid?.timezoneUnsupported === true ? (
        <Text className="mt-3 text-xs leading-4 text-warning-text">
          {`Your device cannot display the site timezone (${grid.timezone}); times use your device timezone.`}
        </Text>
      ) : null}

      {grid !== null && grid.openCount > 0 ? (
        <Text className="mt-3 text-sm font-bold text-text-secondary">
          {`${chosenCount} of ${planSize} visit ${planSize === 1 ? "time" : "times"} chosen`}
        </Text>
      ) : null}

      {currentVisitIndex !== null && grid !== null ? (
        <VisitTimeSheet
          visitIndex={currentVisitIndex}
          visitNumber={visitNumber(currentVisitIndex)}
          blockedStarts={blockedStarts}
          grid={grid}
          selectedStarts={selectedStarts}
          activeDay={activeDay}
          draftStart={draftStart}
          onActiveDay={(date) => {
            setActiveDay(date);
            const selectedDay = grid.days.find((day) =>
              day.slots.some((slot) => slot.startsAt === draftStart),
            );
            if (selectedDay?.date !== date) setDraftStart(null);
          }}
          onDraftStart={setDraftStart}
          onCancel={closePicker}
          onConfirm={() => {
            if (draftStart === null) return;
            onChange(currentVisitIndex, draftStart);
            closePicker();
          }}
        />
      ) : null}
    </View>
  );
}

function VisitTimeSheet({
  visitIndex,
  visitNumber,
  blockedStarts,
  grid,
  selectedStarts,
  activeDay,
  draftStart,
  onActiveDay,
  onDraftStart,
  onCancel,
  onConfirm,
}: {
  visitIndex: number;
  visitNumber: number;
  blockedStarts?: readonly string[];
  grid: CustomerVisitSlotGridView;
  selectedStarts: readonly (string | null)[];
  activeDay: string | null;
  draftStart: string | null;
  onActiveDay: (date: string) => void;
  onDraftStart: (startsAt: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { height: windowHeight } = useWindowDimensions();
  const day = grid.days.find((candidate) => candidate.date === activeDay) ?? null;
  const selected = findCustomerVisitSlot(grid, draftStart);
  const complete = selected?.isAvailable === true;
  const availableSlots = day === null ? [] : day.slots.filter((slot) => slot.isAvailable);

  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      title={`Choose Visit ${visitNumber}`}
      description="Pick a time you can be at the site. The professional accepts it or passes."
      footer={
        <View className="flex-row justify-end gap-2">
          <Button variant="ghost" onPress={onCancel}>
            Cancel
          </Button>
          <Button variant="secondary" disabled={!complete} onPress={onConfirm}>
            Use this time
          </Button>
        </View>
      }
    >
      {/* The sheet caps its own height and does not scroll; capping this list keeps the
          "Use this time" footer on screen when a grid has many days. */}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: Math.floor(windowHeight * 0.55) }}
      >
        <Text className="text-sm font-semibold text-text">Choose a day</Text>
        <View className="mt-2" accessibilityRole="radiogroup">
          <GridRows columns={3} gapClassName="gap-2">
            {grid.days.map((candidate) => {
              const checked = candidate.date === activeDay;
              const disabled = candidate.openCount === 0;
              return (
                <Pressable
                  key={candidate.date}
                  accessibilityRole="radio"
                  accessibilityLabel={candidate.spokenLabel}
                  accessibilityState={{ checked, disabled }}
                  disabled={disabled}
                  onPress={() => onActiveDay(candidate.date)}
                  className={`min-h-[68px] items-center justify-center rounded-card px-1 py-2 ${
                    disabled
                      ? "border border-line bg-surface-sunken opacity-60"
                      : checked
                        ? "border-2 border-action-secondary bg-selected-surface"
                        : "border border-line bg-surface active:bg-surface-hover"
                  }`}
                >
                  <Text className="text-sm font-bold text-text">{candidate.label}</Text>
                  <Text className="text-[11px] text-text-muted">{`${candidate.openCount} open`}</Text>
                </Pressable>
              );
            })}
          </GridRows>
        </View>

        {day === null ? (
          <Text className="mt-4 text-sm text-text-secondary">Choose a day to see visit times.</Text>
        ) : (
          <View className="mt-5">
            <Text className="text-sm font-semibold text-text">Choose a time</Text>
            {availableSlots.length === 0 ? (
              <Text className="mt-3 text-sm text-text-secondary">
                No visit times are available on this day.
              </Text>
            ) : (
              <View className="mt-2" accessibilityRole="radiogroup">
                <GridRows columns={2} gapClassName="gap-2">
                  {availableSlots.map((slot) => {
                    const overlapping = slotOverlapsAnotherSelection({
                      slot,
                      selectedStarts,
                      visitIndex,
                      grid,
                      blockedStarts,
                    });
                    const checked = slot.startsAt === draftStart;
                    // With the turnaround counted, most blocked slots are merely adjacent.
                    const helper = overlapping ? "Too close to another visit" : "Available";
                    return (
                      <Pressable
                        key={slot.token}
                        accessibilityRole="radio"
                        accessibilityLabel={`${slot.label}. ${helper}`}
                        accessibilityState={{ checked, disabled: overlapping }}
                        disabled={overlapping}
                        onPress={() => onDraftStart(slot.startsAt)}
                        className={`min-h-14 items-center justify-center rounded-card p-2 ${
                          overlapping
                            ? "border border-line bg-surface-sunken opacity-60"
                            : checked
                              ? "border-2 border-action-secondary bg-selected-surface"
                              : "border border-line bg-surface active:bg-surface-hover"
                        }`}
                      >
                        <Text className="text-sm font-bold tabular-nums text-text">{slot.label}</Text>
                        <Text className="mt-0.5 text-[11px] font-medium text-text-muted">
                          {helper}
                        </Text>
                      </Pressable>
                    );
                  })}
                </GridRows>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </Sheet>
  );
}
