// C18 chat, C19 safety and C27 help, for one booking.
import { Button, COLOR_TOKENS, Field, FluidTextInput, Select, Text, useConfirm, TripChat, PALETTE } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import {
  ArrowLeft,
  Check,
  Flag,
  Headset,
  Phone,
  Send,
  Share2,
  ShieldAlert,
  BadgeCheck,
  Lock,
  ShieldCheck,
} from "lucide-react-native";
import { useState } from "react";
import { Linking, View } from "react-native";
import { useMutation } from "@tanstack/react-query";

import { goBackOr } from "@/features/rides/go-back";
import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { raiseSharedSos, useMessages, useProblem, useSendMessage } from "./api";
import { BookingSummary, WithBooking } from "./booking-parts";
import {
  Arrow,
  Caption,
  CheckRow,
  Heading,
  Line,
  Note,
  Page,
  Panel,
  Result,
  Row,
  Rule,
  Title,
} from "./kit";
import { PROBLEMS, clock, dayOf, dayText, routeTitle, type ProblemKind, type SharedBooking } from "./model";
import { BOOKINGS_PATH, bookingPath } from "./routes";
import { useShareTrip } from "./share";
import { callSupport } from "./support-sheet";

const EMERGENCY = "112";
const QUICK_REPLIES = [
  { value: "On my way", label: "On my way" },
  { value: "I’m here", label: "I’m here" },
  { value: "Running 5 minutes late", label: "Running 5 minutes late" },
] as const;

function Chat({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  const thread = useMessages(booking.id);
  const send = useSendMessage(booking.id);
  const [today] = useState(() => dayOf(Date.now()));
  const messages = (thread.data?.messages ?? []).map((message) => {
    const day = dayOf(message.created_at);
    return {
      id: message.id,
      mine: message.mine,
      body: message.body,
      time: clock(message.created_at),
      day: day === today ? "Today" : dayText(day),
    };
  });
  const problem = send.isError
    ? describeError(send.error, "mutation").message
    : thread.isError
      ? describeError(thread.error, "read").message
      : null;

  return (
    <TripChat
      name={booking.driver.name}
      fallbackTitle="Driver chat"
      photoUrl={booking.driver.photo_url}
      badge={<BadgeCheck size={15} color={PALETTE.navy[500]} fill={PALETTE.navy[50]} />}
      subtitle={[[booking.car.colour, booking.car.name].filter(Boolean).join(" "), booking.car.registration]
        .filter(Boolean)
        .join(" · ")}
      back={{
        label: "Back",
        icon: <ArrowLeft size={22} color={COLOR_TOKENS.textLink} />,
        onPress: () => goBackOr(router, bookingPath(booking.id) as never),
      }}
      action={{
        label: "Safety",
        icon: <ShieldCheck size={21} color={COLOR_TOKENS.textLink} />,
        onPress: () => router.push(bookingPath(booking.id, "safety") as never),
      }}
      privacy={{
        icon: <Lock size={13} color={COLOR_TOKENS.textMuted} />,
        text: "Phone numbers stay private. Chat closes when the trip ends.",
      }}
      notices={problem ? <Text className="mt-2 text-center text-sm text-danger-text">{problem}</Text> : null}
      messages={messages}
      // Until the thread is read, the box stays: most bookings can still send.
      open={thread.data?.can_send ?? true}
      closedText="This chat is closed."
      quickReplies={QUICK_REPLIES}
      quickLabel="Quick replies"
      inputLabel="Message"
      placeholder="Message"
      send={{
        label: "Send",
        icon: (color) => <Send size={20} color={color} />,
        busy: send.isPending,
        run: (body, sent) => send.mutate(body, { onSuccess: sent }),
      }}
    />
  );
}

export function ChatScreen({ id }: { id: string }) {
  return <WithBooking id={id} title="Driver chat">{(booking) => <Chat booking={booking} />}</WithBooking>;
}

/** The phone's last known place, if it has one. Never waits for a new fix: help comes first. */
async function lastPlace() {
  try {
    if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
    const last = await Location.getLastKnownPositionAsync();
    return last ? { latitude: last.coords.latitude, longitude: last.coords.longitude } : null;
  } catch {
    return null;
  }
}

function Safety({ booking }: { booking: SharedBooking }) {
  const router = useRouter();
  const confirm = useConfirm();
  const share = useShareTrip(booking);
  const sos = useMutation({ mutationFn: async () => raiseSharedSos(booking.id, await lastPlace()) });
  const [shown, setShown] = useState(false);
  const call = () => void Linking.openURL(`tel:${EMERGENCY}`);

  const ask = async () => {
    const yes = await confirm({
      title: "Send SOS?",
      message: "VSolve support will be alerted at once, with your trip and last known location.",
      confirmLabel: "Send SOS",
      destructive: true,
    });
    if (!yes) return;
    sos.mutate(undefined, { onSettled: () => setShown(true) });
  };

  return (
    <Page title="Safety centre" backTo={bookingPath(booking.id)} bookingId={booking.id}>
      <Panel className="border-danger-line bg-danger-surface">
        <View className="size-10 items-center justify-center rounded-full bg-surface">
          <ShieldAlert size={20} strokeWidth={1.85} color={COLOR_TOKENS.dangerText} />
        </View>
        <Title detail="Send your trip details and last known location to the safety team.">Need urgent help?</Title>
        <MainButton destructive loading={sos.isPending} onPress={() => void ask()}>
          Emergency SOS
        </MainButton>
        <Button variant="outline" size="lg" block icon={<Phone size={18} color={COLOR_TOKENS.textLink} />} onPress={call}>
          {`Call ${EMERGENCY}`}
        </Button>
      </Panel>
      <Panel>
        <Row icon={Share2} title="Share trip" detail="Send your route and vehicle details" end={<Arrow />} onPress={share} />
        <Rule />
        <Row icon={Headset} title="Call support" detail="For help during your trip" end={<Arrow />} onPress={callSupport} />
        <Rule />
        <Row
          icon={Flag}
          title="Report a driver"
          detail="Tell us what happened"
          end={<Arrow />}
          onPress={() => router.push(bookingPath(booking.id, "help") as never)}
        />
      </Panel>
      <Panel>
        <Caption>Trip details</Caption>
        <Heading>{routeTitle(booking.start.town, booking.end.town)}</Heading>
        <Line label="Vehicle" value={booking.car.registration || booking.car.name} />
        <Line label="Trip ID" value={`#${booking.code}`} />
      </Panel>
      <Sheet
        open={shown}
        onOpenChange={setShown}
        title={sos.isError ? "SOS not sent" : "SOS sent"}
        description={sos.isError ? describeError(sos.error, "mutation").message : "VSolve support has been alerted."}
        footer={
          <View className="gap-2">
            <MainButton destructive onPress={call}>
              {`Call ${EMERGENCY}`}
            </MainButton>
            <Button variant="ghost" block onPress={() => setShown(false)}>
              Close
            </Button>
          </View>
        }
      />
    </Page>
  );
}

export function SafetyScreen({ id }: { id: string }) {
  return <WithBooking id={id} title="Safety centre">{(booking) => <Safety booking={booking} />}</WithBooking>;
}

/** C27. A report about the driver, or a dispute about a charge. */
function Help({ booking, dispute }: { booking: SharedBooking; dispute: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<ProblemKind>(dispute ? "MISSED_PICKUP" : "BEHAVIOUR");
  const [details, setDetails] = useState("");
  const [block, setBlock] = useState(false);
  const [short, setShort] = useState(false);
  const send = useProblem(booking.id, dispute);

  if (send.data) {
    return (
      <Page
        title="Help & report"
        backTo={BOOKINGS_PATH}
        footer={
          <MainButton onPress={() => router.replace(BOOKINGS_PATH as never)}>
            Done
          </MainButton>
        }
      >
        <Result
          icon={Check}
          title="Report received"
          detail={`Reference ${send.data.code} · We’ll follow up in Notifications.${block ? " Driver blocked." : ""}`}
        />
      </Page>
    );
  }

  const submit = () => {
    if (details.trim().length < 4) {
      setShort(true);
      return;
    }
    send.mutate({ kind, details: details.trim(), block });
  };

  return (
    <Page
      title="Help & report"
      backTo={bookingPath(booking.id)}
      footer={
        <MainButton loading={send.isPending} onPress={submit}>
          Send report
        </MainButton>
      }
    >
      <Title>{dispute ? "Dispute a charge" : "How can we help?"}</Title>
      <BookingSummary booking={booking} />
      {send.isError ? <Note tone="danger">{describeError(send.error, "mutation").message}</Note> : null}
      <Panel>
        <Field label="Reason" showOptional={false}>
          <Select options={PROBLEMS} value={kind} onChange={(event) => setKind(event.target.value as ProblemKind)} />
        </Field>
        <Text className="text-sm font-semibold text-text">What happened?</Text>
        <FluidTextInput
          accessibilityLabel="What happened?"
          value={details}
          onChangeText={(next) => {
            setDetails(next);
            setShort(false);
          }}
          multiline
          maxLength={1000}
          placeholder="Describe the issue"
          placeholderTextColor={COLOR_TOKENS.textMuted}
          textAlignVertical="top"
          className="min-h-28 rounded-[16px] border border-line bg-surface p-3 text-base text-text"
        />
        {short ? <Text accessibilityRole="alert" className="text-sm text-danger-text">Tell us a little about what happened.</Text> : null}
        <CheckRow label="Block this driver" detail="You won’t see their rides again." on={block} onChange={setBlock} />
      </Panel>
      <Row icon={Headset} title="Call support" end={<Arrow />} onPress={callSupport} />
    </Page>
  );
}

export function HelpScreen({ id, dispute }: { id: string; dispute: boolean }) {
  return (
    <WithBooking id={id} title="Help & report">
      {(booking) => <Help booking={booking} dispute={dispute && booking.can_dispute} />}
    </WithBooking>
  );
}
