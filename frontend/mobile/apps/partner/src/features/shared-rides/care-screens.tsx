// D22 messages with one passenger, and D25 the safety centre.
import { COLOR_TOKENS, Text, useT, TripChat } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter, type Href } from "expo-router";
import { Flag, Phone, Send, Share2, ShieldAlert, ArrowLeft, Headset, Lock } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { openSupportCall } from "@/features/support/contact";

import { useDriverHome, useDriverRide, useDriverRides, useMessages, useSendMessage, type DriverRide } from "./api";
import {
  Action,
  Arrow,
  Caption,
  Heading,
  IconDisk,
  Line,
  Outline,
  Page,
  Panel,
  Row,
  Rows,
  Small,
  Title,
  useCount,
} from "./kit";
import { clock, dayOf, longDay, plateText, routeTitle } from "./model";
import { ReportSheet } from "./report-sheet";
import { OWNER } from "./routes";
import { call112, ShareSheet, SosSheet } from "./safety-sheets";

/** Sent in English, which every passenger reads; the button is in the driver's language. */
const QUICK = [
  { value: "On my way", label: "owner.text.11" },
  { value: "I’m here", label: "owner.text.12" },
  { value: "Running 5 minutes late", label: "owner.chat.late" },
] as const;

export function OwnerChatScreen({ bookingId, rideId }: { bookingId: string; rideId?: string }) {
  const t = useT();
  const n = useCount();
  const router = useRouter();
  const ride = useDriverRide(rideId ?? "").data;
  const found = ride?.passengers.find((each) => each.id === bookingId) ?? ride?.requests.find((each) => each.id === bookingId);
  const thread = useMessages(bookingId);
  const send = useSendMessage(bookingId);
  const [today] = useState(() => dayOf(Date.now()));
  const messages = (thread.data?.messages ?? []).map((message) => {
    const day = dayOf(message.created_at);
    return {
      id: message.id,
      mine: message.mine,
      body: message.body,
      time: clock(message.created_at),
      day: day === today ? t("owner.text.46") : longDay(day),
    };
  });
  const problem = send.isError
    ? describeError(send.error, "mutation").message
    : thread.isError
      ? describeError(thread.error, "read").message
      : null;

  return (
    <TripChat
      name={found?.person.name}
      fallbackTitle={t("owner.text.13")}
      photoUrl={found?.person.photo_url}
      subtitle={found ? `${routeTitle(found.from_town, found.to_town)} · ${n(found.seats, "seat")}` : undefined}
      back={{
        label: t("owner.text.43"),
        icon: <ArrowLeft size={22} color={COLOR_TOKENS.textLink} />,
        onPress: () => (router.canGoBack() ? router.back() : router.replace(OWNER.rides as Href)),
      }}
      action={{
        label: t("owner.v3.callSupport"),
        icon: <Headset size={21} color={COLOR_TOKENS.textLink} />,
        onPress: openSupportCall,
      }}
      privacy={{ icon: <Lock size={13} color={COLOR_TOKENS.textMuted} />, text: t("owner.chat.privacy") }}
      notices={problem ? <Text className="mt-2 text-center text-sm text-danger-text">{problem}</Text> : null}
      messages={messages}
      open={thread.data?.can_send ?? false}
      closedText={thread.data ? t("owner.text.22") : ""}
      quickReplies={QUICK.map(({ value, label }) => ({ value, label: t(label) }))}
      youLabel={t("owner.chat.you")}
      quickLabel={t("owner.text.14")}
      inputLabel={t("owner.text.200")}
      placeholder={t("owner.text.15")}
      send={{
        label: t("owner.text.203"),
        icon: (color) => <Send size={20} color={color} />,
        busy: send.isPending,
        run: (body, sent) => send.mutate(body, { onSuccess: sent }),
      }}
    />
  );
}

function Safety({ ride }: { ride: DriverRide | undefined }) {
  const t = useT();
  const [sheet, setSheet] = useState<"sos" | "share" | "report" | null>(null);
  const close = () => setSheet(null);
  return (
    <Page title={t("owner.text.19")} backTo={OWNER.home}>
      <View className="gap-3 overflow-hidden rounded-[18px] border border-danger-line/50 bg-surface p-4">
        <View pointerEvents="none" className="absolute inset-0 bg-danger-surface/40" />
        <IconDisk icon={ShieldAlert} tone="bad" />
        <Title detail={t("owner.text.20")}>{t("owner.text.24")}</Title>
        <Action danger label={t("owner.text.180")} onPress={() => setSheet("sos")} />
        <Outline icon={Phone} label={t("owner.text.181")} onPress={call112} />
      </View>
      <Rows>
        {[
          <Row key="share" icon={Share2} title={t("owner.v3.shareTrip")} detail={t("owner.v3.shareTripDetail")} end={<Arrow />} onPress={() => setSheet("share")} />,
          <Row key="support" icon={Phone} title={t("owner.v3.callSupport")} detail={t("owner.v3.callSupportDetail")} end={<Arrow />} onPress={openSupportCall} />,
          <Row key="report" icon={Flag} title={t("owner.v3.reportPassenger")} detail={t("owner.v3.reportDetail")} end={<Arrow />} onPress={() => setSheet("report")} />,
        ]}
      </Rows>
      <Panel>
        <Caption>{t("owner.v3.tripDetails")}</Caption>
        {ride ? (
          <>
            <Heading>{routeTitle(ride.from_town, ride.to_town)}</Heading>
            <Line label={t("owner.text.1")} value={plateText(ride.car_registration)} />
            <Line label={t("owner.v3.tripId")} value={`#${ride.code}`} />
          </>
        ) : (
          <Small>{t("owner.text.33")}</Small>
        )}
      </Panel>
      <SosSheet ride={ride} open={sheet === "sos"} onClose={close} />
      <ShareSheet ride={ride} open={sheet === "share"} onClose={close} />
      <ReportSheet people={sheet === "report" ? (ride?.passengers ?? []) : null} onClose={close} />
    </Page>
  );
}

/** About the trip it was opened from, else the one under way, the next one, or the last one. */
export function OwnerSafetyScreen({ rideId }: { rideId?: string }) {
  const home = useDriverHome().data;
  const last = useDriverRides("past").data?.[0];
  const id = rideId ?? home?.live_ride?.id ?? home?.next_ride?.id ?? last?.id ?? "";
  return <Safety ride={useDriverRide(id).data} />;
}
