// C34 to C39: one page that shows where the return stands.
import { getApiClient } from "@vsolve/mobile-core";
import { Button, ErrorState, PALETTE, Skeleton, Text, cn } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { rupees } from "@vsolve/query/self-drive";
import {
  BOOKINGS_PATH,
  bookingPath,
  momentOf,
  periodOf,
  type VehicleRental,
} from "@vsolve/query/vehicle-booking";
import { useMyVehicleRental } from "@vsolve/query/vehicle-booking-api";
import {
  refundStateText,
  returnChecklist,
  waitingCharges,
  type VehicleReturn,
} from "@vsolve/query/vehicle-return";
import { useMyAfter } from "@vsolve/query/vehicle-after-api";
import { ratePath } from "@vsolve/query/vehicle-after";
import { useMyReturn, usePayBalance, useReportReturn } from "@vsolve/query/vehicle-return-api";
import { useRouter } from "expo-router";
import { CalendarDays, Check, MapPin, Navigation } from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { talkToUsUrl } from "@/lib/support";
import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { AfterLinks } from "./after-screens";
import { LinkButton, Note, Panel, Row, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { useOpenPayment } from "./open-payment";
import { PinMap } from "./pin-map";
import { FactRow, Outcome, Progress, stepsAt, VehicleLine } from "./rental-parts";
import { Charges } from "./return-charges";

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

const help = (rental: VehicleRental) => () =>
  void Linking.openURL(talkToUsUrl(`Hi, I need help with my rental #${rental.reference}.`));

function Item({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={() => onChange(!on)}
      className="min-h-touch flex-row items-center gap-3 active:opacity-70"
    >
      <View
        className={cn(
          "size-6 items-center justify-center rounded-md border-2",
          on ? "border-navy-700 bg-navy-700" : "border-line-strong bg-surface",
        )}
      >
        {on ? <Check size={14} strokeWidth={3} color={PALETTE.warm[0]} /> : null}
      </View>
      <Text className="min-w-0 flex-1 text-sm font-semibold text-text">{label}</Text>
    </Pressable>
  );
}

/** C34. */
function BringBack({ rental, data }: { rental: VehicleRental; data: VehicleReturn }) {
  const report = useReportReturn(getApiClient(), rental.id);
  const collection = rental.collection;
  const mapsUrl = collection?.maps_url;
  const checklist = returnChecklist(data.items);
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [asking, setAsking] = useState(false);
  const left = checklist.filter((item) => !ticked.includes(item));
  const tick = (item: string) => (on: boolean) =>
    setTicked((before) => (on ? [...before, item] : before.filter((each) => each !== item)));
  return (
    <Frame
      title="Return vehicle"
      backTo={bookingPath(rental.id)}
      footer={<MainButton onPress={() => setAsking(true)}>I’ve returned the vehicle</MainButton>}
    >
      <Panel>
        <VehicleLine title={rental.vehicle.title} coverUrl={rental.vehicle.cover_url} specs={rental.vehicle} />
        <Rule />
        <Row icon={CalendarDays} title="Return by" detail={momentOf(rental.ends_at)} />
        {collection?.latitude && collection.longitude ? (
          <PinMap latitude={Number(collection.latitude)} longitude={Number(collection.longitude)} title="Where to return the vehicle" />
        ) : null}
        {collection ? (
          <Row icon={MapPin} title={collection.line} detail={`${collection.area}, ${collection.city}`} />
        ) : null}
        {mapsUrl ? (
          <LinkButton label="Directions" icon={Navigation} onPress={() => void Linking.openURL(mapsUrl)} />
        ) : null}
      </Panel>
      <Panel>
        <Text accessibilityRole="header" className="text-lg font-bold text-text">
          Return checklist
        </Text>
        {checklist.map((item) => (
          <Item key={item} label={item} on={ticked.includes(item)} onChange={tick(item)} />
        ))}
      </Panel>
      {/* It cannot be taken back, and it starts the partner's time to inspect. */}
      <Sheet
        open={asking}
        onOpenChange={(open) => {
          if (!report.isPending) setAsking(open);
        }}
        title="Is the vehicle back?"
        footer={
          <MainButton loading={report.isPending} loadingLabel="Saving" onPress={() => report.mutate()}>
            Yes, it’s returned
          </MainButton>
        }
      >
        <View className="gap-3 pb-3">
          <Text className="text-sm text-text">
            Confirm only after the partner has the vehicle and the keys. You can’t undo this.
          </Text>
          {left.length > 0 ? (
            <Note tone="warning">{`Not ticked yet: ${left.map((item) => item.toLowerCase()).join(", ")}.`}</Note>
          ) : null}
          {report.isError ? <Note tone="danger">{friendlyErrorMessage(report.error)}</Note> : null}
        </View>
      </Sheet>
    </Frame>
  );
}

const DISPUTE_STEPS = ["Dispute sent", "Operations reviewing", "Decision"];

/** Returned → Refund started → Credited. */
const refundSteps = (state: VehicleReturn["refund_state"]) =>
  stepsAt(["Returned", "Refund started", "Credited"], state === "CREDITED" ? 3 : 1);

/** The rent and what was taken from the customer, once nothing is left to decide. */
function Totals({ rental, data }: { rental: VehicleRental; data: VehicleReturn }) {
  const deductions = data.deposit_paise - data.refund_paise + (data.balance_paid_at ? data.balance_paise : 0);
  const fare = rental.rent_paise + rental.platform_fee_paise + rental.delivery_paise;
  return (
    <Panel>
      <FactRow label={`Rent · ${rental.days} ${rental.days === 1 ? "day" : "days"}`} value={rupees(rental.rent_paise)} />
      {rental.platform_fee_paise > 0 ? <FactRow label="Platform fee" value={rupees(rental.platform_fee_paise)} /> : null}
      {rental.delivery_paise > 0 ? <FactRow label="Delivery" value={rupees(rental.delivery_paise)} /> : null}
      <FactRow label="Deductions" value={rupees(deductions)} />
      <Rule />
      <FactRow label="Final cost" value={rupees(fare + deductions)} />
    </Panel>
  );
}

function Body({
  rental,
  data,
  checking,
  checkedAt,
  onCheck,
}: {
  rental: VehicleRental;
  data: VehicleReturn;
  /** When the page was last read from the server. */
  checkedAt: number;
  checking: boolean;
  onCheck: () => void;
}) {
  const router = useRouter();
  const openPayment = useOpenPayment();
  const pay = usePayBalance(getApiClient(), rental.id, openPayment);
  const after = useMyAfter(getApiClient(), rental.id).data;
  const myRentals = (
    <MainButton onPress={() => router.dismissTo(BOOKINGS_PATH as never)}>
      My rentals
    </MainButton>
  );

  if (data.step === "RETURN" && !data.return_reported_at) return <BringBack rental={rental} data={data} />;

  if (data.step === "RETURN" || data.step === "INSPECTION") {
    const overdue = data.inspect_by !== null && Date.parse(data.inspect_by) <= checkedAt;
    return (
      <Frame
        title="Return inspection"
        backTo={BOOKINGS_PATH}
        footer={
          <MainButton loading={checking} loadingLabel="Checking" onPress={onCheck}>
            Check inspection
          </MainButton>
        }
      >
        <Outcome
          icon={overdue ? "check" : "clock"}
          tone={overdue ? "good" : "info"}
          title={overdue ? "Inspection deadline passed" : "Vehicle returned"}
          detail={overdue ? "Your full deposit is being refunded." : "The partner is checking the vehicle."}
        />
        <Panel>
          <Progress steps={stepsAt(["Returned", "Inspection", "Refund"], overdue ? 2 : 1)} />
          <Rule />
          <FactRow label="Deposit held" value={rupees(data.deposit_paise)} />
        </Panel>
        <BookedVehicle rental={rental} />
        {data.inspect_by ? (
          <Note>{`Inspection deadline · ${momentOf(data.inspect_by)}. With no charge by then, your full deposit is refunded.`}</Note>
        ) : null}
        <LinkButton label="Get help" onPress={help(rental)} className="self-start px-0" />
      </Frame>
    );
  }

  if (data.step === "REPLY") {
    return (
      <Frame title="Review charges" backTo={BOOKINGS_PATH}>
        {data.reply_by && waitingCharges(data).length > 0 ? (
          <Note tone="warning">{`Reply by ${momentOf(data.reply_by)}. After that V Solve Hub decides.`}</Note>
        ) : null}
        <BookedVehicle rental={rental} />
        <Charges rentalId={rental.id} data={data} />
      </Frame>
    );
  }

  if (data.step === "REVIEW") {
    return (
      <Frame title="Dispute status" backTo={BOOKINGS_PATH} footer={myRentals}>
        <Outcome
          icon="clock"
          tone="info"
          title="Under review"
          detail="We’ll notify you when the review is complete."
        />
        <Panel>
          <Progress steps={stepsAt(DISPUTE_STEPS, 1)} />
        </Panel>
        <BookedVehicle rental={rental} />
        <Charges rentalId={rental.id} data={data} />
        <AfterLinks id={rental.id} />
      </Frame>
    );
  }

  if (data.step === "BALANCE") {
    return (
      <Frame
        title="Balance due"
        backTo={BOOKINGS_PATH}
        footer={
          <MainButton loading={pay.isPending} loadingLabel="Opening payment" onPress={() => pay.mutate()}>
            {`Pay ${rupees(data.balance_paise)}`}
          </MainButton>
        }
      >
        <Outcome
          icon="money"
          tone="warn"
          title="Charges above deposit"
          detail="Pay the balance to book another vehicle."
        />
        {pay.data === "paid" ? <Note>Checking your payment. This takes a moment.</Note> : null}
        {pay.isError ? <Note tone="danger">{friendlyErrorMessage(pay.error)}</Note> : null}
        <BookedVehicle rental={rental} />
        <Charges rentalId={rental.id} data={data} />
        <AfterLinks id={rental.id} />
      </Frame>
    );
  }

  const failed = data.refund_state === "FAILED";
  const rate = (
    <MainButton onPress={() => router.push(ratePath(rental.id) as never)}>
      Rate rental
    </MainButton>
  );
  return (
    <Frame title="Refund summary" backTo={BOOKINGS_PATH} footer={after?.can_review ? rate : myRentals}>
      <View
        className={cn(
          "items-center gap-1 rounded-[20px] p-5",
          failed ? "bg-danger-surface" : "bg-success-surface",
        )}
      >
        <Text className={cn("text-sm font-semibold", failed ? "text-danger-text" : "text-success-text")}>
          {refundStateText(data)}
        </Text>
        <Text className="text-4xl font-extrabold tabular-nums text-text">{rupees(data.refund_paise)}</Text>
      </View>
      {failed ? (
        <>
          <Note tone="danger">Your bank couldn’t process this refund.</Note>
          <Button variant="outline" size="lg" block onPress={help(rental)}>
            Get help
          </Button>
        </>
      ) : null}
      {data.refund_paise > 0 && !failed ? (
        <Panel>
          <Progress steps={refundSteps(data.refund_state)} />
        </Panel>
      ) : null}
      <BookedVehicle rental={rental} />
      <Totals rental={rental} data={data} />
      {data.charges.some((charge) => charge.status === "DECIDED") ? (
        <Panel>
          <Progress steps={stepsAt(DISPUTE_STEPS, 3)} />
        </Panel>
      ) : null}
      {data.charges.length > 0 ? (
        <Charges rentalId={rental.id} data={data} />
      ) : (
        <Panel>
          <FactRow label="Refundable deposit" value={rupees(data.deposit_paise)} />
          <FactRow label="Deductions" value={rupees(0)} />
        </Panel>
      )}
      {data.balance_paid_at ? <Note>{`Balance of ${rupees(data.balance_paise)} paid.`}</Note> : null}
      <AfterLinks id={rental.id} />
    </Frame>
  );
}

export function ReturnScreen({ id }: { id: string }) {
  const rental = useMyVehicleRental(getApiClient(), id);
  const query = useMyReturn(getApiClient(), id);
  if (rental.data && query.data) {
    return (
      <Body
        rental={rental.data}
        data={query.data}
        checking={query.isRefetching}
        checkedAt={query.dataUpdatedAt}
        onCheck={() => void query.refetch()}
      />
    );
  }
  const error = rental.error ?? query.error;
  return (
    <Frame title="Return vehicle" backTo={bookingPath(id)}>
      {error ? (
        <ErrorState
          title="Could not load the return"
          message={friendlyErrorMessage(error)}
          actionLabel="Try again"
          onAction={() => {
            void rental.refetch();
            void query.refetch();
          }}
        />
      ) : (
        <>
          <Skeleton className="h-32 w-2/3 self-center" />
          <Skeleton className="h-40 w-full rounded-[20px]" />
        </>
      )}
    </Frame>
  );
}
