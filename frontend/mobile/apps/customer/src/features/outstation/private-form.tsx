// C28 the whole cab: where from and to, stops on the way, when, and the way back.
import { COLOR_TOKENS, useToast } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { ArrowRight, CalendarClock, CalendarDays, MapPin, MapPinOff, Plus, ShieldCheck, Wallet, X } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { LineClamp } from "@/features/rides/line-clamp";
import { useAvailability } from "@/features/rides/queries";
import { MainButton } from "@/features/pickup-drop";

import { PlaceFields } from "./home";
import { Arrow, Between, HeaderButton, LinkButton, Note, Page, Panel, Row, Segments, Small } from "./kit";
import { MAX_PRIVATE_STOPS, aheadText, moment } from "./model";
import { PlaceSheet } from "./place-sheet";
import { CARS_PATH, OUTSTATION_HOME } from "./routes";
import { removeStop, useOutstation, type PlaceSlot } from "./store";
import { TimeSheet, type TimeSheetFor } from "./time-sheet";

const WAYS = [
  { value: "one", label: "One way" },
  { value: "round", label: "Round trip" },
] as const;

export function PrivateFormScreen() {
  const router = useRouter();
  const toast = useToast();
  const { from, to, stops, leaveAt, roundTrip, returnAt, set } = useOutstation();
  const [slot, setSlot] = useState<PlaceSlot | null>(null);
  const [when, setWhen] = useState<TimeSheetFor | null>(null);
  const availability = useAvailability(from);
  const away = availability.data ? availability.data.outstation.length === 0 : false;

  const ahead = availability.data?.book_ahead;

  const next = () => {
    if (!from) return setSlot("from");
    if (!to) return setSlot("to");
    if (roundTrip && returnAt === null) {
      toast.notify("Choose when you’ll come back.", "info");
      return setWhen("return");
    }
    router.push(CARS_PATH as never);
  };

  return (
    <Page
      title="Private trip"
      backTo={OUTSTATION_HOME}
      footer={
        away ? (
          <MainButton icon={<MapPin size={18} color={COLOR_TOKENS.actionText} />} onPress={() => setSlot("from")}>
            Change pickup
          </MainButton>
        ) : (
          <MainButton icon={<ArrowRight size={18} color={COLOR_TOKENS.actionText} />} onPress={next}>
            Choose your car
          </MainButton>
        )
      }
    >
      {away ? (
        <Note tone="warning" icon={MapPinOff}>
          Outstation isn’t available from this pickup yet. Choose another pickup.
        </Note>
      ) : null}
      <Segments
        label="Trip"
        options={WAYS}
        chosen={roundTrip ? "round" : "one"}
        onChoose={(value) => set({ roundTrip: value === "round" })}
      />
      <Panel>
        <PlaceFields onChoose={setSlot} />
        {stops.map((stop, at) => (
          <Between key={`${stop.latitude},${stop.longitude}`}>
            <View className="min-w-0 flex-1">
              <LineClamp className="text-base font-bold text-text">{stop.name}</LineClamp>
              <Small>{`Stop ${at + 1}`}</Small>
            </View>
            <HeaderButton label={`Remove stop ${at + 1}`} icon={X} onPress={() => removeStop(at)} />
          </Between>
        ))}
        {stops.length < MAX_PRIVATE_STOPS ? (
          <LinkButton label="Add a stop" icon={Plus} onPress={() => setSlot("stop")} />
        ) : null}
      </Panel>
      <Panel>
        <Row
          icon={CalendarDays}
          title="Leave"
          detail={leaveAt === null ? "Now" : moment(new Date(leaveAt).toISOString())}
          end={<Arrow />}
          onPress={() => setWhen("leave")}
        />
        {roundTrip ? (
          <Row
            icon={CalendarClock}
            title="Return"
            detail={returnAt === null ? "Choose a time" : moment(new Date(returnAt).toISOString())}
            end={<Arrow />}
            onPress={() => setWhen("return")}
          />
        ) : null}
      </Panel>
      <Note icon={ShieldCheck}>
        {`Leave now, or book ${ahead ? `${aheadText(ahead)} ahead` : "ahead"}. A verified taxi captain drives your group.`}
      </Note>
      <Panel>
        <Row icon={Wallet} title="Pay the captain" detail="Cash or UPI at the end of the trip" />
      </Panel>
      <PlaceSheet slot={slot} onClose={() => setSlot(null)} />
      <TimeSheet kind={when} ahead={ahead} onClose={() => setWhen(null)} />
    </Page>
  );
}
