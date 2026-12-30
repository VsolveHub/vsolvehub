import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  ACTIVITY,
  PARTNER_BOOKINGS_PATH,
  TRIPS,
  activityDone,
  canPartnerCancel,
  canPrice,
  deliveryPrice,
  isPaid,
  isRequest,
  partnerPlace,
  partnerStage,
  stageLabelKey,
  stageNotes,
  stageTone,
  tripKey,
  type DeliveryTrip,
  type PartnerRental,
} from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRental, usePartnerRentalActions } from "@vsolve/query/partner-vehicle-booking-api";
import { partnerHandoverPath } from "@vsolve/query/vehicle-handover";
import { useSheets } from "@vsolve/query/self-drive-dates";
import { getApiClient } from "@vsolve/mobile-core";
import { ErrorAnchor, Field, formatMoney, useScrollToError, useT, useTranslator } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { MapPin, Truck } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Linking } from "react-native";

import { Steps } from "@/features/shared-rides/kit";

import { ActiveVehicle } from "./active-vehicle";
import { BookedVehicle, CustomerRow } from "./booking-parts";
import { CancelBookingSheet, CancelledSheet, DeclineSheet } from "./booking-sheets";
import { CustomerLicence } from "./licence-panel";
import { PlaceMap } from "./place-map";
import { VehicleReturnView } from "./vehicle-return";
import {
  Action,
  AmountLine,
  Between,
  Choices,
  InfoRow,
  Note,
  Panel,
  PanelTitle,
  Rule,
  StateTag,
  TextAction,
  TextBox,
  Title,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
} from "./vehicle-kit";

const directionsOf = (rental: PartnerRental) =>
  rental.mode === "DELIVERY" && rental.delivery_directions_url
    ? { onPress: () => void Linking.openURL(rental.delivery_directions_url) }
    : {};

/** P22: who has it, what they booked and where it changes hands. */
function BookingCard({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const delivered = rental.mode === "DELIVERY";
  return (
    <Panel>
      <BookedVehicle rental={rental} dates />
      <Rule />
      <CustomerRow
        rental={rental}
        {...(rental.licence_added ? { detail: t("vehicles.booking.licence") } : {})}
      />
      <Rule />
      <InfoRow
        icon={delivered ? Truck : MapPin}
        title={t(delivered ? "vehicles.booking.delivery" : "vehicles.booking.collection")}
        detail={partnerPlace(rental)}
        {...directionsOf(rental)}
      />
    </Panel>
  );
}

/** P23: the same, with the way there. */
function DeliveryCard({ rental }: { rental: PartnerRental }) {
  const place = rental.delivery_address;
  const area = place?.area || place?.city || "";
  return (
    <Panel>
      <CustomerRow rental={rental} detail={`#${rental.reference}`} />
      <BookedVehicle rental={rental} dates />
      <PlaceMap name={area} />
      <InfoRow
        icon={MapPin}
        title={place?.line || partnerPlace(rental)}
        detail={[area, rental.delivery?.customer_note].filter(Boolean).join(" · ")}
        {...directionsOf(rental)}
      />
    </Panel>
  );
}

function Booking({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const sheets = useSheets<"cancel" | "decline" | "cancelled">();
  const scroll = useScrollToError();
  const { quote, decline, sendOut, cancel } = usePartnerRentalActions(getApiClient(), rental.id);
  const [price, setPrice] = useState("");
  const [trip, setTrip] = useState<DeliveryTrip>("ROUND_TRIP");
  const [note, setNote] = useState("");
  const [wrong, setWrong] = useState(false);
  const stage = partnerStage(rental);
  const { delivery } = rental;
  // The delivery page, from the first price until the vehicle is with the customer.
  const delivering = rental.mode === "DELIVERY" && stage !== "ended";
  const started = !isRequest(stage) && stage !== "ended";
  const quoted = delivery?.quote_paise ?? 0;
  const problem = quote.error ?? sendOut.error;

  const send = () => {
    const amountPaise = deliveryPrice(price);
    setWrong(amountPaise === null);
    if (amountPaise === null) return scroll.showFirstError();
    quote.mutate({ amountPaise, trip, note });
  };

  let action: ReactNode = (
    <Action
      label={t("vehicles.booking.back")}
      onPress={() => router.replace(PARTNER_BOOKINGS_PATH as never)}
    />
  );
  if (canPrice(stage)) {
    action = (
      <>
        <TextAction
          label={t("vehicles.booking.decline")}
          disabled={quote.isPending}
          onPress={() => sheets.show("decline")}
        />
        <Action
          label={t(stage === "price" ? "vehicles.booking.send" : "vehicles.booking.action.priceAgain")}
          busy={quote.isPending}
          onPress={send}
        />
      </>
    );
  } else if (stage === "paid") {
    action = (
      <Action
        label={t("vehicles.booking.startDelivery")}
        busy={sendOut.isPending}
        onPress={() => sendOut.mutate()}
      />
    );
  } else if (stage === "confirmed" || stage === "out") {
    action = (
      <Action
        label={t("vehicles.booking.startHandover")}
        onPress={() => router.push(partnerHandoverPath(rental.id) as never)}
      />
    );
  }

  return (
    <VehicleScreen
      title={t(delivering ? "vehicles.booking.request" : "vehicles.booking.details")}
      footer={action}
      errorScroll={scroll}
    >
      {delivering ? null : (
        <Between>
          <Title>{`#${rental.reference}`}</Title>
          <StateTag tone={stageTone(stage)} label={t(stageLabelKey(stage))} />
        </Between>
      )}
      {stageNotes(rental, stage, t, locale).map((line) => (
        <Note key={line.text} tone={line.tone}>
          {line.text}
        </Note>
      ))}
      {delivering ? <DeliveryCard rental={rental} /> : <BookingCard rental={rental} />}
      {rental.licence_added && (stage === "confirmed" || stage === "paid" || stage === "out") ? (
        <CustomerLicence bookingId={rental.id} />
      ) : null}
      {canPrice(stage) ? (
        <Panel>
          <ErrorAnchor>
            <Field
              label={t("vehicles.booking.price")}
              showOptional={false}
              error={wrong ? t("vehicles.booking.price.error") : undefined}
            >
              <TextBox
                keyboardType="decimal-pad"
                autoComplete="off"
                maxLength={10}
                value={price}
                onChangeText={(text) => {
                  setPrice(text);
                  setWrong(false);
                }}
              />
            </Field>
          </ErrorAnchor>
          <Choices
            label={t("vehicles.booking.service")}
            options={TRIPS.map((value) => ({ value, label: t(tripKey(value)) }))}
            value={trip}
            onChange={setTrip}
          />
          <Field label={t("vehicles.booking.note")} showOptional={false}>
            <TextBox maxLength={480} placeholder={t("vehicles.v3.optional")} value={note} onChangeText={setNote} />
          </Field>
        </Panel>
      ) : null}
      {delivering && quoted > 0 && !canPrice(stage) ? (
        <Panel>
          <AmountLine label={t("vehicles.booking.priceLine")} value={formatMoney(quoted)} />
          <AmountLine label={t("vehicles.booking.service")} value={t(tripKey(delivery?.trip))} />
        </Panel>
      ) : null}
      {started ? (
        <>
          <Panel>
            <AmountLine strong label={t("vehicles.booking.earn")} value={formatMoney(rental.earn_paise)} />
            {isPaid(rental) ? (
              <AmountLine label={t("vehicles.booking.deposit")} value={formatMoney(rental.deposit_paise)} />
            ) : null}
          </Panel>
          <Panel>
            <PanelTitle>{t("vehicles.booking.activity")}</PanelTitle>
            <Steps
              steps={ACTIVITY.map((step) => ({ title: t(`vehicles.booking.activity.${step}`) }))}
              done={activityDone(stage)}
            />
          </Panel>
        </>
      ) : null}
      {problem ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(problem)}
        </Note>
      ) : null}
      {canPartnerCancel(rental, stage) ? (
        <TextAction tone="danger" label={t("vehicles.booking.cancel")} onPress={() => sheets.show("cancel")} />
      ) : null}
      <CancelBookingSheet
        key={sheets.opened}
        open={sheets.isOpen("cancel")}
        rental={rental}
        busy={cancel.isPending}
        problem={cancel.isError ? friendlyErrorMessage(cancel.error) : null}
        onClose={sheets.close}
        onCancel={(reason) =>
          cancel.mutate(reason, {
            onSuccess: () => (isPaid(rental) ? sheets.show("cancelled") : sheets.close()),
          })
        }
      />
      <CancelledSheet open={sheets.isOpen("cancelled")} rental={rental} onClose={sheets.close} />
      <DeclineSheet
        open={sheets.isOpen("decline")}
        rental={rental}
        busy={decline.isPending}
        problem={decline.isError ? friendlyErrorMessage(decline.error) : null}
        onClose={sheets.close}
        onDecline={() => decline.mutate(undefined, { onSuccess: sheets.close })}
      />
    </VehicleScreen>
  );
}

/** P22 and P23: one page that shows where the booking stands and the next thing to do. */
export function VehicleBooking({ bookingId }: { bookingId: string }) {
  const t = useT();
  const query = usePartnerRental(getApiClient(), bookingId);
  if (query.data) {
    if (partnerStage(query.data) === "onRent") return <ActiveVehicle rental={query.data} />;
    if (partnerStage(query.data) === "returned") return <VehicleReturnView rental={query.data} />;
    // Each price starts from an empty form.
    return <Booking key={query.data.delivery?.quote_count ?? 0} rental={query.data} />;
  }
  const title = t("vehicles.booking.details");
  return query.isPending ? (
    <VehicleLoading title={title} label={t("vehicles.booking.loading")} />
  ) : (
    <VehicleFailed
      title={title}
      heading={t("vehicles.booking.loadOneFailed")}
      error={query.error}
      onRetry={() => void query.refetch()}
    />
  );
}
