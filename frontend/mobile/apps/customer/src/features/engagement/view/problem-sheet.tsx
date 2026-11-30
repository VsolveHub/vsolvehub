// Ported from frontend/apps/customer/features/engagement/view/problem-sheet.tsx
import { COLOR_TOKENS, ConfirmAction, Sheet, Text, formatMoney } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useCancelBooking, useConfirmCrewArrival, useRateCardState, useReportCrewNoShow } from "@/features/crew/queries";
import { CashDemandReport } from "@/features/shift-day/view/cash-demand-report";
import { SUPPORT } from "@/lib/support";

/**
 * "⚠ Problem" on a crew booking: nobody came, the crew asked for more money, a safety issue, or
 * cancel — each one tap from the hub, each with the consequence said before it happens.
 */
export interface ProblemSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  engagementId: string;
  requirementId: string;
  firstDayStageId: string | null;
  canRecordFirstDay: boolean;
  onDone: () => void;
}

type Tile = "nobody_came" | "cash" | "safety" | "cancel" | null;

const SUPPORT_HREF = SUPPORT.phone ? SUPPORT.phone.telHref : `mailto:${SUPPORT.email}`;
const SUPPORT_LABEL = SUPPORT.phone ? "Call support" : "Email support";

export function ProblemSheet({
  open,
  onOpenChange,
  engagementId,
  requirementId,
  firstDayStageId,
  canRecordFirstDay,
  onDone,
}: ProblemSheetProps) {
  const [tile, setTile] = useState<Tile>(null);
  const noShow = useReportCrewNoShow();
  const arrival = useConfirmCrewArrival();
  const cancel = useCancelBooking();
  const rateQuery = useRateCardState(requirementId, canRecordFirstDay);
  const [confirmingNoShow, setConfirmingNoShow] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const feeAmountLabel =
    rateQuery.data?.booking_fee != null
      ? formatMoney(rateQuery.data.booking_fee.amount_paise)
      : "Your booking fee";

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) setTile(null);
  }

  return (
    <Sheet open={open} onOpenChange={close} title="What's the problem?">
      {tile === null ? (
        <View className="gap-2 pb-2">
          {canRecordFirstDay ? <TileButton label="Nobody came" onPress={() => setTile("nobody_came")} /> : null}
          <TileButton label="Crew asked for more money" onPress={() => setTile("cash")} />
          <TileButton label="Safety issue" onPress={() => setTile("safety")} />
          <TileButton label="Cancel booking" onPress={() => setTile("cancel")} />
          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL(SUPPORT_HREF)}
            className="min-h-14 flex-row items-center rounded-card border border-line bg-surface px-4 py-3 active:bg-surface-hover"
          >
            <Text className="text-sm font-semibold text-text">{SUPPORT_LABEL}</Text>
          </Pressable>
        </View>
      ) : tile === "nobody_came" ? (
        <View className="gap-3 pb-2">
          <Text className="text-sm leading-6 text-text-secondary">
            {`${feeAmountLabel} refunded and we find another crew at the same rate.`}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmingNoShow(true)}
            disabled={noShow.isPending || arrival.isPending}
            className={`min-h-11 items-center justify-center rounded-control border border-danger-line bg-danger-surface px-4 ${
              noShow.isPending || arrival.isPending ? "opacity-60" : ""
            }`}
          >
            <Text className="text-sm font-semibold text-danger-text">Nobody came</Text>
          </Pressable>
          <ConfirmAction
            open={confirmingNoShow}
            onOpenChange={setConfirmingNoShow}
            title="Nobody came?"
            consequence={`${feeAmountLabel} refunded and we find another crew at the same rate.`}
            confirmLabel="Nobody came"
            cancelLabel="Go back"
            onConfirm={() => {
              noShow.mutate({ requirementId }, { onSuccess: onDone });
              setConfirmingNoShow(false);
              close(false);
            }}
            pending={noShow.isPending}
            destructive
          />
        </View>
      ) : tile === "cash" ? (
        <CashDemandReport
          engagementId={engagementId}
          stageId={firstDayStageId}
          amendmentHref="#amendments"
          className="pb-2"
        />
      ) : tile === "safety" ? (
        <View className="gap-3 pb-2">
          <Text className="text-sm leading-6 text-text-secondary">
            {SUPPORT.phone
              ? "Call us now and we will deal with it directly — this is not something to report in the app."
              : "Write to us now with your booking reference and we will deal with it directly."}
          </Text>
          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL(SUPPORT_HREF)}
            className="min-h-11 items-center justify-center rounded-control bg-action px-4"
          >
            <Text className="text-sm font-semibold text-action-text">{SUPPORT_LABEL}</Text>
          </Pressable>
          <Text className="text-xs text-text-muted">For immediate danger, call 112 (emergency services) first.</Text>
        </View>
      ) : (
        <View className="gap-3 pb-2">
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmingCancel(true)}
            disabled={cancel.isPending}
            className={`min-h-11 items-center justify-center rounded-control border border-danger-line bg-danger-surface px-4 ${
              cancel.isPending ? "opacity-60" : ""
            }`}
          >
            <Text className="text-sm font-semibold text-danger-text">Cancel this booking</Text>
          </Pressable>
          <ConfirmAction
            open={confirmingCancel}
            onOpenChange={setConfirmingCancel}
            title="Cancel this booking?"
            consequence="Your booking fee is refunded in full outside the free-cancellation window, and forfeits in part inside it — we will tell you which applies once you confirm."
            confirmLabel="Cancel booking"
            cancelLabel="Go back"
            pending={cancel.isPending}
            destructive
            onConfirm={() => {
              cancel.mutate({ requirementId }, { onSuccess: onDone });
              setConfirmingCancel(false);
              close(false);
            }}
          />
        </View>
      )}
    </Sheet>
  );
}

function TileButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="min-h-14 flex-row items-center justify-between rounded-card border border-line bg-surface px-4 py-3 active:bg-surface-hover"
    >
      <Text className="text-sm font-semibold text-text">{label}</Text>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path d="m9 18 6-6-6-6" stroke={COLOR_TOKENS.textMuted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}
