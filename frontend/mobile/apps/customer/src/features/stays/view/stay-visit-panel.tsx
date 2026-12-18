// Ported from frontend/apps/customer/features/stays/view/stay-visit-panel.tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import {
  Button,
  COLOR_TOKENS,
  Select,
  Text,
  Textarea,
  ErrorAnchor,
  useShowFirstError,
} from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { AlertCircle, CalendarClock, CheckCircle2 } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import {
  roomConfigurationName,
  unitPriceText,
  visitDayLabel,
  visitWindowLabel,
  type StayProperty,
} from "../model";
import { createStayVisit, fetchVisitSlots, type StayVisit } from "../queries";
import { StaySignInCard, useIsSignedIn } from "./stay-sign-in-card";

function visitRefusal(err: unknown): string {
  if (isApiRequestError(err)) {
    if (err.code === "duplicate_visit") return "You already have a visit here that day.";
    if (err.code === "slot_passed") return "That time has passed. Pick another slot.";
    if (err.code === "slot_unavailable") return "The owner no longer offers that time. Pick another.";
    if (err.code === "visit_date_blocked") return "The owner isn't taking visits that day.";
  }
  return describeError(err, "mutation").message;
}

const isSignInError = (error: unknown) => isApiRequestError(error) && error.status === 401;

/** Splits a list into rows of `size`, so a grid can be drawn without wrapping tricks. */
function inRows<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

/**
 * "Schedule a visit": the guest picks one of the owner's visiting slots in the next two weeks.
 *
 * Several guests may pick the same slot. The owner accepts or declines; the guest is notified
 * and, once accepted, sees the owner's number on the visit.
 */
export function StayVisitPanel({
  property,
  initialUnitId,
  initialLookId,
}: {
  property: StayProperty;
  /** The room chosen to start with (the one opened from search). */
  initialUnitId?: string;
  /** The look opened from search, sent with the visit while that room type stays chosen. */
  initialLookId?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const signedIn = useIsSignedIn();
  const slots = useQuery({
    queryKey: ["stay-visit-slots", property.id],
    queryFn: () => fetchVisitSlots(property.id),
  });
  const days = useMemo(() => slots.data ?? [], [slots.data]);

  const [day, setDay] = useState<string | null>(null);
  const [slotId, setSlotId] = useState<string | null>(null);
  const [unitId, setUnitId] = useState<string>(
    property.units.some((u) => u.id === initialUnitId) ? (initialUnitId ?? "") : "",
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const showFirstError = useShowFirstError();
  const [requested, setRequested] = useState<StayVisit | null>(null);

  const openDays = useMemo(() => new Set(days.map((row) => row.date)), [days]);
  // The first open day is chosen up front, so times show straight away.
  const activeDay = day ?? days[0]?.date ?? null;
  const chosenDay = days.find((row) => row.date === activeDay) ?? null;

  // Visiting times are open to everyone; requesting one needs an account.
  const mutation = useMutation({
    mutationFn: () =>
      createStayVisit({
        property_id: property.id,
        slot_id: slotId ?? "",
        visit_date: activeDay ?? "",
        unit_id: unitId || null,
        // The look opened from search, as long as the guest kept its room type.
        look_id: initialLookId && unitId && unitId === initialUnitId ? initialLookId : null,
        message,
      }),
    onSuccess: (visit) => {
      setRequested(visit);
      void queryClient.invalidateQueries({ queryKey: ["my-stay-visits"] });
    },
    // A 401 shows as the "session ended" card, not as a message.
    onError: (err: unknown) => {
      if (!isSignInError(err)) setError(visitRefusal(err));
    },
  });
  const sessionEnded = isSignInError(mutation.error);

  if (requested) {
    return (
      <View accessibilityRole="alert" className="gap-4">
        <View className="flex-row items-start gap-3 rounded-control border border-success-line bg-success-surface p-4">
          <CheckCircle2 size={20} color={COLOR_TOKENS.success} />
          <View className="flex-1">
            <Text className="text-sm font-bold text-success-text">Visit requested</Text>
            <Text className="mt-0.5 text-xs leading-relaxed text-success-text">
              {visitDayLabel(requested.visit_date)},{" "}
              {visitWindowLabel(requested.start_time, requested.end_time)}. The owner will confirm —
              you&apos;ll be notified, and you&apos;ll see their number once it&apos;s accepted.
            </Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="See my visits"
          onPress={() => router.push("/stays/mine" as never)}
          className="min-h-11 items-center justify-center"
        >
          <Text className="text-xs font-bold text-text-link">See my visits</Text>
        </Pressable>
      </View>
    );
  }

  if (slots.isLoading) {
    return <Text className="text-sm text-text-secondary">Loading visiting times…</Text>;
  }
  if (slots.error) {
    return <Text className="text-sm text-danger-text">{describeError(slots.error).message}</Text>;
  }
  if (days.length === 0) {
    return (
      <Text className="rounded-control border border-dashed border-line-strong bg-surface-sunken p-4 text-sm text-text-secondary">
        The owner has no visiting times in the next two weeks. Send an enquiry instead and they will
        call you.
      </Text>
    );
  }

  const handleSubmit = () => {
    setError(null);
    if (!activeDay || !slotId) {
      showFirstError();
      setError("Pick a day and a time.");
      return;
    }
    mutation.mutate();
  };

  const unitOptions = [
    { value: "", label: "Any room" },
    ...property.units.map((unit) => ({
      value: unit.id,
      label: `${roomConfigurationName(unit)} · ${unitPriceText(unit)}`,
    })),
  ];

  return (
    <View className="gap-5">
      <Text className="text-xs text-text-secondary">
        Pick a day and one of the owner&apos;s visiting times. The owner accepts or declines and
        you&apos;re notified either way.
      </Text>

      <ErrorAnchor active={Boolean(error) && !activeDay} className="gap-2">
        <View className="mb-1.5 flex-row items-center gap-1.5">
          <CalendarClock size={14} color={COLOR_TOKENS.textSecondary} />
          <Text className="text-xs font-bold text-text">Pick a day</Text>
        </View>
        <VisitCalendar
          openDays={openDays}
          value={activeDay}
          onChange={(value) => {
            setDay(value);
            setSlotId(null);
            setError(null);
          }}
        />
      </ErrorAnchor>

      {chosenDay ? (
        <ErrorAnchor active={Boolean(error) && !slotId} className="gap-2">
          <Text className="mb-1.5 text-xs font-bold text-text">
            Pick a time · <Text className="font-semibold text-text-secondary">{visitDayLabel(chosenDay.date)}</Text>
          </Text>
          <View className="gap-2">
            {inRows(chosenDay.slots, 2).map((row) => (
              <View key={row[0]!.id} className="flex-row gap-2">
                {row.map((slot) => {
                  const active = slotId === slot.id;
                  return (
                    <Pressable
                      key={slot.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        setSlotId(slot.id);
                        setError(null);
                      }}
                      className={`min-h-11 flex-1 items-center justify-center rounded-control border px-3 py-2.5 ${
                        active ? "border-action bg-action-surface" : "border-line bg-surface"
                      }`}
                    >
                      <Text className={`text-xs font-bold ${active ? "text-action" : "text-text"}`}>
                        {visitWindowLabel(slot.start_time, slot.end_time)}
                      </Text>
                    </Pressable>
                  );
                })}
                {row.length < 2 ? <View className="flex-1" /> : null}
              </View>
            ))}
          </View>
        </ErrorAnchor>
      ) : null}

      {property.units.length > 1 ? (
        <View className="relative z-20 gap-1.5">
          <Text className="text-xs font-bold text-text">Room you&apos;re interested in (optional)</Text>
          <Select
            presentation="dropdown"
            className="bg-surface-sunken px-3.5"
            textClassName="text-sm"
            value={unitId}
            placeholder="Any room"
            options={unitOptions}
            onChange={(event) => setUnitId(event.target.value)}
          />
        </View>
      ) : null}

      <View className="gap-1.5">
        <Text className="text-xs font-bold text-text">Message to the owner (optional)</Text>
        <Textarea
          accessibilityLabel="Message to the owner (optional)"
          value={message}
          onChangeText={setMessage}
          rows={2}
          maxLength={1000}
          placeholder="e.g. Coming with a friend."
          className="rounded-control border border-line bg-surface-sunken p-3 text-xs text-text"
        />
      </View>

      {error ? (
        <View
          accessibilityRole="alert"
          className="flex-row items-center gap-2 rounded-control border border-danger-line bg-danger-surface p-3"
        >
          <AlertCircle size={16} color={COLOR_TOKENS.danger} />
          <Text className="flex-1 text-xs font-medium text-danger-text">{error}</Text>
        </View>
      ) : null}

      {!signedIn || sessionEnded ? (
        <StaySignInCard
          title="Sign in to request a visit"
          message="The host confirms the time with you. Your chosen day stays here while you sign in."
          expired={sessionEnded && signedIn}
          onSignIn={() => mutation.reset()}
        />
      ) : (
        <Button
          className="w-full py-3"
          loading={mutation.isPending}
          loadingLabel="Requesting visit…"
          onPress={handleSubmit}
        >
          Request visit
        </Button>
      )}
    </View>
  );
}

function isoOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Two weeks as a small calendar: days the owner takes visits are tappable, the rest are greyed
 * out. Four days to a row, so nothing scrolls sideways.
 */
function VisitCalendar({
  openDays,
  value,
  onChange,
}: {
  openDays: Set<string>;
  value: string | null;
  onChange: (value: string) => void;
}) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const todayKey = isoOf(today);
  // Start on this week's Monday; show enough weeks to cover the next 14 days.
  const start = new Date(today);
  start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const cells = Array.from({ length: 21 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const last = new Date(today);
  last.setDate(today.getDate() + 14);
  const weeks = [0, 1, 2]
    .map((w) => cells.slice(w * 7, w * 7 + 7))
    .filter((week) => week.some((d) => d >= today && d <= last));
  const month = today.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <View className="rounded-control border border-line bg-surface p-3">
      <Text className="mb-2 text-xs font-bold text-text">{month}</Text>
      <View className="gap-2">
        {inRows(weeks.flat(), 4).map((row) => (
          <View key={isoOf(row[0]!)} className="flex-row gap-2">
            {row.map((d) => {
              const iso = isoOf(d);
              const open = openDays.has(iso);
              const selected = value === iso;
              const isToday = iso === todayKey;
              const newMonth = d.getDate() === 1;
              return (
                <Pressable
                  key={iso}
                  disabled={!open}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled: !open }}
                  accessibilityLabel={`${d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}${open ? "" : ", no visits"}`}
                  onPress={() => onChange(iso)}
                  className={`min-h-14 flex-1 items-center justify-center rounded-control ${
                    selected ? "bg-action" : isToday && !selected ? "border border-line-strong" : ""
                  }`}
                >
                  {newMonth ? (
                    <Text className="absolute -top-1 text-[9px] font-semibold uppercase text-text-secondary">
                      {d.toLocaleDateString("en-IN", { month: "short" })}
                    </Text>
                  ) : null}
                  <Text
                    className={`text-xs font-medium ${selected ? "text-action-text" : open ? "text-text" : "text-text-muted opacity-50"}`}
                  >
                    {d.toLocaleDateString("en-IN", { weekday: "short" })}
                  </Text>
                  <Text
                    className={`text-sm font-bold ${selected ? "text-action-text" : open ? "text-text" : "text-text-muted opacity-50"}`}
                  >
                    {d.getDate()}
                  </Text>
                  {open && !selected ? <View className="absolute bottom-1 size-1 rounded-full bg-action" /> : null}
                </Pressable>
              );
            })}
            {row.length < 4 ? Array.from({ length: 4 - row.length }, (_, i) => <View key={`pad-${i}`} className="flex-1" />) : null}
          </View>
        ))}
      </View>
      <View className="mt-2 flex-row items-center gap-1.5">
        <View className="size-1.5 rounded-full bg-action" />
        <Text className="text-[11px] text-text-secondary">Owner takes visits that day</Text>
      </View>
    </View>
  );
}
