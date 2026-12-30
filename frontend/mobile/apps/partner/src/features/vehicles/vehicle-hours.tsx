import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HALF_HOURS, clockLabel } from "@vsolve/query/day-calendar";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { isoFromTyped, typedDate } from "@vsolve/query/vehicle-listing";
import { Field, Text, useT, useToast } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Copy, Plus, X } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import type { PickupHours } from "@/features/rentals/model";
import { fetchPartnerPickupHours, savePartnerPickupHours } from "@/features/rentals/queries";
import {
  closedDateLabel,
  rowsFrom,
  rowsProblem,
  todayIso,
  withClosedDate,
  type DayRow,
} from "@/features/rentals/view/pickup-hours-card";
import { safeBack } from "@/features/session/safe-back";

import {
  Action,
  Between,
  Note,
  Panel,
  PanelTitle,
  PickBox,
  RoundButton,
  Small,
  SwitchRow,
  TextAction,
  TextBox,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
} from "./vehicle-kit";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
/** The same key as the pickup hours card, so both show a change at once. */
const HOURS_KEY = ["partner-rentals", "pickup-hours"];

/** P19. One schedule and one list of days off, for everything the partner rents out. */
export function VehicleHours() {
  const t = useT();
  const hours = useQuery({ queryKey: HOURS_KEY, queryFn: fetchPartnerPickupHours });
  if (hours.data) return <HoursForm hours={hours.data} />;
  const title = t("vehicles.page.hours");
  if (hours.isPending) return <VehicleLoading title={title} />;
  return (
    <VehicleFailed title={title} heading={title} error={hours.error} onRetry={() => void hours.refetch()} />
  );
}

function HoursForm({ hours }: { hours: PickupHours }) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [rows, setRows] = useState(() => rowsFrom(hours));
  const [daysOff, setDaysOff] = useState(() => hours.closed_dates);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const today = todayIso();
  const date = isoFromTyped(typed);
  const dateIsGood = date !== null && date >= today;
  const save = useMutation({
    mutationFn: () =>
      savePartnerPickupHours(
        rows
          .filter((row) => row.open)
          .map((row) => ({ weekday: row.weekday, opens_at: row.opensAt, closes_at: row.closesAt })),
        daysOff,
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(HOURS_KEY, saved);
      notify(t("rentals.hours.saved"), "success");
      safeBack(router);
    },
  });
  const change = (weekday: number, patch: Partial<DayRow>) => {
    setProblem(null);
    setRows((before) => before.map((row) => (row.weekday === weekday ? { ...row, ...patch } : row)));
  };
  const timeField = (row: DayRow, field: "opensAt" | "closesAt", label: string) => (
    <View className="flex-1">
      <Field label={t(label)} showOptional={false}>
        <PickBox
          value={row[field]}
          options={HALF_HOURS.map((time) => ({ value: time, label: clockLabel(time) }))}
          onChange={(event) => change(row.weekday, { [field]: event.target.value })}
        />
      </Field>
    </View>
  );
  const first = rows.find((row) => row.open);

  return (
    <VehicleScreen
      title={t("vehicles.page.hours")}
      footer={
        <Action
          label={t("rentals.hours.save")}
          busy={save.isPending}
          onPress={() => {
            const found = rowsProblem(rows, t);
            setProblem(found);
            if (!found) save.mutate();
          }}
        />
      }
    >
      <PanelTitle
        end={
          first ? (
            <TextAction
              icon={Copy}
              label={t("rentals.hours.copyToAll")}
              onPress={() => {
                setProblem(null);
                setRows((before) =>
                  before.map((row) => ({
                    ...row,
                    open: true,
                    opensAt: first.opensAt,
                    closesAt: first.closesAt,
                  })),
                );
              }}
            />
          ) : null
        }
      >
        {t("vehicles.hours.weekly")}
      </PanelTitle>
      <Panel>
        {rows.map((row, index) => (
          <View key={row.weekday} className={index === 0 ? "gap-2" : "gap-2 border-t border-warm-100 pt-2.5"}>
            <SwitchRow
              label={t(`rentals.day.${DAYS[index]}`)}
              on={row.open}
              onChange={(open) => change(row.weekday, { open })}
            />
            {row.open ? (
              <View className="flex-row gap-3">
                {timeField(row, "opensAt", "vehicles.hours.open")}
                {timeField(row, "closesAt", "vehicles.hours.close")}
              </View>
            ) : (
              <Small>{t("rentals.hours.closed")}</Small>
            )}
          </View>
        ))}
      </Panel>
      <Panel>
        <PanelTitle>{t("rentals.hours.daysOffTitle")}</PanelTitle>
        {daysOff.map((day) => (
          <Between key={day}>
            <Text className="min-w-0 shrink text-sm font-extrabold tracking-[-0.4px] text-text">
              {closedDateLabel(day)}
            </Text>
            <RoundButton
              icon={X}
              label={t("rentals.hours.removeDay", { date: closedDateLabel(day) })}
              onPress={() => setDaysOff((before) => before.filter((item) => item !== day))}
            />
          </Between>
        ))}
        <Field
          label={t("vehicles.hours.date")}
          showOptional={false}
          error={typed.length === 10 && !dateIsGood ? t("vehicles.paper.expiryInvalid") : undefined}
        >
          <TextBox
            keyboardType="number-pad"
            placeholder={t("vehicles.paper.expiryFormat")}
            maxLength={10}
            value={typed}
            onChangeText={(text) => setTyped(typedDate(text))}
          />
        </Field>
        <TextAction
          icon={Plus}
          label={t("rentals.hours.addDayOff")}
          disabled={!dateIsGood}
          onPress={() => {
            if (date) setDaysOff((before) => withClosedDate(before, date, today));
            setTyped("");
          }}
        />
      </Panel>
      {problem || save.isError ? (
        <Note tone="danger" alert>
          {problem ?? friendlyErrorMessage(save.error)}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}
