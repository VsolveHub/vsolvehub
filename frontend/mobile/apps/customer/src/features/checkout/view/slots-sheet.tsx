// Ported from frontend/apps/customer/features/checkout/view/slots-modal.tsx
// Accurately matches Image 2, Image 3, and Image 4 100%
import { Dialog, EmptyState, ErrorState, Spinner, Text } from "@vsolve/mobile-ui";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { noStartsMessage } from "@/features/booking/adapters/windows";

import { useCandidateStarts, type SchedulingGroup } from "../queries";
import { formatServiceDuration } from "./duration";

export interface SlotsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: readonly SchedulingGroup[];
  cartVersion?: number;
  addressId?: string;
  initialStarts?: Record<string, string>;
  onConfirm: (starts: Record<string, string>) => void;
}

// One shared empty default: a fresh `{}` per render would never equal `prevInitial` below, and
// the render-time sync would set state on every render, forever.
const NO_STARTS: Record<string, string> = {};

export function SlotsSheet({
  open,
  onOpenChange,
  groups,
  cartVersion = 0,
  addressId = "",
  initialStarts = NO_STARTS,
  onConfirm,
}: SlotsSheetProps) {
  const { height: windowHeight } = useWindowDimensions();

  // Selected starts map: group.key -> startsAt (ISO string)
  const [chosen, setChosen] = useState<Record<string, string>>(initialStarts);

  // When null, renders the group list (Image 2 & 4). When string, renders slot picker for that group (Image 3).
  const [editingKey, setEditingKey] = useState<string | null>(null);

  // Synchronize when opened
  const [prevOpen, setPrevOpen] = useState(open);
  const [prevInitial, setPrevInitial] = useState(initialStarts);
  if (open !== prevOpen || initialStarts !== prevInitial) {
    setPrevOpen(open);
    setPrevInitial(initialStarts);
    if (open) {
      setChosen(initialStarts);
      setEditingKey(null);
    }
  }

  const editingGroup = useMemo(
    () => groups.find((g) => g.key === editingKey) ?? null,
    [groups, editingKey]
  );

  const isComplete = groups.length > 0 && groups.every((g) => Boolean(chosen[g.key]));

  // Active day index for Image 3 date chips
  const [activeDayIndex, setActiveDayIndex] = useState(0);

  // Fetch candidate starts for the currently edited group if address and cartVersion are available
  const startsQuery = useCandidateStarts(
    editingGroup && addressId && cartVersion && editingGroup.key
      ? { cartVersion, addressId, groupKey: editingGroup.key }
      : null
  );
  const windows = startsQuery.data;

  // Only the days and times the server offers, as on the web. A query that is not running (no
  // address yet) is not "loading": TanStack keeps a disabled query pending forever, which is
  // what left the picker spinning, so the spinner follows `isLoading` (pending AND fetching).
  const days = windows?.days?.filter((d) => d.hasAvailability) ?? [];
  const currentDay = days[activeDayIndex] ?? days[0];

  function editGroup(groupKey: string) {
    setActiveDayIndex(0);
    setEditingKey(groupKey);
  }

  function handleSelectSlot(groupKey: string, startsAt: string) {
    const next = { ...chosen, [groupKey]: startsAt };
    setChosen(next);
    // Return to the overview list view (Image 4)
    setEditingKey(null);
  }

  function handleConfirmAll() {
    onConfirm(chosen);
    onOpenChange(false);
  }

  const modalTitle = editingGroup
    ? `Select time for ${editingGroup.label}`
    : "Select service slots";

  const modalDescription = editingGroup
    ? undefined
    : "Services need different professionals, scheduled separately.";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onOpenChange(false);
        }
      }}
      title={modalTitle}
      description={modalDescription}
      className="w-full max-w-[460px] p-6 rounded-3xl bg-white"
      footer={
        editingGroup ? (
          /* Image 3 Footer: Divider line + Back button on the right */
          <View className="w-full">
            <View className="h-[1px] bg-warm-200 w-full mb-3" />
            <View className="w-full flex-row justify-end">
              <Pressable
                accessibilityRole="button"
                onPress={() => setEditingKey(null)}
                className="px-3 py-1.5 active:opacity-70"
              >
                <Text className="text-sm font-bold text-navy-900">Back</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          /* Image 2 & 4 Footer: Divider line + Confirm button on the right */
          <View className="w-full">
            <View className="h-[1px] bg-warm-200 w-full mb-4" />
            <View className="w-full flex-row justify-end">
              <Pressable
                accessibilityRole="button"
                disabled={!isComplete}
                onPress={handleConfirmAll}
                className={
                  isComplete
                    ? "rounded-xl bg-action px-7 py-3 items-center justify-center active:bg-action-active shadow-xs"
                    : "rounded-xl bg-surface-sunken px-7 py-3 items-center justify-center"
                }
              >
                <Text
                  className={
                    isComplete
                      ? "text-sm font-bold text-action-text"
                      : "text-sm font-bold text-text-muted"
                  }
                >
                  Confirm
                </Text>
              </Pressable>
            </View>
          </View>
        )
      }
    >
      <ScrollView
        style={{ maxHeight: Math.min(windowHeight * 0.65, 520) }}
        showsVerticalScrollIndicator={true}
        keyboardShouldPersistTaps="handled"
      >
        {editingGroup ? (
          /* =======================================================
             VIEW 2 (IMAGE 3): Select time for [Service]
             ======================================================= */
          startsQuery.isLoading ? (
            <View className="items-center justify-center py-12">
              <Spinner size="sm" />
              <Text className="mt-2 text-xs text-text-muted">Loading available start times…</Text>
            </View>
          ) : startsQuery.isError ? (
            <ErrorState
              title="We could not load start times"
              message="Nothing has been booked. This is a problem on our side — try again in a moment."
              actionLabel="Try again"
              onAction={() => void startsQuery.refetch()}
            />
          ) : days.length === 0 ? (
            <EmptyState
              title={noStartsMessage(windows?.days ?? []).title}
              description={noStartsMessage(windows?.days ?? []).description}
            />
          ) : (
            <View className="gap-5 pb-2">
              {/* Pick a day */}
              <View className="gap-2.5">
                <Text className="text-sm font-bold text-navy-900">Pick a day</Text>
                {/* 3-column grid matching Image 3 */}
                <View className="flex-row flex-wrap justify-between gap-y-2.5">
                  {days.slice(0, 7).map((day, idx) => {
                    const active = idx === activeDayIndex;
                    return (
                      <Pressable
                        key={day.date ?? String(idx)}
                        onPress={() => setActiveDayIndex(idx)}
                        style={{ width: "31.5%" }}
                        className={
                          active
                            ? "min-h-10 items-center justify-center rounded-xl bg-action border border-action px-1 py-1.5"
                            : "min-h-10 items-center justify-center rounded-xl border border-warm-300 bg-white px-1 py-1.5 active:bg-surface-sunken"
                        }
                      >
                        <Text
                          className={
                            active
                              ? "text-center text-xs font-bold text-navy-900"
                              : "text-center text-xs font-semibold text-navy-900"
                          }
                        >
                          {day.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Pick a start time on [Day] */}
              <View className="gap-2.5">
                <Text className="text-sm font-bold text-navy-900">
                  Pick a start time on {currentDay?.label}
                </Text>

                {(!currentDay || currentDay.windows.length === 0) ? (
                  <Text className="py-3 text-xs text-text-secondary">
                    No slots available on this date. Please pick another day.
                  </Text>
                ) : (
                  <View className="gap-2.5">
                    {currentDay.windows.map((window) => {
                      const isPicked = chosen[editingGroup.key] === window.startsAt;
                      const disabled = !window.isAvailable;
                      const durationStr =
                        window.durationLabel ||
                        formatAboutDuration(editingGroup.estimated_duration_minutes);

                      return (
                        <Pressable
                          key={window.id ?? window.startsAt}
                          disabled={disabled}
                          onPress={() => handleSelectSlot(editingGroup.key, window.startsAt)}
                          className={
                            isPicked
                              ? "flex-row items-center gap-3.5 rounded-xl border-2 border-action bg-action-surface p-4"
                              : disabled
                                ? "flex-row items-center gap-3.5 rounded-xl border border-line bg-canvas opacity-40 p-4"
                                : "flex-row items-center gap-3.5 rounded-xl border border-warm-300 bg-white p-4 active:bg-canvas"
                          }
                        >
                          {/* Radio Selection Circle */}
                          <View
                            className={
                              isPicked
                                ? "size-5 items-center justify-center rounded-full border-2 border-action"
                                : "size-5 items-center justify-center rounded-full border border-warm-400 bg-white"
                            }
                          >
                            {isPicked ? (
                              <View className="size-2.5 rounded-full bg-action" />
                            ) : null}
                          </View>

                          {/* Slot Title & Duration Subtitle */}
                          <View className="flex-1 min-w-0">
                            <Text className="text-sm font-bold text-navy-900">
                              {window.label}
                            </Text>
                            <Text className="mt-0.5 text-xs text-text-muted">
                              {durationStr}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          )
        ) : (
          /* =======================================================
             VIEW 1 (IMAGE 2 & IMAGE 4): Select Service Slots List
             ======================================================= */
          <View className="gap-3 pb-1">
            {groups.length === 0 ? (
              <View className="items-center justify-center py-8">
                <Text className="text-sm font-semibold text-navy-900">No services to schedule</Text>
                <Text className="mt-1 text-xs text-text-muted text-center">
                  Your cart is empty. Add services to pick arrival slots.
                </Text>
              </View>
            ) : (
              groups.map((group) => {
                const startsAt = chosen[group.key];
                const hasChosen = Boolean(startsAt);

                return (
                  <View
                    key={group.key}
                    className="flex-row items-center justify-between rounded-2xl border border-line bg-white p-4 shadow-2xs"
                  >
                    {/* Left Info: Name, duration, and green chosen slot timestamp */}
                    <View className="flex-1 min-w-0 pr-3">
                      <Text className="text-sm font-bold text-navy-900 leading-snug">
                        {group.label}
                      </Text>
                      <Text className="mt-0.5 text-xs text-text-muted">
                        Est. duration: {formatServiceDuration(group.estimated_duration_minutes)}
                      </Text>
                      {hasChosen ? (
                        <Text className="mt-1 text-xs font-semibold text-success-text">
                          ✓ {formatChosen(startsAt)}
                        </Text>
                      ) : null}
                    </View>

                    {/* Right Button: "Select slot" (Orange) or "Change slot" (Outline) */}
                    {hasChosen ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Change ${group.label}`}
                        onPress={() => editGroup(group.key)}
                        className="rounded-xl border border-line-strong/40 bg-white px-4 py-2 active:bg-surface-sunken"
                      >
                        <Text className="text-xs font-bold text-navy-900">Change slot</Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Select ${group.label}`}
                        onPress={() => editGroup(group.key)}
                        className="rounded-xl bg-action px-5 py-2.5 active:bg-action-active"
                      >
                        <Text className="text-xs font-bold text-action-text">Select slot</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })
            )}

            {/* Explanatory text before divider if slots are incomplete (Image 2) */}
            {!isComplete && groups.length > 0 ? (
              <View className="pt-2">
                <Text className="text-xs text-text-muted">
                  Pick a time for every visit to continue.
                </Text>
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>
    </Dialog>
  );
}

/**
 * Formats duration in "about 45 min" or "about 5 hrs" matching Image 3
 */
function formatAboutDuration(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `about ${rest} min`;
  if (rest === 0) return `about ${hours} hr${hours === 1 ? "" : "s"}`;
  return `about ${hours} hr ${rest} min`;
}

/**
 * Formats a chosen ISO start string to match Image 4: "✓ Mon, 2 Nov, 8:00 am"
 */
function formatChosen(startsAt: string): string {
  try {
    const d = new Date(startsAt);
    const weekday = d.toLocaleDateString("en-IN", { weekday: "short" });
    const day = d.getDate();
    const month = d.toLocaleDateString("en-IN", { month: "short" });
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? "pm" : "am";
    hours = hours % 12;
    hours = hours ? hours : 12;
    const minStr = minutes === 0 ? "00" : String(minutes).padStart(2, "0");
    return `${weekday}, ${day} ${month}, ${hours}:${minStr} ${ampm}`;
  } catch {
    return startsAt;
  }
}
