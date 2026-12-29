import { useServerCountdown } from "@vsolve/query/native";
import { COLOR_TOKENS, Text, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { CalendarClock, Check, Clock, Lock, MapPin } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import type { Offer } from "../queries";

/** The server's `M1_ADDRESS_UNLOCK_MINUTES`: the address of a later visit opens this long before it. */
const ADDRESS_UNLOCK_MS = 120 * 60_000;

const CARD = "rounded-card border border-line bg-surface p-4";

function formatWhen(instant: string): string {
  return new Date(instant).toLocaleString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <View className="flex-row items-start gap-2.5">
      {icon}
      <Text className="min-w-0 flex-1 text-sm text-text-secondary">{children}</Text>
    </View>
  );
}

function Step({ state, label, note }: { state: "done" | "now" | "next"; label: string; note?: string }) {
  return (
    <View className="flex-row items-start gap-3">
      <View
        className={cn(
          "size-6 items-center justify-center rounded-full border-2",
          state === "done" && "border-success bg-success",
          state === "now" && "border-action bg-surface",
          state === "next" && "border-line bg-surface",
        )}
      >
        {state === "done" ? <Check size={14} color={COLOR_TOKENS.white} /> : null}
        {state === "now" ? <View className="size-2.5 rounded-full bg-action" /> : null}
      </View>
      <View className="min-w-0 flex-1">
        <Text className={cn("text-sm text-text", state !== "next" && "font-semibold")}>{label}</Text>
        {note !== undefined ? <Text className="text-xs text-text-muted">{note}</Text> : null}
      </View>
    </View>
  );
}

/** A job this Partner has taken, while the customer has not paid for it yet. */
export function AcceptedOffer({ offer }: { offer: Offer }) {
  const t = useT();
  const countdown = useServerCountdown(offer.payment_due_at, 1000);
  const holdEnded = countdown?.isExpired === true;
  const opensLater =
    offer.starts_at !== null && Date.parse(offer.starts_at) - Date.parse(offer.server_now) > ADDRESS_UNLOCK_MS;
  const icon = { size: 18, color: COLOR_TOKENS.textMuted };

  return (
    <View className="gap-3">
      <View className="items-center rounded-card border border-warning-line bg-warning-surface p-4">
        <Text className="text-center text-xs font-bold uppercase tracking-wide text-warning-text">
          {t(holdEnded ? "offers.accepted.checking" : "offers.accepted.waiting")}
        </Text>
        {countdown !== null && !holdEnded ? (
          <Text className="mt-1 text-4xl font-extrabold tabular-nums text-text">{countdown.display}</Text>
        ) : null}
        <Text className="mt-1 text-base font-bold text-text">{t("offers.accepted.doNotTravel")}</Text>
        {holdEnded ? null : (
          <Text className="text-center text-sm text-text-secondary">{t("offers.accepted.held")}</Text>
        )}
      </View>

      <View className={cn(CARD, "gap-2")}>
        <Text className="text-lg font-bold text-text">
          {offer.service_lines.map((line) => line.service_label).join(", ")}
        </Text>
        {offer.starts_at !== null ? <Fact icon={<CalendarClock {...icon} />}>{formatWhen(offer.starts_at)}</Fact> : null}
        {offer.estimated_duration_minutes !== null ? (
          <Fact icon={<Clock {...icon} />}>
            {t("offers.accepted.duration", { minutes: offer.estimated_duration_minutes })}
          </Fact>
        ) : null}
        {offer.approximate_area !== null ? <Fact icon={<MapPin {...icon} />}>{offer.approximate_area}</Fact> : null}
        <View className="mt-1 border-t border-line pt-3">
          <Fact icon={<Lock {...icon} />}>
            {t(opensLater ? "offers.accepted.addressLater" : "offers.accepted.addressAfterPayment")}
          </Fact>
        </View>
      </View>

      {offer.estimated_net !== null ? (
        <View className={cn(CARD, "gap-1")}>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="min-w-0 flex-1 text-sm font-bold text-text">{t("offers.card.youReceive")}</Text>
            <Text className="text-2xl font-extrabold text-text">{formatMoney(offer.estimated_net.amount_paise)}</Text>
          </View>
          {offer.estimated_gross !== null && offer.commission !== null ? (
            <Text className="text-xs text-text-muted">
              {t("offers.card.jobTotal")} {formatMoney(offer.estimated_gross.amount_paise)} −{" "}
              {t("offers.card.commission")} {formatMoney(offer.commission.amount_paise)}
            </Text>
          ) : null}
          <Text className="text-xs text-text-muted">{t("offers.card.estimateNote")}</Text>
        </View>
      ) : null}

      <View className={cn(CARD, "gap-3")}>
        <Step state="done" label={t("offers.accepted.step.accepted")} />
        <Step state="now" label={t("offers.accepted.step.pays")} note={t("offers.accepted.step.paysNote")} />
        <Step state="next" label={t("offers.accepted.step.go")} />
      </View>
    </View>
  );
}
