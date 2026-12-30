// The sheets behind the red shield and the share button: on the pickup, the live trip and the
// safety centre alike.
import { Sheet, Text, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { Copy, Phone, Share2, ShieldAlert, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Linking, Share, View } from "react-native";

import { raiseDriverSos, type DriverRide } from "./api";
import { Action, Heading, Line, LinkButton, Note, Outline, Panel, Result, Small } from "./kit";
import { moment, plateText, routeTitle } from "./model";
import { isUnderWay } from "./ride-card";
import { currentPlace } from "./use-trip-position";

export const call112 = () => void Linking.openURL("tel:112");

/** Asks once more, then alerts support. Away from a trip the server refuses it, so 112 is offered. */
export function SosSheet({ ride, open, onClose }: { ride: DriverRide | undefined; open: boolean; onClose: () => void }) {
  const t = useT();
  const sos = useMutation({
    mutationFn: async (id: string) => raiseDriverSos(id, await currentPlace().catch(() => null)),
  });
  const close = () => {
    sos.reset();
    onClose();
  };
  if (!open) return null;
  const live = ride !== undefined && isUnderWay(ride);
  const reached = ride ? [...ride.stops].reverse().find((stop) => stop.arrived_at !== null) : undefined;
  return (
    <Sheet
      open
      onOpenChange={(next) => !next && close()}
      title={t("owner.text.180")}
      footer={
        <View className="gap-2.5">
          {sos.isSuccess ? (
            <Action label={t("owner.v3.close")} onPress={close} />
          ) : (
            <>
              {live ? <Action danger label={t("owner.text.18")} busy={sos.isPending} onPress={() => sos.mutate(ride.id)} /> : null}
              <Outline icon={Phone} label={t("owner.text.181")} onPress={call112} />
            </>
          )}
        </View>
      }
    >
      <View className="gap-3 pb-3">
        {sos.isSuccess ? (
          <Result icon={ShieldCheck} title={t("owner.sos.sent")} detail={t("owner.sos.sentDetail")} />
        ) : (
          <>
            <Note tone="danger" icon={ShieldAlert}>{t(live ? "owner.text.17" : "owner.sos.notLive")}</Note>
            {sos.isError ? <Note tone="danger">{describeError(sos.error, "mutation").message}</Note> : null}
            {ride ? (
              <>
                <Heading>{routeTitle(ride.from_town, ride.to_town)}</Heading>
                <Line label={t("owner.text.1")} value={plateText(ride.car_registration)} />
                <Line label={t("owner.sos.lastLocation")} value={reached?.meeting_point ?? t("owner.sos.withAlert")} />
              </>
            ) : null}
          </>
        )}
      </View>
    </Sheet>
  );
}

/** The trip in one line, to copy or to send from the phone's own share menu. */
export function ShareSheet({ ride, open, onClose }: { ride: DriverRide | undefined; open: boolean; onClose: () => void }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  if (!open) return null;
  const close = () => {
    setCopied(false);
    onClose();
  };
  const text = ride
    ? `#${ride.code} · ${routeTitle(ride.from_town, ride.to_town)} · ${moment(ride.departs_at)} · ${ride.car_name} · ${plateText(ride.car_registration)}`
    : "";
  return (
    <Sheet
      open
      onOpenChange={(next) => !next && close()}
      title={t("owner.v3.shareTrip")}
      footer={
        ride ? (
          <View className="gap-[5px]">
            <LinkButton icon={Share2} label={t("owner.share.send")} onPress={() => void Share.share({ message: text }).catch(() => undefined)} />
            <Action
              icon={Copy}
              label={t(copied ? "owner.share.copied" : "owner.share.copy")}
              onPress={() => void Clipboard.setStringAsync(text).then(() => setCopied(true)).catch(() => undefined)}
            />
          </View>
        ) : (
          <Action label={t("owner.v3.close")} onPress={close} />
        )
      }
    >
      <View className="gap-3 pb-3">
        {ride ? (
          <>
            <Panel>
              <Text className="text-sm text-text">{text}</Text>
            </Panel>
            <Small>{t("owner.share.private")}</Small>
          </>
        ) : (
          <Note>{t("owner.share.none")}</Note>
        )}
      </View>
    </Sheet>
  );
}
