import {
  describeError,
  isShiftDayNotStarted,
  isStageTransitionNotAllowed,
  shiftDayStartsOn,
} from "@vsolve/query/native";
import { Button, ErrorState, Text, buttonStyles, useT } from "@vsolve/mobile-ui";
import { Linking, Pressable, View } from "react-native";

import type { Engagement } from "@/features/engagement/queries";
import { Pictogram } from "@/features/work-stack/view/pictogram";

import { DAY_ONE_EARNS_FEE } from "../model/shift-copy";
import { useConfirmShiftArrival, type ShiftCommandScope, type ShiftDay } from "../queries";

/**
 * Day of, before arrival — where to go, who is going, one tap when there.
 *
 * Non-OTP arrival is the ordinary path, not a fallback: a person who was there says so and the
 * server stamps the time. On day one that same tap earns Vsolve's booking fee, so the button
 * reports nothing until the server answers. The address and phone come off the engagement,
 * released once the fee is verified; until then the block says so.
 */

export function addressLine(address: Engagement["site_address"]): string {
  if (address === null) return "";
  return [address.line1, address.line2, address.landmark, address.locality, address.city]
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(", ");
}

/** The server's route to the Customer's pin; a search for the text only if it sent none. */
export function mapsHref(address: Engagement["site_address"]): string {
  if (address?.directions_url) return address.directions_url;
  const query = [addressLine(address), address?.postal_code ?? ""].filter((part) => part !== "").join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function SiteRow({ engagement }: { readonly engagement: Engagement | null }) {
  const t = useT();
  const address = engagement?.site_address ?? null;
  const contact = engagement?.customer_contact ?? null;
  const line = addressLine(address);

  if (line === "" && contact === null) {
    return <Text className="text-sm text-text-secondary">{t("work.morning.addressLocked")}</Text>;
  }

  return (
    <View className="flex-row items-center gap-2">
      <Pictogram name="site" size="sm" className="text-text-muted" />
      <Text className="min-w-0 flex-1 text-sm font-semibold text-text">
        {line === "" ? t("work.morning.addressPending") : line}
      </Text>
      {line === "" ? null : (
        <Pressable
          accessibilityRole="button"
          className={buttonStyles({ variant: "outline", size: "sm" })}
          onPress={() => void Linking.openURL(mapsHref(address))}
        >
          <Text className="text-xs font-semibold text-text">{t("work.engagementJob.map")}</Text>
        </Pressable>
      )}
      {contact === null || contact.phone.trim() === "" ? null : (
        <Pressable
          accessibilityRole="button"
          className={buttonStyles({ variant: "outline", size: "sm" })}
          onPress={() => void Linking.openURL(`tel:${contact.phone}`)}
        >
          <Text className="text-xs font-semibold text-text">{t("work.engagementJob.call")}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function MorningPhase({
  day,
  scope,
  canConfirm,
  engagement,
}: {
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canConfirm: boolean;
  readonly engagement: Engagement | null;
}) {
  const t = useT();
  const confirm = useConfirmShiftArrival(scope);
  const names = day.crew.map((member) => member.display_name).join(", ");
  // The server decides "today" in India time. Before the day there is nothing to tap: say when
  // it starts. A refusal for the same reason (the screen was open past midnight, or the day
  // moved) is the same state, not an error to paint red.
  const refusedAsEarly = confirm.isError && isShiftDayNotStarted(confirm.error);
  const upcoming = day.day_state === "upcoming" || refusedAsEarly;
  const startsOn = dateLabel(shiftDayStartsOn(confirm.error) ?? day.scheduled_on);

  return (
    <View className="gap-4">
      <SiteRow engagement={engagement} />
      <Text className="text-sm text-text-secondary">
        <Text className="font-semibold text-text">{t("work.morning.crewLabel")}</Text> {names}
      </Text>

      {upcoming ? (
        <View className="gap-1 rounded-card border border-info-line bg-info-surface p-4">
          {startsOn === null ? null : (
            <Text className="text-base font-semibold text-info-text">{t("work.morning.upcoming.title", { date: startsOn })}</Text>
          )}
          <Text className="text-sm leading-6 text-text-secondary">{t("work.morning.upcoming.message")}</Text>
        </View>
      ) : canConfirm ? (
        <Button
          size="lg"
          loading={confirm.isPending}
          loadingLabel={t("work.settlement.recording")}
          disabled={confirm.isPending}
          onPress={() => confirm.mutate()}
        >
          {t("work.morning.reached")}
        </Button>
      ) : (
        <Text className="text-sm text-text-secondary">{t("work.morning.cannotConfirm")}</Text>
      )}

      {day.position === 1 && !upcoming ? <Text className="text-xs text-text-muted">{t(DAY_ONE_EARNS_FEE)}</Text> : null}

      {confirm.isError && !refusedAsEarly ? <ArrivalFailure error={confirm.error} /> : null}
    </View>
  );
}

/** "Fri 11 Dec" from "2026-12-11", read as a calendar date (never shifted by the phone's zone). */
function dateLabel(iso: string | null): string | null {
  const match = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (match === null) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .format(date)
    .replace(",", "");
}

function ArrivalFailure({ error }: { readonly error: unknown }) {
  const t = useT();
  const presentation = describeError(error, "mutation");
  if (isStageTransitionNotAllowed(error)) {
    return (
      <ErrorState
        title={t("work.morning.notReady.title")}
        message={t("work.morning.notReady.message")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  return (
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
  );
}
