// Ported from frontend/apps/customer/features/self-drive/rental-screen.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Button, ErrorState, Skeleton, Text, useToast } from "@vsolve/mobile-ui";
import { BRING_LICENCE } from "@vsolve/query/driving-licence";
import { friendlyErrorMessage, useServerCountdown } from "@vsolve/query/native";
import { SELF_DRIVE_PATH, rupees, vehiclePath } from "@vsolve/query/self-drive";
import { useSheets } from "@vsolve/query/self-drive-dates";
import {
  BOOKINGS_PATH,
  NOTHING_TAKEN,
  answerPath,
  bookingPath,
  cancelLabel,
  heldText,
  momentOf,
  pageTitle,
  periodOf,
  placeOf,
  refundSteps,
  refusedPrice,
  rentalRows,
  rentalView,
  stageOf,
  type Landed,
  type VehicleRental,
} from "@vsolve/query/vehicle-booking";
import { useMyVehicleRental, useRentalActions } from "@vsolve/query/vehicle-booking-api";
import { CODE_CARE, conditionPath, handoverOpensAt, lockedCodeText } from "@vsolve/query/vehicle-handover";
import { useMyHandover, useTimeLeft } from "@vsolve/query/vehicle-handover-api";
import { useRouter } from "expo-router";
import { IdCard, LockKeyhole, MapPin, Navigation, Phone, Truck } from "lucide-react-native";
import type { ReactNode } from "react";
import { Linking, View } from "react-native";

import { DarkPanel, MainButton } from "@/features/pickup-drop";

import { ActiveRental } from "./active-rental";
import { FindVehicle } from "./handover-screen";
import { LinkButton, Note, Panel, Row, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { useOpenPayment } from "./open-payment";
import { Outcome, PriceList, Progress, VehicleLine } from "./rental-parts";
import { CancelSheet } from "./rental-sheets";
import { ReturnScreen } from "./return-screen";

const TITLE = "Your rental";

function RefundProgress({ rental }: { rental: VehicleRental }) {
  const steps = refundSteps(rental);
  if (!steps) return null;
  return (
    <Panel>
      <Progress steps={steps} />
    </Panel>
  );
}

/** The code, once the condition is confirmed. Before that, the way to confirm it. */
function CollectionCode({ rental }: { rental: VehicleRental }) {
  const router = useRouter();
  const open = useTimeLeft(handoverOpensAt(rental.starts_at)) <= 0;
  const started = useTimeLeft(rental.starts_at) <= 0;
  const { data: handover } = useMyHandover(getApiClient(), rental.id, open);
  if (handover?.code) {
    return (
      <DarkPanel>
        <View className="items-center gap-1 py-1">
          <Text className="text-sm font-semibold text-navy-100">Collection code</Text>
          <Text
            accessibilityLabel={`Collection code ${handover.code.split("").join(" ")}`}
            className="text-4xl font-extrabold tracking-[8px] tabular-nums text-text-inverse"
          >
            {handover.code}
          </Text>
          <Text className="text-center text-sm text-navy-100">{CODE_CARE}</Text>
          {started ? null : (
            <Text className="text-center text-sm text-navy-100">
              {`Your rental starts ${momentOf(rental.starts_at)}.`}
            </Text>
          )}
        </View>
      </DarkPanel>
    );
  }
  return (
    <Panel>
      <Row
        icon={LockKeyhole}
        title="Collection code"
        detail={lockedCodeText(handover, open)}
        onPress={() => router.push(conditionPath(rental.id) as never)}
      />
    </Panel>
  );
}

function Rental({
  rental,
  landed,
  checking,
  onCheck,
}: {
  rental: VehicleRental;
  landed: Landed;
  checking: boolean;
  onCheck: () => void;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const sheets = useSheets<"cancel">();
  const { reject, cancel, pay } = useRentalActions(getApiClient(), rental, useOpenPayment(), (next) =>
    router.replace(bookingPath(rental.id, next) as never),
  );
  const left = useServerCountdown(rental.pay_by);
  const view = rentalView(rental, landed);
  const { stage } = view;
  const paying = stage === "pay" || stage === "payAgain";
  // The clock here has run out. The server is closing it, and this page looks again by itself.
  const closing = paying && left?.isExpired === true;
  const paid = rental.paid_at !== null && stage !== "ended";
  const place = placeOf(rental);
  const cancelName = cancelLabel(stage);
  const problem = reject.error ?? pay.error;
  const mapsUrl = rental.mode === "PICKUP" ? rental.collection?.maps_url : undefined;
  const go = (path: string) => () => router.push(path as never);

  let action: ReactNode = (
    <MainButton onPress={() => router.dismissTo(BOOKINGS_PATH as never)}>
      My rentals
    </MainButton>
  );
  if (stage === "confirming" || closing || stage === "asked") {
    action = (
      <MainButton loading={checking} loadingLabel="Checking" onPress={onCheck}>
        {stage === "asked" ? "Check request" : "Check payment"}
      </MainButton>
    );
  } else if (paying) {
    action = (
      <MainButton loading={pay.isPending} loadingLabel="Opening payment" onPress={() => pay.mutate()}>
        {`Pay ${rupees(rental.to_pay_paise)}`}
      </MainButton>
    );
  } else if (stage === "priced") {
    action = (
      <>
        <MainButton onPress={go(answerPath(rental.id, "accept"))}>
          Accept and pay
        </MainButton>
        <View className="flex-row justify-between gap-2 pt-1">
          <Button
            variant="ghost"
            loading={reject.isPending}
            loadingLabel="Rejecting"
            onPress={() =>
              reject.mutate(undefined, {
                onSuccess: () => notify("Price rejected. No payment has been taken.", "info"),
              })
            }
          >
            Reject
          </Button>
          <Button variant="ghost" onPress={go(answerPath(rental.id, "collect"))}>
            Collect it myself
          </Button>
        </View>
      </>
    );
  } else if (stage === "deliveryEnded" || stage === "askedAgain") {
    action = (
      <MainButton onPress={go(answerPath(rental.id, "collect"))}>
        Collect it myself
      </MainButton>
    );
  } else if (stage === "ended") {
    const again = rental.ended?.by === "PAYMENT_TIME" || rental.ended?.by === "REQUEST_ENDED";
    action = (
      <MainButton onPress={go(again ? vehiclePath(rental.vehicle.id) : SELF_DRIVE_PATH)}>
        {again ? "Book again" : "Find another vehicle"}
      </MainButton>
    );
  }

  return (
    <Frame
      title={closing ? "Payment status" : pageTitle(stage)}
      backTo={BOOKINGS_PATH}
      footer={action}
      refreshing={checking}
      onRefresh={onCheck}
    >
      <Outcome
        icon={closing ? "clock" : view.icon}
        tone={closing ? "info" : view.tone}
        title={closing ? "Checking your payment" : view.title}
        detail={
          closing
            ? "The payment time is over. This takes a moment."
            : paying && left
              ? heldText(left.display)
              : view.detail
        }
      />
      <RefundProgress rental={rental} />
      <Panel>
        <VehicleLine
          title={rental.vehicle.title}
          coverUrl={rental.vehicle.cover_url}
          specs={rental.vehicle}
          period={periodOf(rental)}
        />
        {stage === "ended" ? null : (
          <>
            <Rule />
            <Row icon={rental.mode === "DELIVERY" ? Truck : MapPin} title={place.title} detail={place.detail} />
            {rental.partner_phone ? (
              <View className="flex-row gap-2">
                {mapsUrl ? (
                  <LinkButton
                    label="Directions"
                    icon={Navigation}
                    onPress={() => void Linking.openURL(mapsUrl)}
                    className="flex-1"
                  />
                ) : null}
                <LinkButton
                  label="Call partner"
                  icon={Phone}
                  onPress={() => void Linking.openURL(`tel:${rental.partner_phone}`)}
                  className="flex-1"
                />
              </View>
            ) : null}
          </>
        )}
      </Panel>
      {stage === "confirmed" || stage === "outForDelivery" ? (
        <>
          <CollectionCode rental={rental} />
          <Note icon={IdCard}>{BRING_LICENCE}</Note>
        </>
      ) : null}
      {stage === "asked" || stage === "deliveryEnded" ? <Note>{NOTHING_TAKEN}</Note> : null}
      {stage === "askedAgain" ? <Note>{refusedPrice(rental)}</Note> : null}
      {stage === "ended" && rental.ended?.by === "PARTNER" && rental.ended.reason ? (
        <Note>{`Reason: ${rental.ended.reason}`}</Note>
      ) : null}
      {stage === "priced" && rental.delivery?.quote_note ? <Note>{rental.delivery.quote_note}</Note> : null}
      {stage === "ended" ? null : (
        <Panel>
          {paid ? (
            <PriceList
              rows={[
                { label: "Paid", paise: rental.paid_paise },
                { label: "Refundable deposit", paise: rental.deposit_paise },
              ]}
            />
          ) : (
            <PriceList
              rows={rentalRows(rental)}
              total={{
                label: stage === "priced" ? "Total with delivery" : "Total",
                paise: rental.total_paise,
              }}
            />
          )}
        </Panel>
      )}
      {problem ? <Note tone="danger">{friendlyErrorMessage(problem)}</Note> : null}
      {rental.can_cancel && stage !== "confirming" && !closing ? (
        <LinkButton label={cancelName} danger onPress={() => sheets.show("cancel")} className="self-start px-0" />
      ) : null}
      <CancelSheet
        key={sheets.opened}
        open={sheets.isOpen("cancel")}
        rental={rental}
        title={cancelName}
        busy={cancel.isPending}
        problem={cancel.isError ? friendlyErrorMessage(cancel.error) : null}
        onClose={sheets.close}
        onCancel={(reason) => cancel.mutate(reason, { onSuccess: sheets.close })}
      />
    </Frame>
  );
}

/** C24, C25, C26 and what follows C28: one page that always shows where the rental stands. */
export function RentalScreen({ id, landed }: { id: string; landed: Landed }) {
  const query = useMyVehicleRental(getApiClient(), id, landed);
  if (query.data && stageOf(query.data) === "onRent") return <ActiveRental rental={query.data} />;
  if (query.data && stageOf(query.data) === "returned") return <ReturnScreen id={id} />;
  if (query.data) {
    return (
      <Rental
        rental={query.data}
        landed={landed}
        checking={query.isRefetching}
        onCheck={() => void query.refetch()}
      />
    );
  }
  const gone = query.error instanceof ApiRequestError && query.error.status === 404;
  return (
    <Frame title={TITLE} backTo={BOOKINGS_PATH}>
      {gone ? (
        <FindVehicle title="We couldn’t find this rental." />
      ) : query.isError ? (
        <ErrorState
          title="Could not load your rental"
          message={friendlyErrorMessage(query.error)}
          actionLabel="Try again"
          onAction={() => void query.refetch()}
        />
      ) : (
        <>
          <Skeleton className="h-32 w-2/3 self-center" />
          <Skeleton className="h-40 w-full rounded-[20px]" />
          <Skeleton className="h-28 w-full rounded-[20px]" />
        </>
      )}
    </Frame>
  );
}
