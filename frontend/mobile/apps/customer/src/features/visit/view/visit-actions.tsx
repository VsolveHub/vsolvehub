// Ported from frontend/apps/customer/features/visit/view/visit-actions.tsx
import { describeError } from "@vsolve/query/native";
import { Button, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import {
  canCancel,
  canReschedule,
  isChoosingAfterHandBack,
  rescheduleBlockedReason,
  useAllowMoreTime,
  type Visit,
} from "../queries";
import { CancelVisitSheet } from "./cancel-visit-sheet";
import { RescheduleVisitSheet } from "./reschedule-visit-sheet";
import { isVisitLate } from "./visit-status";

function clock(iso: string | null | undefined): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(at);
}

/**
 * What the customer is asked to decide about a late or handed-back visit (owner decision,
 * 1 December 2026). The server decides which question is open; waiting, a new time and a refund
 * are always free here, because the delay was the professional's.
 */
function LateChoice({ visit }: { visit: Visit }) {
  const allow = useAllowMoreTime();
  const name = visit.partner_display_name?.trim() || "Your professional";
  const pending = visit.more_time?.pending ?? null;

  if (pending) {
    return (
      <View className="gap-3 rounded-control border border-warning-line bg-warning-surface p-4">
        <Text className="text-base font-bold text-text">{`${name} can reach you by ${clock(pending.arrive_by)}. Will you wait?`}</Text>
        <Text className="text-sm leading-6 text-text-secondary">
          {pending.expires_at
            ? `Please answer by ${clock(pending.expires_at)}. If you would rather not wait, pick a new time for free or cancel for a full refund.`
            : "If you would rather not wait, pick a new time for free or cancel for a full refund."}
        </Text>
        <Button
          loading={allow.isPending}
          loadingLabel="Saving"
          onPress={() => allow.mutate({ bookingId: visit.id, requestId: pending.id })}
        >
          Yes, I will wait
        </Button>
        {allow.error ? (
          <Text className="text-sm text-danger-text">{describeError(allow.error, "mutation").message}</Text>
        ) : null}
      </View>
    );
  }

  if (isChoosingAfterHandBack(visit)) {
    return (
      <View className="gap-2 rounded-control border border-warning-line bg-warning-surface p-4">
        <Text className="text-base font-bold text-text">Your professional cannot come</Text>
        <Text className="text-sm leading-6 text-text-secondary">
          {`Pick a new time for free, or get a full refund. If you do not choose by ${clock(visit.customer_choice_until)}, we refund you in full automatically.`}
        </Text>
      </View>
    );
  }

  if (isVisitLate(visit)) {
    const arrivingBy = visit.more_time?.arriving_by ?? null;
    return (
      <View className="gap-2 rounded-control border border-warning-line bg-warning-surface p-4">
        <Text className="text-base font-bold text-text">
          {arrivingBy ? `${name} is running late, now arriving by ${clock(arrivingBy)}` : `${name} is running late`}
        </Text>
        <Text className="text-sm leading-6 text-text-secondary">
          You can wait, pick a new time for free, or cancel for a full refund.
        </Text>
      </View>
    );
  }

  return null;
}

export function VisitActions({ visit }: { visit: Visit }) {
  const [cancelling, setCancelling] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const offersReschedule = canReschedule(visit);
  const offersCancel = canCancel(visit);
  const blockedReason = offersReschedule ? "" : rescheduleBlockedReason(visit);
  const choosing = isChoosingAfterHandBack(visit);
  const late = isVisitLate(visit) || visit.more_time?.pending != null;

  if (!offersCancel && !offersReschedule) return null;

  return (
    <View className="mt-6 border-t border-line pt-5 gap-3">
      <LateChoice visit={visit} />
      <View className="flex-row flex-wrap gap-3">
        {offersReschedule ? (
          <Button variant={choosing ? "primary" : "outline"} onPress={() => setRescheduling(true)}>
            {choosing || late ? "Pick a new time (free)" : "Reschedule"}
          </Button>
        ) : null}
        {offersCancel ? (
          <Button variant={choosing ? "outline" : "ghost"} onPress={() => setCancelling(true)}>
            {choosing ? "Get a full refund" : late ? "Cancel (full refund)" : "Cancel this visit"}
          </Button>
        ) : null}
      </View>
      {blockedReason ? (
        <Text className="text-sm leading-6 text-text-secondary">{blockedReason}</Text>
      ) : null}
      {visit.status === "RECOVERY_REQUIRED" && !choosing ? (
        <Text className="text-sm leading-6 text-text-secondary">
          You do not have to decide now — if we cannot find anyone, we cancel this visit and
          refund it in full on our own.
        </Text>
      ) : null}

      {offersCancel ? (
        <CancelVisitSheet visit={visit} open={cancelling} onOpenChange={setCancelling} />
      ) : null}
      {offersReschedule ? (
        <RescheduleVisitSheet visit={visit} open={rescheduling} onOpenChange={setRescheduling} />
      ) : null}
    </View>
  );
}
