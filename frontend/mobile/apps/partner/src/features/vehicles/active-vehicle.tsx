import { getApiClient } from "@vsolve/mobile-core";
import { PALETTE, Text, cn, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { partnerMoment, type PartnerRental } from "@vsolve/query/partner-vehicle-booking";
import {
  fuelKey,
  isElectric,
  kilometres,
  rentalClock,
  type ClockState,
} from "@vsolve/query/vehicle-handover";
import { usePartnerHandover, useTimeLeft } from "@vsolve/query/vehicle-handover-api";
import { partnerReturnPath } from "@vsolve/query/vehicle-return";
import { usePartnerReturn } from "@vsolve/query/vehicle-return-api";
import { caseKey, openCases, partnerHelpPath, partnerLatePath } from "@vsolve/query/vehicle-road";
import { usePartnerRoad } from "@vsolve/query/vehicle-road-api";
import { useRouter } from "expo-router";
import { CalendarPlus, CircleAlert, Headset, Timer, TimerOff, Wrench } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { openSupportCall } from "@/features/support/contact";

import { BookedVehicle, CustomerRow } from "./booking-parts";
import { ExtensionRequest } from "./vehicle-road";
import {
  Action,
  AmountLine,
  Between,
  DarkPanel,
  InfoRow,
  Note,
  Panel,
  Rule,
  Tag,
  VehicleScreen,
} from "./vehicle-kit";

const CLOCK: Record<ClockState, { tone: "good" | "warn" | "bad"; time: string }> = {
  running: { tone: "good", time: "text-white" },
  soon: { tone: "warn", time: "text-signal-300" },
  late: { tone: "bad", time: "text-danger-line" },
};

function ClockCard({ endsAt }: { endsAt: string }) {
  const t = useT();
  const { locale } = useTranslator();
  const { state, time } = rentalClock(useTimeLeft(endsAt));
  const look = CLOCK[state];
  const word = t(state === "late" ? "vehicles.handover.clock.over" : "vehicles.handover.clock.left");
  return (
    <DarkPanel>
      <View className="gap-2">
        <Between>
          <Tag tone={look.tone} label={t(`vehicles.handover.clock.${state}`)} />
          <Timer size={21} strokeWidth={1.85} color={PALETTE.warm[0]} />
        </Between>
        <Text className={cn("text-4xl font-extrabold tabular-nums tracking-[-1.4px]", look.time)}>
          {time}
          <Text className={cn("text-sm font-semibold", look.time)}>{` ${word}`}</Text>
        </Text>
        <Text className="text-sm text-navy-100">
          {t("vehicles.handover.returnBy", { when: partnerMoment(endsAt, locale) })}
        </Text>
      </View>
    </DarkPanel>
  );
}

/** P27. The booking's own page while the vehicle is with the customer. */
export function ActiveVehicle({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const router = useRouter();
  const { locale } = useTranslator();
  const { data: back } = usePartnerReturn(getApiClient(), rental.id);
  const { data: handover } = usePartnerHandover(getApiClient(), rental.id);
  const record = handover?.condition;
  const { data: road } = usePartnerRoad(getApiClient(), rental.id);
  // An extension paid for moves the return time.
  const endsAt = road?.ends_at ?? rental.ends_at;
  const cases = road ? openCases(road) : [];
  const extension = road?.extension ?? null;
  const [asked, setAsked] = useState(false);
  const electric = isElectric(rental.vehicle);
  return (
    <VehicleScreen
      title={t("vehicles.handover.active")}
      footer={
        <Action
          label={t("vehicles.handover.inspect")}
          onPress={() => router.push(partnerReturnPath(rental.id) as never)}
        />
      }
    >
      {back?.return_reported_at && back.inspect_by ? (
        <Note tone="warning">
          {t("vehicles.return.reported", {
            name: rental.customer_name,
            when: partnerMoment(back.inspect_by, locale),
          })}
        </Note>
      ) : null}
      <ClockCard endsAt={endsAt} />
      {road && road.late.minutes > 0 ? (
        <Panel>
          <InfoRow
            icon={TimerOff}
            tone="bad"
            title={t("vehicles.road.late.row")}
            onPress={() => router.push(partnerLatePath(rental.id) as never)}
          />
        </Panel>
      ) : null}
      {cases.length > 0 ? (
        <Panel>
          {cases.map((report) => (
            <InfoRow
              key={report.id}
              icon={Wrench}
              tone="warn"
              title={t(caseKey(report.kind))}
              onPress={() => router.push(partnerHelpPath(rental.id) as never)}
            />
          ))}
        </Panel>
      ) : null}
      {extension?.status === "REQUESTED" ? (
        <Panel>
          <InfoRow
            icon={CalendarPlus}
            title={t("vehicles.road.extension.title")}
            detail={t("vehicles.road.extension.row", { name: rental.customer_name })}
            onPress={() => setAsked(true)}
          />
        </Panel>
      ) : null}
      {extension?.status === "APPROVED" ? <Note tone="success">{t("vehicles.road.extension.waiting")}</Note> : null}
      {extension ? (
        <ExtensionRequest
          rental={rental}
          extension={extension}
          open={asked && extension.status === "REQUESTED"}
          onClose={() => setAsked(false)}
        />
      ) : null}
      <Panel>
        <BookedVehicle rental={rental} />
        <Rule />
        <CustomerRow
          rental={rental}
          {...(rental.licence_added ? { detail: t("vehicles.booking.licence") } : {})}
        />
      </Panel>
      <Panel>
        {record ? (
          <>
            <AmountLine label={t("vehicles.handover.odometerAt")} value={kilometres(record.odometer_km)} />
            <AmountLine
              label={t(electric ? "vehicles.handover.batteryAt" : "vehicles.handover.fuelAt")}
              value={electric ? `${record.fuel_percent}%` : t(fuelKey(record.fuel_percent))}
            />
          </>
        ) : null}
        <AmountLine label={t("vehicles.booking.deposit")} value={formatMoney(rental.deposit_paise)} />
      </Panel>
      <Panel>
        <InfoRow
          icon={CircleAlert}
          title={t("vehicles.v3.reportProblem")}
          onPress={() => router.push(partnerHelpPath(rental.id) as never)}
        />
        <Rule />
        <InfoRow icon={Headset} title={t("vehicles.handover.support")} onPress={openSupportCall} />
      </Panel>
    </VehicleScreen>
  );
}
