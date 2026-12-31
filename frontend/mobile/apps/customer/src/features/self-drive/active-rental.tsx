import { getApiClient } from "@vsolve/mobile-core";
import { ErrorState, Skeleton, Text, cn } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { shortDay } from "@vsolve/query/day-calendar";
import { rupees } from "@vsolve/query/self-drive";
import { BOOKINGS_PATH, momentOf, type VehicleRental } from "@vsolve/query/vehicle-booking";
import {
  fuelText,
  isElectric,
  kilometres,
  paperName,
  rentalClock,
  type ClockState,
} from "@vsolve/query/vehicle-handover";
import { useMyHandover, useTimeLeft, useVehiclePapers } from "@vsolve/query/vehicle-handover-api";
import { CalendarPlus, CircleAlert, FileText, Headset, Navigation, Phone, type LucideIcon } from "lucide-react-native";
import { returnPath } from "@vsolve/query/vehicle-return";
import { extendPath, extensionLine, helpPath, isOpenExtension, latePath } from "@vsolve/query/vehicle-road";
import { useMyRoad } from "@vsolve/query/vehicle-road-api";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { DarkPanel, MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { IconDisk, Note, Panel, Row, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { FactRow, Tag, VehicleLine } from "./rental-parts";

const CLOCK: Record<ClockState, { tone: "good" | "warn" | "bad"; label: string; time: string }> = {
  running: { tone: "good", label: "On rent", time: "text-text-inverse" },
  soon: { tone: "warn", label: "On rent", time: "text-signal-300" },
  late: { tone: "bad", label: "Overdue", time: "text-signal-300" },
};

function ClockCard({ endsAt }: { endsAt: string }) {
  const { state, time } = rentalClock(useTimeLeft(endsAt));
  const look = CLOCK[state];
  return (
    <DarkPanel>
      <View className="gap-2 py-1">
        <Tag tone={look.tone} label={look.label} />
        <Text className={cn("text-4xl font-extrabold tabular-nums", look.time)}>
          {time}
          <Text className={cn("text-base font-bold", look.time)}>{state === "late" ? " late" : " left"}</Text>
        </Text>
        <Text className="text-sm text-navy-100">{`Return by ${momentOf(endsAt)}`}</Text>
      </View>
    </DarkPanel>
  );
}

function Quick({ icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-touch-lg flex-1 items-center gap-1.5 active:opacity-70"
    >
      <IconDisk icon={icon} />
      <Text className="text-center text-xs font-semibold text-text">{label}</Text>
    </Pressable>
  );
}

function PapersSheet({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const query = useVehiclePapers(getApiClient(), id, open);
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())} title="Vehicle papers">
      <View className="gap-3 pb-2">
        {query.data ? (
          query.data.length > 0 ? (
            query.data.map((paper) => {
              const { url } = paper;
              return (
                <Row
                  key={paper.kind}
                  icon={FileText}
                  title={paperName(paper.kind)}
                  detail={url ? `Valid until ${shortDay(paper.expires_on)} ${paper.expires_on.slice(0, 4)}` : "Can’t be opened right now. Try again in a minute."}
                  onPress={url ? () => void Linking.openURL(url) : undefined}
                />
              );
            })
          ) : (
            <Note tone="warning">The partner is updating these papers. Contact support if you need them now.</Note>
          )
        ) : query.isError ? (
          <ErrorState
            title="Could not load the papers"
            message={friendlyErrorMessage(query.error)}
            actionLabel="Try again"
            onAction={() => void query.refetch()}
          />
        ) : (
          <Skeleton className="h-28 w-full rounded-[20px]" />
        )}
      </View>
    </Sheet>
  );
}

/** C30. The booking's own page while the vehicle is with the customer. */
export function ActiveRental({ rental }: { rental: VehicleRental }) {
  const router = useRouter();
  const { data: road } = useMyRoad(getApiClient(), rental.id);
  const [papers, setPapers] = useState(false);
  const { data: handover } = useMyHandover(getApiClient(), rental.id);
  // An extension paid for moves the return time.
  const endsAt = road?.ends_at ?? rental.ends_at;
  const late = useTimeLeft(endsAt) < 0;
  const extension = road?.extension ?? null;
  const record = handover?.condition;
  const mapsUrl = rental.collection?.maps_url;
  const open = (url: string) => () => void Linking.openURL(url);
  return (
    <Frame
      title="Active rental"
      backTo={BOOKINGS_PATH}
      footer={
        <MainButton
          onPress={() => router.push((late ? latePath(rental.id) : returnPath(rental.id)) as never)}
        >
          Return vehicle
        </MainButton>
      }
    >
      <ClockCard endsAt={endsAt} />
      {late ? (
        <Panel>
          <Row
            icon={CircleAlert}
            title="View late fee"
            detail={road ? `${rupees(road.late.fee_paise)} so far` : "Return the vehicle as soon as you can."}
            onPress={() => router.push(latePath(rental.id) as never)}
          />
        </Panel>
      ) : null}
      {isOpenExtension(extension) ? <Note>{extensionLine(extension)}</Note> : null}
      <Panel>
        <VehicleLine
          title={rental.vehicle.title}
          coverUrl={rental.vehicle.cover_url}
          specs={rental.vehicle}
          period={handover?.registration_number}
        />
        <Rule />
        <View className="flex-row gap-1">
          <Quick icon={Phone} label="Call partner" onPress={open(`tel:${rental.partner_phone}`)} />
          {mapsUrl ? <Quick icon={Navigation} label="Directions" onPress={open(mapsUrl)} /> : null}
          <Quick
            icon={CalendarPlus}
            label="Extend"
            onPress={() => router.push(extendPath(rental.id) as never)}
          />
          <Quick
            icon={Headset}
            label="Get help"
            onPress={() => router.push(helpPath(rental.id) as never)}
          />
        </View>
      </Panel>
      <Panel>
        {handover ? (
          <FactRow
            label="Distance included"
            value={handover.km_included === null ? "Unlimited" : kilometres(handover.km_included)}
          />
        ) : null}
        {record ? (
          <>
            <FactRow label="Starting odometer" value={kilometres(record.odometer_km)} />
            <FactRow
              label={isElectric(rental.vehicle) ? "Battery at collection" : "Fuel at collection"}
              value={fuelText(record.fuel_percent, rental.vehicle)}
            />
          </>
        ) : null}
        <FactRow label="Deposit held" value={rupees(rental.deposit_paise)} />
        <Rule />
        <Row icon={FileText} title="Vehicle papers" detail="Registration & insurance" onPress={() => setPapers(true)} />
      </Panel>
      <PapersSheet id={rental.id} open={papers} onClose={() => setPapers(false)} />
    </Frame>
  );
}
