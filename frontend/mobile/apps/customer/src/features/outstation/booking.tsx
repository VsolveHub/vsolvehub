// One booking, shown as whatever it is now: C13 request, C14 sold out, C15 confirmed, C23 refund,
// C24 driver cancelled, C25 ride changed, C26 missed pickup.
import { COLOR_TOKENS, formatMoney, useConfirm } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { Redirect, useRouter } from "expo-router";
import {
  CalendarX,
  Check,
  CircleAlert,
  Clock3,
  Hourglass,
  MapPin,
  Navigation,
  Share2,
  TimerOff,
  Users,
} from "lucide-react-native";

import { MainButton } from "@/features/pickup-drop";

import { useAcceptChange, useCancelSeats, useWithdraw } from "./api";
import { BookingSummary, PriceCard, WithBooking } from "./booking-parts";
import { CompletedPage } from "./after-trip";
import { RefundPage } from "./cancel";
import {
  Between,
  CarRow,
  ClockPanel,
  CodePanel,
  GetHelp,
  HeaderButton,
  Line,
  LinkButton,
  Note,
  Page,
  Panel,
  Path,
  PersonRow,
  Result,
  Row,
  Rule,
  Small,
  useTimeLeft,
} from "./kit";
import {
  bookingStage,
  clock,
  dayOf,
  meetingText,
  missedOutText,
  moment,
  type SharedBooking,
} from "./model";
import { pathOf } from "./ride";
import { BOOKINGS_PATH, FIND_PATH, bookingPath, disputePath } from "./routes";
import { useShareTrip } from "./share";
import { TrackPage, SafetyButtons } from "./track";

/** C13. Waiting for the driver, ready to pay, or come to nothing. */
function RequestPage({ booking, approved }: { booking: SharedBooking; approved: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const withdraw = useWithdraw(booking.id);
  const stage = bookingStage(booking);
  const failed = stage === "missed_out";
  const until = failed ? null : approved ? booking.pay_by : booking.reply_by;
  const left = useTimeLeft(until, booking.server_now);
  const words = failed
    ? missedOutText(booking.status)
    : approved
      ? { title: "Request approved", detail: "Pay now to secure your seats." }
      : { title: "Waiting for a reply", detail: "We’ll notify you when the driver responds." };

  const leave = async () => {
    const yes = await confirm({
      title: approved ? "Give up the seats?" : "Withdraw request?",
      message: "You haven’t been charged.",
      confirmLabel: approved ? "Give up seats" : "Withdraw",
      destructive: true,
    });
    if (yes) withdraw.mutate();
  };

  return (
    <Page
      title="Booking request"
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      footer={
        <>
          {failed ? null : (
            <LinkButton danger label={approved ? "Give up seats" : "Withdraw request"} onPress={() => void leave()} />
          )}
          <MainButton
            onPress={() =>
              approved
                ? router.push(bookingPath(booking.id, "pay") as never)
                : router.replace((failed ? FIND_PATH : BOOKINGS_PATH) as never)
            }
          >
            {approved ? "Review & pay" : failed ? "Find another ride" : "Your bookings"}
          </MainButton>
        </>
      }
    >
      <Result
        icon={approved ? Check : failed ? TimerOff : Hourglass}
        tone={approved ? "good" : failed ? "warn" : "info"}
        title={words.title}
        detail={words.detail}
      />
      {withdraw.isError ? <Note tone="danger">{describeError(withdraw.error, "mutation").message}</Note> : null}
      {booking.decline_reason ? <Note tone="warning">{booking.decline_reason}</Note> : null}
      {until ? (
        <ClockPanel
          title={approved ? "Payment due in" : "Reply due in"}
          left={left}
          detail={approved ? "Unpaid seats are released automatically." : "No charge if the request expires."}
        />
      ) : null}
      <BookingSummary booking={booking} />
      <Panel>
        <PersonRow person={booking.driver} />
      </Panel>
    </Page>
  );
}

/** C14. The seats went before the payment arrived: the money is on its way back. */
function SoldOutPage({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  return (
    <Page
      title="Payment status"
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      footer={
        <MainButton onPress={() => router.push(bookingPath(booking.id, "refund") as never)}>
          Track refund
        </MainButton>
      }
    >
      <Result icon={Users} tone="warn" title="Seats just sold" detail="A full refund is on its way." />
      <BookingSummary booking={booking} />
    </Page>
  );
}

/** C15. */
function ConfirmedPage({ booking, onRefresh, refreshing }: { booking: SharedBooking; onRefresh: () => void; refreshing: boolean }) {
  const router = useRouter();
  const share = useShareTrip(booking);
  return (
    <Page
      title="Booking confirmed"
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      refreshing={refreshing}
      onRefresh={onRefresh}
      actions={<HeaderButton label="Share trip" icon={Share2} onPress={share} />}
      footer={
        <MainButton icon={<Navigation size={18} color={COLOR_TOKENS.actionText} />} onPress={() => router.push(bookingPath(booking.id, "track") as never)}>
          Track pickup
        </MainButton>
      }
    >
      <Result
        icon={Check}
        title={booking.seats === 1 ? "Your seat is booked" : "Your seats are booked"}
        detail={moment(booking.start.planned_at)}
      />
      {booking.boarding_pin ? (
        <CodePanel
          title="Boarding PIN"
          detail={booking.seats > 1 ? `One PIN for your group of ${booking.seats}` : "Share only at pickup"}
          code={booking.boarding_pin}
        />
      ) : null}
      <MeetingCard booking={booking} />
      <Panel>
        <Path stops={pathOf(booking.stops)} />
        <Rule />
        <PersonRow person={booking.driver} />
        <CarRow car={booking.car} />
        <SafetyButtons booking={booking} />
      </Panel>
      <Between className="justify-around">
        <LinkButton label="Booking details" onPress={() => router.push(bookingPath(booking.id, "details") as never)} />
        <LinkButton danger label="Cancel seats" onPress={() => router.push(bookingPath(booking.id, "cancel") as never)} />
      </Between>
    </Page>
  );
}

function MeetingCard({ booking }: { booking: SharedBooking }) {
  return (
    <Panel>
      <Row
        icon={MapPin}
        title="Meeting instructions"
        detail={meetingText(booking)}
      />
      {booking.meeting_note ? <Note>{`From your driver: ${booking.meeting_note}`}</Note> : null}
    </Panel>
  );
}

/** C25. */
function ChangedPage({ booking }: { booking: SharedBooking }) {
  const confirm = useConfirm();
  const accept = useAcceptChange(booking.id);
  const cancel = useCancelSeats(booking.id);
  const change = booking.change!;
  const moved = change.new_meeting_point !== change.old_meeting_point;
  const later = change.new_pickup_at !== change.old_pickup_at;
  const sameDay = dayOf(change.old_pickup_at) === dayOf(change.new_pickup_at);
  const failure = accept.error ?? cancel.error;

  const leave = async () => {
    const yes = await confirm({
      title: "Cancel for free?",
      message: "Every seat in this booking is cancelled and refunded in full.",
      confirmLabel: "Cancel booking",
      destructive: true,
    });
    if (yes) {
      cancel.mutate({
        passengers: booking.passengers.filter((person) => !person.cancelled).map((person) => person.position),
        reason: "ride_changed",
      });
    }
  };

  return (
    <Page
      title="Ride update"
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      footer={
        <>
          <LinkButton danger label="Cancel for free" onPress={() => void leave()} />
          <MainButton loading={accept.isPending} onPress={() => accept.mutate()}>
            Accept change
          </MainButton>
        </>
      }
    >
      <Result icon={Clock3} tone="warn" title="Your ride changed" detail="Accept the change or cancel for a full refund." />
      {failure ? <Note tone="danger">{describeError(failure, "mutation").message}</Note> : null}
      <BookingSummary booking={booking} />
      <Panel>
        {later ? (
          <>
            <Line label="Was" value={sameDay ? clock(change.old_pickup_at) : moment(change.old_pickup_at)} />
            <Line label="New pickup" value={sameDay ? clock(change.new_pickup_at) : moment(change.new_pickup_at)} />
          </>
        ) : null}
        {moved ? (
          <>
            <Line label="Old meeting point" value={change.old_meeting_point} />
            <Line label="New meeting point" value={change.new_meeting_point} />
          </>
        ) : null}
      </Panel>
      <GetHelp bookingId={booking.id} />
    </Page>
  );
}

/** C24. */
function DriverCancelledPage({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  return (
    <Page
      title="Ride update"
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      footer={
        <MainButton onPress={() => router.replace(FIND_PATH as never)}>
          Find another ride
        </MainButton>
      }
    >
      <Result
        icon={CalendarX}
        tone="warn"
        title={booking.cancelled_by === "DRIVER" ? "Driver cancelled" : "Ride cancelled"}
        detail={booking.refund ? "You’ll get a full refund, including the platform fee." : "You weren’t charged."}
      />
      <BookingSummary booking={booking} />
      {booking.refund ? (
        <Panel>
          <Line strong alone label="Refund started" value={formatMoney(booking.refund.amount_paise)} />
          <LinkButton label="Track refund" onPress={() => router.push(bookingPath(booking.id, "refund") as never)} />
        </Panel>
      ) : null}
      <GetHelp bookingId={booking.id} />
    </Page>
  );
}

/** C26. */
function MissedPage({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  const refunded = booking.dispute?.status === "REFUNDED";
  return (
    <Page
      title="Missed pickup"
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      footer={
        <>
          <LinkButton label="Find another ride" onPress={() => router.replace(FIND_PATH as never)} />
          {booking.can_dispute ? (
            <MainButton onPress={() => router.push(disputePath(booking.id) as never)}>
              Dispute charge
            </MainButton>
          ) : null}
        </>
      }
    >
      <Result
        icon={Clock3}
        tone="warn"
        title="Pickup missed"
        detail="The driver waited after arriving, then marked you absent."
      />
      <BookingSummary booking={booking} />
      <Panel>
        <Line strong alone label={refunded ? "Total paid" : "Total charged"} value={formatMoney(booking.paid_paise)} />
        <Small>
          {refunded
            ? "The fare and platform fee are being refunded."
            : "Fare and platform fee kept. The driver is paid for the seat they held."}
        </Small>
      </Panel>
      {booking.dispute ? (
        <Note tone={refunded ? "info" : "warning"}>
          {booking.dispute.status === "OPEN"
            ? `We’re looking at your dispute ${booking.dispute.code}.`
            : refunded
              ? `We agreed with you (${booking.dispute.code}). Your money is on its way back.`
              : `We looked into ${booking.dispute.code} and kept the charge.`}
        </Note>
      ) : booking.can_dispute ? (
        <Note icon={CircleAlert}>Were you at the pickup point? Dispute the charge. If we agree, you get a full refund.</Note>
      ) : null}
      {booking.refund ? (
        <LinkButton label="Track refund" onPress={() => router.push(bookingPath(booking.id, "refund") as never)} />
      ) : null}
    </Page>
  );
}

export function BookingScreen({ id }: { id: string }) {
  return (
    <WithBooking id={id} title="Your booking">
      {(booking, stale, refetch, refreshing) => {
        const stage = bookingStage(booking);
        if (booking.change) return <ChangedPage booking={booking} />;
        switch (stage) {
          case "waiting":
          case "missed_out":
            return <RequestPage booking={booking} approved={false} />;
          case "pay":
            // A request the driver accepted says so first; instant seats go straight to paying.
            return booking.reply_by ? (
              <RequestPage booking={booking} approved />
            ) : (
              <Redirect href={bookingPath(booking.id, "pay") as never} />
            );
          case "sold":
            return <SoldOutPage booking={booking} />;
          case "booked":
            return <ConfirmedPage booking={booking} onRefresh={refetch} refreshing={refreshing} />;
          case "finished":
            return <CompletedPage booking={booking} />;
          case "no_show":
            return <MissedPage booking={booking} />;
          case "cancelled_by_driver":
            return <DriverCancelledPage booking={booking} />;
          case "cancelled":
            return <RefundPage booking={booking} />;
          default:
            return <TrackPage booking={booking} stale={stale} />;
        }
      }}
    </WithBooking>
  );
}

/** C37. Everything about a booked seat, whatever its stage. */
function Details({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  const stage = bookingStage(booking);
  const past = stage === "finished" || stage === "no_show";
  const under = stage === "meeting" || stage === "arrived" || stage === "travelling";
  return (
    <Page
      title="Booking details"
      backTo={bookingPath(booking.id)}
      bookingId={booking.id}
      footer={
        <>
          {booking.can_cancel ? (
            <LinkButton danger label="Cancel trip" onPress={() => router.push(bookingPath(booking.id, "cancel") as never)} />
          ) : null}
          <MainButton
            onPress={() =>
              router.push(bookingPath(booking.id, past ? "receipt" : under ? "track" : undefined) as never)
            }
          >
            {past ? "View receipt" : under ? "Track booking" : "View boarding PIN"}
          </MainButton>
        </>
      }
    >
      <BookingSummary booking={booking} />
      <Panel>
        <Path stops={pathOf(booking.stops)} />
        <Rule />
        <PersonRow person={booking.driver} />
        <CarRow car={booking.car} />
        <Line label="Passengers" value={booking.passengers.filter((person) => !person.cancelled).map((person) => person.name).join(", ")} />
      </Panel>
      <PriceCard booking={booking} />
    </Page>
  );
}

export function DetailsScreen({ id }: { id: string }) {
  return (
    <WithBooking id={id} title="Booking details">
      {(booking) => <Details booking={booking} />}
    </WithBooking>
  );
}

export function TrackScreen({ id }: { id: string }) {
  return (
    <WithBooking id={id} title="Live trip">
      {(booking, stale) =>
        booking.status === "BOOKED" ? <TrackPage booking={booking} stale={stale} /> : <Redirect href={bookingPath(id) as never} />
      }
    </WithBooking>
  );
}

export function ReceiptScreen({ id }: { id: string }) {
  return (
    <WithBooking id={id} title="Trip receipt">
      {(booking) =>
        booking.paid_paise > 0 ? <CompletedPage booking={booking} /> : <Redirect href={bookingPath(id) as never} />
      }
    </WithBooking>
  );
}
