import { getApiClient } from "@vsolve/mobile-core";
import { ErrorAnchor, ErrorScrollScope, ErrorState, Field, Skeleton, Text, Textarea, useScrollToError, useToast } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { bookingPath, momentOf, periodOf, stageOf, type VehicleRental } from "@vsolve/query/vehicle-booking";
import { useMyVehicleRental } from "@vsolve/query/vehicle-booking-api";
import {
  ITEM_NAMES,
  conditionView,
  fuelText,
  handoverOpensAt,
  isElectric,
  kilometres,
  type ConditionRecord,
  type ConditionView,
} from "@vsolve/query/vehicle-handover";
import { useConditionAnswer, useMyHandover, useTimeLeft } from "@vsolve/query/vehicle-handover-api";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { MainButton } from "@/features/pickup-drop";

import { AddConditionPhotos, ConditionPhotos } from "./condition-photos";
import { LinkButton, Note, Panel, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { FactRow, Outcome, VehicleLine } from "./rental-parts";

const TITLE = "Vehicle condition";

const BookedVehicle = ({ rental }: { rental: VehicleRental }) => (
  <Panel>
    <VehicleLine
      title={rental.vehicle.title}
      coverUrl={rental.vehicle.cover_url}
      specs={rental.vehicle}
      period={periodOf(rental)}
    />
  </Panel>
);

/** The record to answer. Remounted for each record, so nothing typed about an old one stays. */
function Check({ rental, record }: { rental: VehicleRental; record: ConditionRecord }) {
  const router = useRouter();
  const errorScroll = useScrollToError();
  const { photos, sending, add, refuse, answer } = useConditionAnswer(getApiClient(), rental.id, record.id);
  const [reporting, setReporting] = useState(false);
  const [difference, setDifference] = useState("");
  const [tried, setTried] = useState(false);
  const missing = tried && difference.trim() === "";

  const send = () => {
    if (!reporting) {
      answer.mutate(
        { matches: true, difference: "" },
        { onSuccess: () => router.dismissTo(bookingPath(rental.id) as never) },
      );
      return;
    }
    setTried(true);
    if (difference.trim() === "") errorScroll.showFirstError();
    else answer.mutate({ matches: false, difference });
  };

  return (
    <Frame
      title={TITLE}
      backTo={bookingPath(rental.id)}
      errorScroll={errorScroll}
      footer={
        <>
          <MainButton disabled={sending} loading={answer.isPending} loadingLabel="Sending" onPress={send}>
            {reporting ? "Send to partner" : "Everything matches"}
          </MainButton>
          <LinkButton
            label={reporting ? "Go back" : "Report a difference"}
            onPress={() => {
              if (answer.isPending) return;
              setReporting(!reporting);
              setTried(false);
            }}
          />
        </>
      }
    >
      <ErrorScrollScope scroll={errorScroll}>
        <View>
          <Text accessibilityRole="header" className="text-2xl font-extrabold text-text">
            Check before you drive
          </Text>
          <Text className="mt-1 text-sm text-text-secondary">
            {`Photos from ${rental.partner_name} · ${momentOf(record.recorded_at)}`}
          </Text>
        </View>
        {record.revision > 1 ? <Note>The partner updated this record. Check it again.</Note> : null}
        <Panel>
          <ConditionPhotos photos={record.photos} />
          <Rule />
          <FactRow label="Odometer" value={kilometres(record.odometer_km)} />
          <FactRow
            label={isElectric(rental.vehicle) ? "Battery" : "Fuel"}
            value={fuelText(record.fuel_percent, rental.vehicle)}
          />
          <FactRow label="Existing marks" value={record.marks || "None"} />
          <FactRow label="You receive" value={record.items.map((item) => ITEM_NAMES[item]).join(", ") || "Nothing listed"} />
        </Panel>
        {reporting ? (
          <ErrorAnchor>
            <Field
              label="What is different?"
              showOptional={false}
              error={missing ? "Describe the mark or reading." : undefined}
            >
              <Textarea
                value={difference}
                placeholder="Describe the mark or reading"
                maxLength={480}
                onChangeText={setDifference}
              />
            </Field>
          </ErrorAnchor>
        ) : null}
        <Panel>
          <AddConditionPhotos photos={photos} add={add} refuse={refuse} />
        </Panel>
        {answer.isError ? <Note tone="danger">{friendlyErrorMessage(answer.error)}</Note> : null}
      </ErrorScrollScope>
    </Frame>
  );
}

type Answered = Exclude<ConditionView, "check">;

function outcomeOf(view: Answered, rental: VehicleRental): Parameters<typeof Outcome>[0] {
  const partner = rental.partner_name;
  switch (view) {
    case "early":
      return {
        icon: "clock",
        tone: "info",
        title: "Not time yet",
        detail: `You can check the vehicle from ${momentOf(handoverOpensAt(rental.starts_at))}.`,
      };
    case "hold":
      return {
        icon: "alert",
        tone: "warn",
        title: "Licence check on hold",
        detail: "Support is resolving it with the partner.",
      };
    case "waiting":
      return {
        icon: "clock",
        tone: "info",
        title: `Waiting for ${partner}`,
        detail: "They check your licence, then send you the vehicle’s photos and readings.",
      };
    case "sent":
      return {
        icon: "clock",
        tone: "info",
        title: "Difference reported",
        detail: `${partner} will update the record before handover.`,
      };
    case "confirmed":
      return { icon: "check", tone: "good", title: "Condition confirmed", detail: "Your collection code is ready." };
    case "onRent":
      return { icon: "key", tone: "good", title: "Your rental has started", detail: "Drive safely." };
  }
}

function Condition({ rental }: { rental: VehicleRental }) {
  const router = useRouter();
  const { notify } = useToast();
  const open = useTimeLeft(handoverOpensAt(rental.starts_at)) <= 0;
  const query = useMyHandover(getApiClient(), rental.id);
  const back = bookingPath(rental.id);
  if (!query.data) return <NotReady error={query.error} onRetry={() => void query.refetch()} backTo={back} />;

  const { condition } = query.data;
  const view = conditionView(query.data, open);
  if (view === "check" && condition) return <Check key={condition.id} rental={rental} record={condition} />;

  let action: ReactNode = (
    <MainButton onPress={() => router.dismissTo(back as never)}>
      {view === "confirmed" ? "Show collection code" : view === "onRent" ? "View active rental" : "View booking"}
    </MainButton>
  );
  if (view === "sent") {
    action = (
      <MainButton
        loading={query.isRefetching}
        loadingLabel="Checking"
        onPress={() =>
          void query.refetch().then(({ data }) => {
            if (data?.step === "DIFFERENT") notify("The partner has not updated the record yet.", "info");
          })
        }
      >
        Review updated record
      </MainButton>
    );
  }
  return (
    <Frame title={TITLE} backTo={back} footer={action}>
      <Outcome {...outcomeOf(view === "check" ? "waiting" : view, rental)} />
      {view === "sent" && condition ? <Note>{condition.difference}</Note> : null}
      <BookedVehicle rental={rental} />
    </Frame>
  );
}

function NotReady({ error, onRetry, backTo }: { error: unknown; onRetry: () => void; backTo: string }) {
  return (
    <Frame title={TITLE} backTo={backTo}>
      {error ? (
        <ErrorState
          title="Could not load the vehicle’s condition"
          message={friendlyErrorMessage(error)}
          actionLabel="Try again"
          onAction={onRetry}
        />
      ) : (
        <>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-52 w-full rounded-[20px]" />
        </>
      )}
    </Frame>
  );
}

/** C29. */
export function ConditionScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useMyVehicleRental(getApiClient(), id);
  if (!query.data) {
    return <NotReady error={query.error} onRetry={() => void query.refetch()} backTo={bookingPath(id)} />;
  }
  const stage = stageOf(query.data);
  if (stage === "confirmed" || stage === "outForDelivery" || stage === "onRent") {
    return <Condition rental={query.data} />;
  }
  return (
    <Frame
      title={TITLE}
      backTo={bookingPath(id)}
      footer={
        <MainButton onPress={() => router.dismissTo(bookingPath(id) as never)}>
          View booking
        </MainButton>
      }
    >
      <Outcome icon="alert" tone="warn" title="Nothing to check" detail="This booking has no handover waiting." />
      <BookedVehicle rental={query.data} />
    </Frame>
  );
}
