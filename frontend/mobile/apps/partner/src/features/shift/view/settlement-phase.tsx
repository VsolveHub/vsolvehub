import {
  attendanceIsDisputed,
  describeError,
  isStageTransitionNotAllowed,
  settlementAmountPaise,
  settlementPaymentLink,
  shiftSettlementClaim,
} from "@vsolve/query/native";
import { Badge, Button, ErrorState, Readout, Text, formatMoney, useT, useToast } from "@vsolve/mobile-ui";
import { Share, View } from "react-native";

import { usePartnerEngagementAmendments } from "@/features/engagement/queries";
import { BookingSupport } from "@/features/work-stack/view/booking-support";
import { Pictogram } from "@/features/work-stack/view/pictogram";

import { SETTLEMENT_STAYS_OPEN, settlementLabel } from "../model/shift-copy";
import { useConfirmDaySettled, type ShiftCommandScope, type ShiftDay } from "../queries";
import { ExtrasDisclosure } from "./evening-close";

/**
 * After the count is sent — what the customer said, what to collect, one tap when it is paid.
 *
 * The figure is the server's `amount_paise`: present workers at the day rate plus every extra both
 * sides accepted. Nothing here multiplies it out again. The tap records who tapped and nothing
 * else — wages are direct, daily and peer-to-peer, and Vsolve never holds them. One tap on its own
 * is "waiting for {customer}", never "paid".
 */

const TONE = { action: "action", info: "info", neutral: "neutral", warning: "warning", success: "success" } as const;

export function SettlementPhase({
  day,
  scope,
  canConfirm,
  canPropose,
  customerFirstName,
  engagementId,
}: {
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canConfirm: boolean;
  readonly canPropose: boolean;
  readonly customerFirstName: string;
  readonly engagementId: string;
}) {
  const t = useT();
  const confirm = useConfirmDaySettled(scope);
  const toast = useToast();

  const attendance = day.attendance;
  const settlement = day.settlement;
  const claim = shiftSettlementClaim(day);
  const wording = settlementLabel(claim, customerFirstName, t);
  const amountPaise = settlementAmountPaise(day);
  const link = settlementPaymentLink(day);
  const disputed = attendanceIsDisputed(day);
  const confirmed = attendance?.status === "CUSTOMER_CONFIRMED";
  const alreadyTapped = settlement?.supervisor_confirmed_at != null;

  const count =
    attendance === null || attendance.present_count === null
      ? ""
      : t("work.settlement.presentOfExpected", { present: attendance.present_count, expected: attendance.expected_count });
  const extras =
    settlement !== null && settlement.extras_paise > 0
      ? ` + ${t("work.settlement.extras", { amount: formatMoney(settlement.extras_paise) })}`
      : "";

  const share = async () => {
    if (link === null) return;
    try {
      await Share.share({ message: t("work.settlement.shareText", { amount: formatMoney(amountPaise ?? 0), link }) });
    } catch {
      toast.notify(t("work.settlement.shareFailed"));
    }
  };

  return (
    <View className="gap-4">
      <View className="gap-1">
        <View className="flex-row items-center gap-2">
          {claim === "settled" || confirmed ? <Pictogram name={claim === "settled" ? "done" : "yes"} size="sm" className="text-success-text" /> : null}
          <Text className="flex-1 text-lg font-semibold text-text">
            {disputed
              ? t("work.settlement.heading.disputed", { name: customerFirstName })
              : confirmed
                ? t("work.settlement.heading.confirmed", { name: customerFirstName, count, extras })
                : t("work.settlement.heading.sent", { name: customerFirstName, count })}
          </Text>
        </View>
        <View className="flex-row">
          <Badge tone={TONE[wording.tone]} dot>
            {wording.label}
          </Badge>
        </View>
      </View>

      {disputed ? (
        <>
          {attendance !== null && attendance.dispute_note.trim() !== "" ? (
            <Text className="text-sm text-warning-text">
              {t("work.settlement.customerSaid", { name: customerFirstName })} {attendance.dispute_note}
            </Text>
          ) : null}
          <Text className="text-sm text-text-secondary">{t("work.settlement.vsolveLooking")}</Text>
          <BookingSupport reference={engagementId} />
        </>
      ) : null}

      {amountPaise === null ? null : (
        <Readout
          label={claim === "settled" ? t("work.settlement.readout.paid") : t("work.settlement.readout.collect")}
          value={formatMoney(amountPaise)}
          tone={claim === "settled" ? "success" : "active"}
        />
      )}

      <PendingExtras engagementId={scope.engagementId} stageId={scope.stageId} customerFirstName={customerFirstName} />

      {claim === "settled" || amountPaise === null ? null : (
        <View className="gap-2">
          {link === null ? null : (
            <Button variant="secondary" onPress={() => void share()}>
              {t("work.settlement.shareUpi")}
            </Button>
          )}
          {alreadyTapped ? (
            <Text className="text-sm text-text-secondary">{t("work.settlement.youTapped", { name: customerFirstName })}</Text>
          ) : canConfirm ? (
            <Button
              size="lg"
              loading={confirm.isPending}
              loadingLabel={t("work.settlement.recording")}
              disabled={confirm.isPending}
              onPress={() => confirm.mutate()}
            >
              {t("work.settlement.gotPaid", { amount: formatMoney(amountPaise) })}
            </Button>
          ) : (
            <Text className="text-sm text-text-secondary">{t("work.settlement.cannotConfirm")}</Text>
          )}
          <Text className="text-xs text-text-muted">{t(SETTLEMENT_STAYS_OPEN)}</Text>
        </View>
      )}

      {confirm.isError ? <SettlementFailure error={confirm.error} /> : null}

      {claim === "settled" ? null : (
        <ExtrasDisclosure day={day} scope={scope} canPropose={canPropose} customerFirstName={customerFirstName} />
      )}
    </View>
  );
}

/** Extras asked for on this day, with where they stand. Read off the one amendment engine. */
function PendingExtras({
  engagementId,
  stageId,
  customerFirstName,
}: {
  readonly engagementId: string;
  readonly stageId: string;
  readonly customerFirstName: string;
}) {
  const query = usePartnerEngagementAmendments(engagementId);
  if (query.isPending || query.isError) return null;

  const mine = query.data.amendments.filter((amendment) => amendment.stage_id === stageId);
  if (mine.length === 0) return null;

  return (
    <View className="gap-1">
      {mine.map((amendment) => (
        <View key={amendment.id} className="flex-row items-center justify-between gap-2">
          <Text className="min-w-0 flex-1 text-sm text-text-secondary">
            {amendment.lines.map((line) => line.title).join(", ") || amendment.reason}
          </Text>
          <View className="flex-row items-center gap-2">
            <Text className="text-sm text-text">{formatMoney(amendment.delta_paise)}</Text>
            <ExtraBadge status={amendment.status} customerFirstName={customerFirstName} />
          </View>
        </View>
      ))}
    </View>
  );
}

function ExtraBadge({ status, customerFirstName }: { readonly status: string; readonly customerFirstName: string }) {
  const t = useT();
  switch (status) {
    case "ACCEPTED":
    case "APPLIED":
      return <Badge tone="success">{t("work.settlement.extra.accepted")}</Badge>;
    case "REJECTED":
      return <Badge tone="warning">{t("work.settlement.extra.rejected")}</Badge>;
    case "EXPIRED":
      return <Badge tone="warning">{t("work.settlement.extra.expired")}</Badge>;
    case "PROPOSED":
      return <Badge tone="info">{t("work.settlement.extra.waitingFor", { name: customerFirstName })}</Badge>;
    default:
      return <Badge tone="neutral">{status.replace(/[_-]+/g, " ").toLowerCase()}</Badge>;
  }
}

function SettlementFailure({ error }: { readonly error: unknown }) {
  const t = useT();
  const presentation = describeError(error, "mutation");
  if (isStageTransitionNotAllowed(error)) {
    return (
      <ErrorState
        title={t("work.settlement.nothingToSettle.title")}
        message={t("work.settlement.nothingToSettle.message")}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  return (
    <ErrorState title={presentation.title} message={presentation.message} severity={presentation.severity} reference={presentation.reference} />
  );
}
