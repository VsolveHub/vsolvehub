// Ported from frontend/apps/customer/features/checkout/view/slots-modal.tsx
import { Button, Dialog, ErrorState, Spinner, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { PreferredStartPicker } from "@/features/booking/view/preferred-start-picker";

import { useCandidateStarts, type SchedulingGroup } from "../queries";
import { formatServiceDuration } from "./duration";

/**
 * One start time per visit, as the website's slots modal does it.
 *
 * - **One visit:** the sheet opens straight on that visit's times, and picking one confirms it.
 *   Back closes the sheet: there is no list to go back to.
 * - **Several visits:** a row each (Select slot / Change slot), and Confirm once every visit has a
 *   time. Django refuses a plan set without a start for every group, so Confirm mirrors that.
 *
 * The times are the shared `PreferredStartPicker` (the reschedule sheet uses it too), so only
 * bookable times are offered: full, past or out-of-hours times are left out, never greyed out.
 * The rows are Django's scheduling groups verbatim, and the selection is keyed by `group.key`,
 * never by position, so a refetch that reorders the groups cannot move a chosen time.
 */

export interface SlotsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: readonly SchedulingGroup[];
  cartVersion?: number;
  addressId?: string;
  /** Chosen starts so far, so reopening shows what is already picked. */
  initialStarts?: Record<string, string>;
  onConfirm: (starts: Record<string, string>) => void;
}

const NO_STARTS: Record<string, string> = {};

export function SlotsSheet(props: SlotsSheetProps) {
  // The draft lives in a body that exists only while the sheet is open, as on the web: reopening
  // starts from what the customer already has, with no state to keep in step with the props.
  if (!props.open) return null;
  return <SlotsSheetBody {...props} />;
}

function SlotsSheetBody({
  onOpenChange,
  groups,
  cartVersion = 0,
  addressId = "",
  initialStarts = NO_STARTS,
  onConfirm,
}: SlotsSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [chosen, setChosen] = useState<Record<string, string>>(initialStarts);
  const [editingKey, setEditingKey] = useState<string | null>(null);

  const isSingleVisit = groups.length === 1;
  const editing = isSingleVisit
    ? groups[0]
    : (groups.find((group) => group.key === editingKey) ?? null);
  const isComplete = groups.length > 0 && groups.every((group) => Boolean(chosen[group.key]));

  // Fetched only for the visit being edited; the query key carries the group key, so one visit's
  // grid is never served for another. A query that is not running (no address yet) is not
  // "loading": TanStack keeps a disabled query pending forever, so the spinner follows `isLoading`.
  const startsQuery = useCandidateStarts(
    editing && addressId && cartVersion ? { cartVersion, addressId, groupKey: editing.key } : null,
  );
  const windows = startsQuery.data;

  function confirm(starts: Record<string, string>) {
    onConfirm(starts);
    onOpenChange(false);
  }

  function choose(groupKey: string, startsAt: string) {
    const next = { ...chosen, [groupKey]: startsAt };
    setChosen(next);
    if (isSingleVisit) {
      confirm(next);
    } else {
      setEditingKey(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onOpenChange(false);
      }}
      title={editing ? `Select time for ${editing.label}` : "Select service slots"}
      description={
        editing
          ? undefined
          : groups.length > 1
            ? "Services need different professionals, scheduled separately."
            : undefined
      }
      footer={
        editing ? (
          <Button
            variant="ghost"
            onPress={() => (isSingleVisit ? onOpenChange(false) : setEditingKey(null))}
          >
            Back
          </Button>
        ) : (
          <Button disabled={!isComplete} onPress={() => confirm(chosen)}>
            Confirm
          </Button>
        )
      }
    >
      <ScrollView
        style={{ maxHeight: Math.min(windowHeight * 0.65, 520) }}
        keyboardShouldPersistTaps="handled"
      >
        {editing ? (
          startsQuery.isError ? (
            <ErrorState
              title="We could not load start times"
              message="Nothing has been booked. This is a problem on our side — try again in a moment."
              actionLabel="Try again"
              onAction={() => void startsQuery.refetch()}
            />
          ) : startsQuery.isLoading ? (
            <View
              accessibilityLabel="Loading available start times"
              className="items-center justify-center py-12"
            >
              <Spinner size="sm" />
              <Text className="mt-2 text-xs text-text-muted">Loading available start times…</Text>
            </View>
          ) : windows ? (
            <PreferredStartPicker
              windows={windows}
              selectedStart={chosen[editing.key] ?? null}
              onSelect={(startsAt) => choose(editing.key, startsAt)}
              footnote="This is when you would like us to start. We will show you exactly how it can be arranged, and what it costs, before anything is confirmed."
            />
          ) : null
        ) : (
          <View className="gap-3">
            {groups.map((group) => {
              const startsAt = chosen[group.key] ?? null;
              return (
                <View
                  key={group.key}
                  className="flex-row items-center justify-between gap-4 rounded-card border border-line p-3.5"
                >
                  <View className="min-w-0 flex-1">
                    <Text className="text-sm font-semibold leading-snug text-text">{group.label}</Text>
                    <Text className="mt-0.5 text-xs text-text-secondary">
                      Est. duration: {formatServiceDuration(group.estimated_duration_minutes)}
                    </Text>
                    {startsAt === null ? null : (
                      <Text className="mt-1 text-xs font-semibold text-success-text">
                        ✓ {formatChosen(startsAt)}
                      </Text>
                    )}
                  </View>
                  <Button
                    size="sm"
                    variant={startsAt === null ? "primary" : "outline"}
                    accessibilityLabel={
                      startsAt === null ? `Select ${group.label}` : `Change ${group.label}`
                    }
                    onPress={() => setEditingKey(group.key)}
                    className="min-w-[96px] shrink-0"
                  >
                    {startsAt === null ? "Select slot" : "Change slot"}
                  </Button>
                </View>
              );
            })}
          </View>
        )}

        {!editing && !isComplete ? (
          <Text accessibilityLiveRegion="polite" className="mt-4 text-sm text-text-secondary">
            Pick a time for every visit to continue.
          </Text>
        ) : null}
      </ScrollView>
    </Dialog>
  );
}

/**
 * The chosen instant, e.g. "Mon, 2 Nov, 8:00 am". Presentation only: the value sent to Django is
 * the untouched ISO string the server published.
 */
function formatChosen(startsAt: string): string {
  const d = new Date(startsAt);
  if (Number.isNaN(d.getTime())) return startsAt;
  const weekday = d.toLocaleDateString("en-IN", { weekday: "short" });
  const month = d.toLocaleDateString("en-IN", { month: "short" });
  const hours = d.getHours() % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const ampm = d.getHours() >= 12 ? "pm" : "am";
  return `${weekday}, ${d.getDate()} ${month}, ${hours}:${minutes} ${ampm}`;
}
