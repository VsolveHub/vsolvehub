import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  addMonths,
  dayNumber,
  monthCells,
  monthOf,
  monthTitle,
  shortDay,
  type IsoDay,
} from "@vsolve/query/day-calendar";
import {
  BLOCK_REASONS,
  calendarDay,
  type BlockReason,
  type CalendarDay,
  type VehicleCalendar as Calendar,
} from "@vsolve/query/vehicle-listing";
import {
  useCalendarChange,
  usePartnerVehicles,
  useVehicleCalendar,
} from "@vsolve/query/vehicle-listing-api";
import { getApiClient } from "@vsolve/mobile-core";
import { Field, Text, cn, useT, useToast } from "@vsolve/mobile-ui";
import { useLocalSearchParams } from "expo-router";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { usePartnerLocale } from "@/i18n/locale-store";

import {
  Action,
  AmountLine,
  LoadingCards,
  Note,
  Panel,
  PanelTitle,
  PickBox,
  RoundButton,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
} from "./vehicle-kit";

const DAY_LOOK: Record<CalendarDay, { surface: string; ink: string }> = {
  past: { surface: "opacity-50", ink: "text-text-muted" },
  free: { surface: "active:bg-info-surface", ink: "text-text" },
  booked: { surface: "bg-navy-700", ink: "text-text-inverse" },
  blocked: { surface: "bg-warning-surface", ink: "text-warning-text" },
};

const LEGEND = [
  ["free", "border border-warm-400 bg-surface"],
  ["booked", "bg-navy-700"],
  ["blocked", "bg-signal-400"],
] as const;

function MonthView({
  calendar,
  selected,
  onDay,
}: {
  calendar: Calendar;
  selected: readonly IsoDay[];
  onDay: (day: IsoDay, state: CalendarDay) => void;
}) {
  const t = useT();
  const [locale] = usePartnerLocale();
  const [month, setMonth] = useState(() => monthOf(calendar.first_day));
  return (
    <Panel>
      <View className="flex-row items-center justify-between">
        {month > monthOf(calendar.first_day) ? (
          <RoundButton
            icon={ChevronLeft}
            label={t("vehicles.calendar.previous")}
            onPress={() => setMonth(addMonths(month, -1))}
          />
        ) : (
          <View className="size-11" />
        )}
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          className="min-w-0 shrink text-center text-lg font-extrabold tracking-[-0.6px] text-text"
        >
          {monthTitle(month, locale)}
        </Text>
        {month < monthOf(calendar.last_day) ? (
          <RoundButton
            icon={ChevronRight}
            label={t("vehicles.calendar.next")}
            onPress={() => setMonth(addMonths(month, 1))}
          />
        ) : (
          <View className="size-11" />
        )}
      </View>
      <View className="flex-row flex-wrap">
        {t("vehicles.calendar.weekdays")
          .split(" ")
          .map((name, index) => (
            <View key={`name-${index}`} style={{ width: `${100 / 7}%` }} className="items-center py-1">
              <Text className="text-xs font-semibold text-text-muted">{name}</Text>
            </View>
          ))}
        {monthCells(month).map((day, index) => {
          if (day === null) return <View key={index} style={{ width: `${100 / 7}%` }} />;
          const state = calendarDay(calendar, day);
          const chosen = selected.includes(day);
          return (
            <View key={index} style={{ width: `${100 / 7}%` }} className="p-px">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${shortDay(day, locale)}, ${t(`vehicles.calendar.day.${chosen ? "selected" : state}`)}`}
                accessibilityState={{ selected: chosen, disabled: state === "past" }}
                disabled={state === "past"}
                onPress={() => onDay(day, state)}
                className={cn(
                  "h-11 items-center justify-center rounded-xl",
                  DAY_LOOK[state].surface,
                  chosen && "border-2 border-navy-700 bg-info-surface",
                )}
              >
                <Text className={cn("text-sm font-bold", chosen ? "text-text-link" : DAY_LOOK[state].ink)}>{dayNumber(day)}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      <View className="flex-row flex-wrap justify-center gap-x-4 gap-y-1">
        {LEGEND.map(([state, dot]) => (
          <View key={state} className="flex-row items-center gap-1.5">
            <View className={cn("size-[9px] rounded-full", dot)} />
            <Text className="text-xs font-medium text-text-muted">{t(`vehicles.calendar.day.${state}`)}</Text>
          </View>
        ))}
      </View>
    </Panel>
  );
}

/** P20. The days one vehicle is booked, and keeping others free of rentals. */
export function VehicleCalendar() {
  const t = useT();
  const [locale] = usePartnerLocale();
  const { notify } = useToast();
  const { vehicle: wanted } = useLocalSearchParams<{ vehicle?: string }>();
  const vehicles = usePartnerVehicles(getApiClient());
  const [picked, setPicked] = useState(wanted);
  const vehicle = vehicles.data?.find((item) => item.id === picked) ?? vehicles.data?.[0] ?? null;
  const id = vehicle?.id ?? null;
  const calendar = useVehicleCalendar(getApiClient(), id);
  const change = useCalendarChange(getApiClient(), id);
  const [days, setDays] = useState<readonly IsoDay[]>([]);
  const [reason, setReason] = useState<BlockReason>("SERVICING");
  const [touchedBooked, setTouchedBooked] = useState(false);

  const failed = vehicles.isError ? vehicles : calendar.isError ? calendar : null;
  const title = t("vehicles.page.calendar");
  if (failed && !calendar.data) {
    return <VehicleFailed title={title} error={failed.error} onRetry={() => void failed.refetch()} />;
  }
  if (!vehicles.data) return <VehicleLoading title={title} />;
  if (!vehicle) {
    return (
      <VehicleScreen title={title}>
        <Note>{t("vehicles.calendar.empty")}</Note>
      </VehicleScreen>
    );
  }
  // The number tells two of the same model apart.
  const nameOf = (item: typeof vehicle) =>
    vehicles.data.filter((other) => other.title === item.title).length > 1
      ? `${item.title} · ${item.registration_number}`
      : item.title;

  const onDay = (day: IsoDay, state: CalendarDay) => {
    if (change.isPending) return;
    change.reset();
    setTouchedBooked(state === "booked");
    if (state === "free") {
      setDays((before) =>
        before.includes(day) ? before.filter((item) => item !== day) : [...before, day],
      );
    }
    if (state === "blocked") {
      change.mutate(
        { action: "free", days: [day], reason },
        {
          onSuccess: () =>
            notify(t("vehicles.calendar.freed", { date: shortDay(day, locale) }), "success"),
        },
      );
    }
  };

  return (
    <VehicleScreen
      title={title}
      footer={
        <Action
          label={t("vehicles.calendar.block")}
          disabled={days.length === 0}
          busy={change.isPending}
          onPress={() =>
            change.mutate(
              { action: "block", days: [...days], reason },
              {
                onSuccess: () => {
                  setDays([]);
                  notify(t("vehicles.calendar.blocked"), "success");
                },
              },
            )
          }
        />
      }
    >
      <Field label={t("vehicles.calendar.vehicle")} showOptional={false}>
        <PickBox
          value={vehicle.id}
          options={vehicles.data.map((item) => ({
            value: item.id,
            label: nameOf(item),
          }))}
          onChange={(event) => {
            setPicked(event.target.value);
            setDays([]);
            setTouchedBooked(false);
            change.reset();
          }}
        />
      </Field>
      {calendar.data ? (
        <>
          <MonthView key={vehicle.id} calendar={calendar.data} selected={days} onDay={onDay} />
          <Note tone={touchedBooked ? "warning" : "info"} alert={touchedBooked}>
            {t(touchedBooked ? "vehicles.calendar.booked" : "vehicles.calendar.hint")}
          </Note>
          {change.isError ? (
            <Note tone="danger" alert>
              {friendlyErrorMessage(change.error)}
            </Note>
          ) : null}
          <Field label={t("vehicles.calendar.reason")} showOptional={false}>
            <PickBox
              value={reason}
              options={BLOCK_REASONS.map((value) => ({
                value,
                label: t(`vehicles.calendar.reason.${value}`),
              }))}
              onChange={(event) => setReason(event.target.value as BlockReason)}
            />
          </Field>
          <Panel>
            <PanelTitle>{t("vehicles.calendar.list")}</PanelTitle>
            {calendar.data.blocks.length === 0 ? (
              <Text className="text-sm text-text-secondary">{t("vehicles.calendar.none")}</Text>
            ) : (
              calendar.data.blocks.map((block) => (
                <AmountLine
                  key={block.day}
                  label={shortDay(block.day, locale)}
                  value={t(`vehicles.calendar.reason.${block.reason}`)}
                />
              ))
            )}
          </Panel>
        </>
      ) : (
        <LoadingCards />
      )}
    </VehicleScreen>
  );
}
