// Ported from frontend/apps/customer/features/self-drive/checkout-screen.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { COLOR_TOKENS, ErrorState, PALETTE, Skeleton, Text, cn } from "@vsolve/mobile-ui";
import {
  BRING_LICENCE,
  licencePath,
  licenceStatusPath,
  timesOf,
  type LicenceRental,
} from "@vsolve/query/driving-licence";
import { useLicenceStatus } from "@vsolve/query/driving-licence-api";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  SELF_DRIVE_PATH,
  areaName,
  cancelText,
  moment,
  returnDay,
  rupees,
  vehiclePath,
  type PublicVehicle,
} from "@vsolve/query/self-drive";
import { usePublicVehicle, useVehicleSearch } from "@vsolve/query/self-drive-api";
import { useSheets } from "@vsolve/query/self-drive-dates";
import {
  BOOKINGS_PATH,
  addressLine,
  bookingPath,
  handoverPath,
  periodOf,
  priceRows,
  rentalOfBooking,
  rentalRows,
  sameRental,
  stageOf,
  type DeliveryAnswer,
  type VehicleRental,
} from "@vsolve/query/vehicle-booking";
import {
  useMyVehicleRental,
  useMyVehicleRentals,
  useRentalCheckout,
  type CheckoutTarget,
} from "@vsolve/query/vehicle-booking-api";
import { useRouter } from "expo-router";
import { Check, ChevronRight, IdCard, MapPin, Truck } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { MainButton } from "@/features/pickup-drop";

import { FindVehicle } from "./handover-screen";
import { Note, Panel, Row, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { openNewBooking } from "./navigation";
import { useOpenPayment } from "./open-payment";
import { PayCards } from "./pay-cards";
import { VehicleLine } from "./rental-parts";
import { CancelSheet, TermsSheet } from "./vehicle-sheets";

const TITLE = "Review & pay";

const Loading = ({ backTo }: { backTo: string }) => (
  <Frame title={TITLE} backTo={backTo}>
    <Skeleton className="h-36 w-full rounded-[20px]" />
    <Skeleton className="h-48 w-full rounded-[20px]" />
  </Frame>
);

function Agree({
  agreed,
  problem,
  onChange,
  onTerms,
}: {
  agreed: boolean;
  problem: string | null;
  onChange: (next: boolean) => void;
  /** Absent when the vehicle is off sale and its terms cannot be read. */
  onTerms?: () => void;
}) {
  return (
    <View>
      <View className="min-h-touch flex-row flex-wrap items-center">
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
          accessibilityLabel="I agree to the rental terms"
          onPress={() => onChange(!agreed)}
          className="min-h-touch flex-row items-center gap-3"
        >
          <View
            className={cn(
              "size-6 items-center justify-center rounded-md border-2",
              agreed ? "border-navy-700 bg-navy-700" : problem ? "border-danger-text" : "border-line-strong",
            )}
          >
            {agreed ? <Check size={16} strokeWidth={3} color={PALETTE.warm[0]} /> : null}
          </View>
          <Text className="text-sm font-medium text-text">{onTerms ? "I agree to the" : "I agree to the rental terms"}</Text>
        </Pressable>
        {onTerms ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Read the rental terms"
            onPress={onTerms}
            className="min-h-touch justify-center px-1 active:opacity-70"
          >
            <Text className="text-sm font-bold text-text-link">rental terms</Text>
          </Pressable>
        ) : null}
      </View>
      {problem ? (
        <Text accessibilityRole="alert" className="pb-2 text-sm text-danger-text">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

/** The page itself. `vehicle` is null when it is off sale: a delivery being answered still pays. */
function Checkout({
  target,
  rental,
  vehicle,
  backTo,
}: {
  target: CheckoutTarget;
  rental: LicenceRental;
  vehicle: PublicVehicle | null;
  backTo: string;
}) {
  const router = useRouter();
  const sheets = useSheets<"terms" | "cancel">();
  const checkout = useRentalCheckout(getApiClient(), target, useOpenPayment(), (id, landed) =>
    // Answering a delivery price, this booking's own page is underneath: go back to it.
    target.kind === "answer"
      ? router.dismissTo(bookingPath(id, landed) as never)
      : openNewBooking(router, bookingPath(id, landed)),
  );
  const { box, refusal } = checkout;
  // A delivery is asked for without a licence, so this may be the first time one is needed.
  const licence = useLicenceStatus(getApiClient(), rental).data?.state;
  const needsLicence = licence !== undefined && licence !== "ADDED";
  const times = timesOf(rental);
  const booking = target.kind === "answer" ? target.booking : null;
  const delivered = target.kind === "answer" && target.answer === "accept";
  const cancel = vehicle ? cancelText(vehicle.terms) : null;

  // The server looked again and would not take it.
  useEffect(() => {
    if (refusal === "licence") router.push(licencePath(rental) as never);
  }, [refusal, rental, router]);

  const rows = booking
    ? rentalRows(booking, !delivered)
    : vehicle
      ? priceRows({ ...vehicle, days: times.days })
      : undefined;
  const toPay = box.preview?.to_pay_paise;
  const leave = (label: string, path: string) => (
    <MainButton onPress={() => router.push(path as never)}>
      {label}
    </MainButton>
  );
  return (
    <Frame
      title={TITLE}
      backTo={backTo}
      footer={
        refusal === "taken" ? (
          leave("Find another vehicle", SELF_DRIVE_PATH)
        ) : refusal === "yours" ? (
          leave("Open My rentals", BOOKINGS_PATH)
        ) : needsLicence ? (
          leave("Add your driving licence", licencePath(rental))
        ) : (
          <>
            <Agree
              agreed={checkout.agreed}
              problem={checkout.termsError}
              onChange={checkout.setAgreed}
              onTerms={vehicle ? () => sheets.show("terms") : undefined}
            />
            <MainButton
              disabled={box.funding === null}
              loading={checkout.paying}
              loadingLabel="Opening payment"
              onPress={checkout.pay}
            >
              {toPay === 0 ? "Confirm booking" : toPay === undefined ? "Pay" : `Pay ${rupees(toPay)}`}
            </MainButton>
          </>
        )
      }
    >
      {refusal === "taken" ? (
        <Note tone="warning">{checkout.message}</Note>
      ) : refusal === "price" ? (
        <Note tone="warning">The price changed. Check the updated total below.</Note>
      ) : refusal === "yours" || refusal === "other" ? (
        <Note tone="danger">{checkout.message}</Note>
      ) : null}
      <Panel>
        <VehicleLine
          title={booking?.vehicle.title ?? vehicle?.title ?? ""}
          coverUrl={booking?.vehicle.cover_url ?? vehicle?.photos[0]?.url ?? ""}
          period={
            booking
              ? periodOf(booking)
              : `${moment(times.day, times.time)} – ${moment(returnDay(times), times.time)}`
          }
        />
        <Rule />
        {delivered && booking ? (
          <Row icon={Truck} title="Delivery" detail={addressLine(booking.delivery_address)} />
        ) : (
          <Row
            icon={MapPin}
            title="Self-collection"
            // A new rental can still change how the vehicle reaches them.
            onPress={target.kind === "new" ? () => router.push(handoverPath(rental) as never) : undefined}
            end={
              target.kind === "new" ? (
                <ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
              ) : undefined
            }
            detail={[booking ? areaName(booking) : vehicle ? areaName(vehicle) : "", moment(times.day, times.time)]
              .filter(Boolean)
              .join(" · ")}
          />
        )}
        {licence === "ADDED" ? (
          <Row
            icon={IdCard}
            title="Licence added"
            detail={BRING_LICENCE}
            onPress={() => router.push(licenceStatusPath(rental) as never)}
            end={<ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />}
          />
        ) : null}
      </Panel>
      <PayCards box={box} reference={checkout.reference} rows={rows} />
      {cancel ? <Note onPress={() => sheets.show("cancel")}>{cancel}</Note> : null}
      {needsLicence ? (
        <Note>Add your driving licence to pay.</Note>
      ) : null}
      {vehicle ? (
        <CancelSheet
          open={sheets.isOpen("cancel")}
          vehicle={vehicle}
          depositPaise={booking?.deposit_paise}
          onClose={sheets.close}
        />
      ) : null}
      {vehicle ? <TermsSheet open={sheets.isOpen("terms")} vehicle={vehicle} onClose={sheets.close} /> : null}
    </Frame>
  );
}

function NewCheckout({ rental }: { rental: LicenceRental }) {
  const router = useRouter();
  const { place } = useVehicleSearch();
  const query = usePublicVehicle(getApiClient(), rental.vehicleId, timesOf(rental), place);
  const upcoming = useMyVehicleRentals(getApiClient(), "upcoming");
  const vehicle = query.data;
  // Coming back after a payment that did not finish: that booking still holds the vehicle.
  const mine = sameRental(upcoming.data?.pages.flatMap((page) => page.results) ?? [], rental)?.id;
  const settled = !query.isPending && !upcoming.isPending;
  const taken = vehicle?.available === false;
  // Decided once. After that this page's own booking takes the times, and leads on by itself.
  const [open, setOpen] = useState(false);
  if (settled && vehicle && !taken && !open) setOpen(true);
  const holding = settled && !open && taken ? mine : undefined;
  useEffect(() => {
    if (holding) openNewBooking(router, bookingPath(holding));
  }, [holding, router]);

  const backTo = handoverPath(rental);
  if (!settled || holding) return <Loading backTo={backTo} />;
  if (!open && taken) {
    return (
      <Frame title={TITLE} backTo={vehiclePath(rental.vehicleId)}>
        <FindVehicle title="Unavailable for these dates." label="Find another vehicle" />
      </Frame>
    );
  }
  if (!vehicle) {
    const gone = query.error instanceof ApiRequestError && query.error.status === 404;
    return (
      <Frame title={TITLE} backTo={vehiclePath(rental.vehicleId)}>
        {gone ? (
          <FindVehicle title="This vehicle is no longer listed." />
        ) : (
          <ErrorState
            title="Could not load this vehicle"
            message={friendlyErrorMessage(query.error)}
            actionLabel="Try again"
            onAction={() => void query.refetch()}
          />
        )}
      </Frame>
    );
  }
  return <Checkout target={{ kind: "new", rental }} rental={rental} vehicle={vehicle} backTo={backTo} />;
}

function AnswerCheckout({ now, answer }: { now: VehicleRental; answer: DeliveryAnswer }) {
  const router = useRouter();
  // As it was when the page opened: paying changes it, and then this page leads on by itself.
  const [booking] = useState(now);
  const rental = rentalOfBooking(booking);
  const query = usePublicVehicle(getApiClient(), rental.vehicleId, timesOf(rental), null);
  const payable =
    answer === "accept"
      ? stageOf(booking) === "priced"
      : booking.status === "AWAITING_TRANSPORT_QUOTE" && !booking.ended;
  const path = bookingPath(booking.id);
  // Answered already, perhaps on another phone. The booking's page says where it stands.
  useEffect(() => {
    if (!payable) router.dismissTo(path as never);
  }, [payable, path, router]);
  if (!payable || query.isPending) return <Loading backTo={path} />;
  return (
    <Checkout
      target={{ kind: "answer", booking, answer }}
      rental={rental}
      vehicle={query.data ?? null}
      backTo={path}
    />
  );
}

function AnswerLoader({ id, answer }: { id: string; answer: DeliveryAnswer }) {
  const query = useMyVehicleRental(getApiClient(), id);
  if (query.data) return <AnswerCheckout now={query.data} answer={answer} />;
  if (query.isPending) return <Loading backTo={bookingPath(id)} />;
  return (
    <Frame title={TITLE} backTo={BOOKINGS_PATH}>
      <ErrorState
        title="Could not load your rental"
        message={friendlyErrorMessage(query.error)}
        actionLabel="Try again"
        onAction={() => void query.refetch()}
      />
    </Frame>
  );
}

/** C22, for a new rental or for a delivery request being paid. */
export function CheckoutScreen({
  rental,
  answering,
}: {
  rental: LicenceRental | null;
  answering: { booking: string; answer: DeliveryAnswer } | null;
}) {
  if (answering) return <AnswerLoader id={answering.booking} answer={answering.answer} />;
  if (rental) return <NewCheckout rental={rental} />;
  return (
    <Frame title={TITLE} backTo={SELF_DRIVE_PATH}>
      <FindVehicle title="Choose a vehicle first." />
    </Frame>
  );
}
