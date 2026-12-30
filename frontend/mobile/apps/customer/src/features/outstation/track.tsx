// C16 and C17: the driver coming, then the journey. C18 chat and C19 safety are in trip-care.
import { useRouter } from "expo-router";
import { MapPin, MessageCircle, Share2, ShieldAlert, ShieldCheck, WifiOff } from "lucide-react-native";
import { View } from "react-native";

import { ContactButton } from "@/features/pickup-drop";

import {
  CarRow,
  CodePanel,
  HeaderButton,
  LinkButton,
  Note,
  Page,
  Panel,
  Path,
  PersonRow,
  Row,
  Rule,
  Title,
} from "./kit";
import { awayText, bookingStage, clock, meetingText, moment, type SharedBooking } from "./model";
import { pathOf } from "./ride";
import { RouteMap } from "./route-map";
import { BOOKINGS_PATH, bookingPath } from "./routes";
import { useShareTrip } from "./share";

/** Share and emergency, in the header while a trip is near or under way. */
export function TripActions({ booking, onShare }: { booking: SharedBooking; onShare: () => void }) {
  const router = useRouter();
  return (
    <View className="flex-row">
      <HeaderButton label="Share trip" icon={Share2} onPress={onShare} />
      <HeaderButton
        danger
        label="Emergency help"
        icon={ShieldAlert}
        onPress={() => router.push(bookingPath(booking.id, "safety") as never)}
      />
    </View>
  );
}

export function SafetyButtons({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  return (
    <View className="flex-row gap-2">
      {booking.can_chat ? (
        <ContactButton
          outline
          label={booking.unread_messages ? `Chat (${booking.unread_messages})` : "Chat"}
          icon={MessageCircle}
          onPress={() => router.push(bookingPath(booking.id, "chat") as never)}
        />
      ) : null}
      <ContactButton outline label="Safety" icon={ShieldCheck} onPress={() => router.push(bookingPath(booking.id, "safety") as never)} />
    </View>
  );
}

function words(booking: SharedBooking): { title: string; detail: string; pill: string } {
  const eta = booking.eta_seconds === null ? "" : awayText(booking.eta_seconds);
  switch (bookingStage(booking)) {
    case "arrived":
      return { title: "Your driver is here", detail: booking.start.meeting_point, pill: "At pickup" };
    case "travelling":
      return {
        title: booking.current_town ? `At ${booking.current_town}` : "On the road",
        detail: `Your drop · ${booking.end.meeting_point}`,
        pill:
          booking.eta_seconds === null
            ? "On the way"
            : `${clock(new Date(new Date(booking.server_now).getTime() + booking.eta_seconds * 1000))} arrival`,
      };
    case "meeting":
      return { title: "Driver on the way", detail: booking.start.meeting_point, pill: eta ? `${eta} away` : "On the way" };
    default:
      return {
        title: "Not started yet",
        detail: `${booking.start.meeting_point} · ${moment(booking.start.planned_at)}`,
        pill: `Pickup ${clock(booking.start.planned_at)}`,
      };
  }
}

export function TrackPage({ booking, stale }: { booking: SharedBooking; stale: boolean }) {
  const router = useRouter();
  const share = useShareTrip(booking);
  const stage = bookingStage(booking);
  const travelling = stage === "travelling";
  const { title, detail, pill } = words(booking);
  const point = (stop: SharedBooking["start"]) => ({ latitude: stop.latitude, longitude: stop.longitude });
  const stops = pathOf(booking.stops);

  return (
    <Page
      title={travelling ? "Live trip" : "Meet your driver"}
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      actions={<TripActions booking={booking} onShare={share} />}
      map={
        <RouteMap
          start={point(booking.start)}
          end={point(booking.end)}
          polyline={booking.polyline}
          car={booking.car_position}
          label={pill}
          follow={travelling ? "car" : "pickup"}
          stops={stops}
        />
      }
    >
      <Panel className="gap-3.5 p-4 shadow-md">
        <Title detail={detail}>{title}</Title>
        {stale ? (
          <Note tone="warning" icon={WifiOff}>
            Reconnecting… Showing your last update.
          </Note>
        ) : null}
        {travelling ? (
          booking.next_town ? <Row icon={MapPin} title="Next stop" detail={booking.next_town} /> : null
        ) : booking.boarding_pin ? (
          <CodePanel
            title="Boarding PIN"
            detail={booking.seats > 1 ? `One PIN for your group of ${booking.seats}` : "Share only at pickup"}
            code={booking.boarding_pin}
          />
        ) : null}
        {travelling ? null : <Note icon={MapPin}>{meetingText(booking)}</Note>}
        {!travelling && booking.meeting_note ? <Note>{`From your driver: ${booking.meeting_note}`}</Note> : null}
        <Rule />
        <PersonRow person={booking.driver} />
        <CarRow car={booking.car} />
        <SafetyButtons booking={booking} />
      </Panel>
      <Panel>
        <Path stops={stops} />
      </Panel>
      {stage === "booked" || stage === "meeting" || stage === "arrived" ? (
        <LinkButton danger label="Cancel seats" onPress={() => router.push(bookingPath(booking.id, "cancel") as never)} />
      ) : null}
    </Page>
  );
}
