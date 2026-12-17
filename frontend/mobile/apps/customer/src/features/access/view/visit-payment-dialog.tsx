// Ported from frontend/apps/customer/features/access/view/visit-payment-dialog.tsx
import { Button, Dialog, Disclosure, Text, formatMoney } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { formatVisitSlot, type VisitSlotRow } from "../adapters";

/** The plan fee, broken down per visit, before anything is charged. */
export interface VisitPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planSize: number;
  /** The plan's price after any credit, before a coupon or V Coins. */
  chargeableLabel: string;
  /** Coupon, V Coins and To pay. */
  payBox: ReactNode;
  /** The server's To pay, or null until it has answered. */
  toPayPaise: number | null;
  payDisabled: boolean;
  creditLabel: string | null;
  rows: readonly VisitSlotRow[];
  /** "By paying, you agree to …", shown last, just above the Pay button. */
  termsNotice?: ReactNode;
  onConfirm: () => void;
  isPending: boolean;
}

export function VisitPaymentDialog({
  open,
  onOpenChange,
  planSize,
  chargeableLabel,
  payBox,
  toPayPaise,
  payDisabled,
  creditLabel,
  rows,
  termsNotice,
  onConfirm,
  isPending,
}: VisitPaymentDialogProps) {
  const unfilled = rows.filter((row) => row.scheduledFor === null);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Pay for the visits"
      description={`One payment covers ${planSize === 1 ? "the visit" : `all ${planSize} visits`} and the written estimate${planSize === 1 ? "" : "s"} that follow.`}
      footer={
        <>
          <Button variant="ghost" onPress={() => onOpenChange(false)}>
            Not now
          </Button>
          <Button onPress={onConfirm} disabled={payDisabled} loading={isPending} loadingLabel="Starting your payment">
            {toPayPaise === 0
              ? "Confirm"
              : `Pay ${toPayPaise === null ? chargeableLabel : formatMoney(toPayPaise)}`}
          </Button>
        </>
      }
    >
      <ScrollView>
        <View className="gap-4">
          <View>
            {payBox}
            <Text className="mt-2 text-xs text-text-secondary">
              {creditLabel === null
                ? "Charged once. Nothing is taken per visit."
                : `${creditLabel} credit already applied.`}
            </Text>
          </View>

          {/* One row per share. This is the breakdown the dialog exists for. */}
          <View className="overflow-hidden rounded-card border border-line">
            {rows.map((row, index) => (
              <View
                key={row.id}
                className={`flex-row items-baseline justify-between gap-3 px-4 py-3 ${
                  index > 0 ? "border-t border-line" : ""
                }`}
              >
                <View className="min-w-0 flex-1">
                  <Text className="text-sm font-semibold text-text">{`Visit ${row.position}`}</Text>
                  <Text className="mt-0.5 text-sm text-text-secondary">
                    {row.scheduledFor === null
                      ? "Time not offered yet"
                      : `${row.vendorName ?? "A professional"}, ${
                          formatVisitSlot(row.scheduledFor, row.timeZone) ?? "time confirmed"
                        }`}
                  </Text>
                </View>
                <Text className="shrink-0 text-sm font-semibold tabular-nums text-text">
                  {row.money.amountLabel}
                </Text>
              </View>
            ))}
          </View>

          {unfilled.length > 0 ? (
            <View className="rounded-card border border-success-line bg-success-surface p-3">
              <Text className="text-sm leading-5 text-text">
                <Text className="font-semibold">
                  {unfilled.length === 1
                    ? `If visit ${unfilled[0]?.position} never gets a time, its ${unfilled[0]?.money.amountLabel} refunds on its own.`
                    : "Any visit that never gets a time refunds its own share on its own."}
                </Text>{" "}
                You do not have to ask.
              </Text>
            </View>
          ) : null}

          <Disclosure summary="What the visit fee covers" hint="Not the project price">
            <Text className="text-sm leading-6 text-text-secondary">
              Travel and the professional’s time on site, plus a written estimate you keep whether
              or not you hire them. It is not part of the project price.
            </Text>
          </Disclosure>

          {termsNotice}
        </View>
      </ScrollView>
    </Dialog>
  );
}
