// C22 cancelling seats and C23 the refund.
import { Skeleton, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { Check, Wallet } from "lucide-react-native";
import { useState } from "react";

import { MainButton } from "@/features/pickup-drop";

import { useCancelPreview, useCancelSeats } from "./api";
import { PolicyCard, WithBooking } from "./booking-parts";
import { CheckRow, GetHelp, Heading, Line, LinkButton, Note, Page, Panel, Result, Steps, Title } from "./kit";
import {
  REFUND_STEPS,
  dayOf,
  dayText,
  refundDone,
  seatsText,
  windowText,
  type SharedBooking,
} from "./model";
import { BOOKINGS_PATH, bookingPath } from "./routes";

function Cancel({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  const riding = booking.passengers.filter((person) => !person.cancelled);
  const [chosen, setChosen] = useState<number[]>(() => riding.map((person) => person.position));
  const preview = useCancelPreview(booking.id, chosen.length);
  const cancel = useCancelSeats(booking.id);

  const toggle = (position: number, on: boolean) =>
    setChosen((before) => (on ? [...before, position] : before.filter((each) => each !== position)));
  const submit = () =>
    cancel.mutate(
      { passengers: [...chosen].sort((a, b) => a - b), reason: "" },
      { onSuccess: () => router.replace(bookingPath(booking.id, "refund") as never) },
    );
  const answer = preview.data;

  return (
    <Page
      title="Cancel booking"
      backTo={bookingPath(booking.id)}
      footer={
        <>
          <LinkButton label="Keep booking" onPress={() => router.back()} />
          <MainButton destructive disabled={!chosen.length || !answer} loading={cancel.isPending} onPress={submit}>
            {chosen.length ? `Cancel ${seatsText(chosen.length)}` : "Choose seats to cancel"}
          </MainButton>
        </>
      }
    >
      <Title detail="Choose passengers to cancel.">Which seats?</Title>
      {cancel.isError ? <Note tone="danger">{describeError(cancel.error, "mutation").message}</Note> : null}
      <Panel>
        {riding.map((person) => (
          <CheckRow
            key={person.position}
            label={`${person.name}${person.is_child ? " · Child" : ""}`}
            on={chosen.includes(person.position)}
            onChange={(on) => toggle(person.position, on)}
          />
        ))}
      </Panel>
      {chosen.length ? (
        <Panel>
          <Heading>Refund breakdown</Heading>
          {answer ? (
            <>
              <Line label="Time before pickup" value={windowText(answer.window, booking.policy)} />
              <Line label="Platform fee" value={answer.fee_refunded ? "Refunded" : "Retained"} />
              <Line strong label="Your refund" value={formatMoney(answer.refund_paise)} />
            </>
          ) : preview.isError ? (
            <>
              <Note tone="warning">{describeError(preview.error, "read").message}</Note>
              <LinkButton label="Try again" onPress={() => void preview.refetch()} />
            </>
          ) : (
            <Skeleton className="h-16 w-full" />
          )}
        </Panel>
      ) : null}
      <PolicyCard policy={booking.policy} />
    </Page>
  );
}

export function CancelScreen({ id }: { id: string }) {
  const router = useRouter();
  return (
    <WithBooking id={id} title="Cancel booking">
      {(booking) =>
        booking.can_cancel ? (
          <Cancel booking={booking} />
        ) : (
          <Page
            title="Cancel booking"
            backTo={bookingPath(id)}
            footer={
              <MainButton onPress={() => router.replace(bookingPath(id) as never)}>
                View booking
              </MainButton>
            }
          >
            <Note tone="warning">These seats can’t be cancelled now.</Note>
          </Page>
        )
      }
    </WithBooking>
  );
}

export function RefundPage({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  const refund = booking.refund;
  const still = booking.status === "BOOKED" ? booking.seats : 0;
  const footer = (
    <MainButton onPress={() => router.replace(BOOKINGS_PATH as never)}>
      Your bookings
    </MainButton>
  );
  if (!refund) {
    return (
      <Page title={still ? "Seats cancelled" : "Booking cancelled"} backTo={BOOKINGS_PATH} footer={footer} bookingId={booking.id}>
        <Result icon={Check} title="Seats cancelled" detail="No refund is due under the cancellation policy." />
        {still ? <Note>{`${seatsText(still)} still confirmed.`}</Note> : null}
        <PolicyCard policy={booking.policy} />
      </Page>
    );
  }
  const done = refundDone(refund);
  const times = [
    refund.reference ? `Reference ${refund.reference}` : dayText(dayOf(refund.started_at)),
    refund.sent_at ? dayText(dayOf(refund.sent_at)) : "Processing",
    refund.received_at ? dayText(dayOf(refund.received_at)) : "Usually within 5–7 working days",
  ];
  return (
    <Page title="Refund status" backTo={BOOKINGS_PATH} footer={footer} bookingId={booking.id}>
      <Result
        icon={Wallet}
        title={`${formatMoney(refund.amount_paise)} ${["refund started", "sent to bank", "received"][done - 1]}`}
        detail="Original payment method"
      />
      <Panel>
        <Steps steps={REFUND_STEPS.map((title, at) => ({ title, detail: times[at] }))} done={done} />
      </Panel>
      {still ? <Note>{`${seatsText(still)} still confirmed.`}</Note> : null}
      <GetHelp bookingId={booking.id} />
    </Page>
  );
}

export function RefundScreen({ id }: { id: string }) {
  return <WithBooking id={id} title="Refund status">{(booking) => <RefundPage booking={booking} />}</WithBooking>;
}
