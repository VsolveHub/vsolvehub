// Ported from frontend/apps/customer/features/engagement/view/receipt.tsx
import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Button, Logo, Skeleton, Text, buttonStyles, formatMoney } from "@vsolve/mobile-ui";
import { couponLabel, paidWith, useAuthGuard } from "@vsolve/query/native";
import { Link } from "expo-router";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { AccessRefusal } from "@/features/access/view/access-refusal";
import { WageLine } from "@/features/crew/view/wage-line";
import { PaymentTotals } from "@/features/payment/view/payment-totals";
import { sharePdf } from "@/lib/pdf-document";
import { engagementHref, receiptHref } from "@/lib/routes";
import { SUPPORT } from "@/lib/support";

import { toEngagementView, type EngagementView } from "../adapters";
import { toCrewPaymentRecord } from "../model/booking-record";
import { useEngagement } from "../queries";

/**
 * One payment record for the booking, with the legal boundary kept visible: Vsolve can receipt
 * only the fee it collected; direct crew payments are shown beside it from the two-sided day
 * acknowledgements, never relabelled as money Vsolve received.
 *
 * The document carries the website's "Download PDF". Print is not offered, on the website or here
 * (owner decision, 29 November 2026).
 */
export interface ReceiptProps {
  engagementId: string;
  variant: "inline" | "document";
}

export function Receipt({ engagementId, variant }: ReceiptProps) {
  const engagementQuery = useEngagement(engagementId);
  const view = engagementQuery.data === undefined ? null : toEngagementView(engagementQuery.data);

  if (engagementQuery.isPending) {
    return (
      <View accessibilityLabel="Loading your receipt">
        <Skeleton className="h-48 w-full" />
      </View>
    );
  }

  if (view === null) {
    return (
      <AccessRefusal
        error={engagementQuery.error ?? new Error("No booking")}
        attempting="open your receipt"
        onRetry={() => void engagementQuery.refetch()}
        inline={variant === "inline"}
      />
    );
  }

  const receipt = view.accessReceipt;

  if (receipt === null) {
    return (
      <View>
        {variant === "document" ? (
          <Text accessibilityRole="header" className="text-xl font-semibold text-text">
            Receipt
          </Text>
        ) : null}
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          There is no receipt on this booking yet. That is normal if nothing has been charged. If
          you have paid and it is not here, contact support with the date and we will find it.
        </Text>
        {variant === "document" ? <BackLink engagementId={engagementId} /> : null}
      </View>
    );
  }

  if (variant === "inline") {
    const crewPayment = toCrewPaymentRecord(view);
    return (
      <View className="rounded-card border border-line bg-surface p-4">
        <View className="flex-row flex-wrap items-baseline justify-between gap-2">
          <View className="min-w-0">
            <Text className="text-sm font-semibold text-text">
              {crewPayment === null ? "Payment receipt" : "Booking payments"}
            </Text>
            {crewPayment !== null ? (
              <Text className="mt-0.5 text-xs text-text-secondary">
                {`Total booking price ${crewPayment.totalLabel}`}
              </Text>
            ) : null}
          </View>
          <View className="rounded-full border border-success-line bg-success-surface px-2.5 py-1">
            <Text className="text-xs font-bold text-success-text">Vsolve payment received</Text>
          </View>
        </View>

        <View className="mt-3 overflow-hidden rounded-control border border-line">
          <PaymentRow
            label={crewPayment === null ? receipt.purpose : "V Solve Hub booking fee"}
            amount={receipt.paidLabel}
            detail={`Receipt ${receipt.number}${receipt.paidOn === null ? "" : ` · ${receipt.paidOn}`}`}
          />
          {receipt.payment !== null && receipt.payment.coupon_discount_paise > 0 ? (
            <View className="px-3 pb-3">
              <CouponNote receipt={receipt} />
            </View>
          ) : null}
          {crewPayment !== null ? (
            <View className="border-t border-line">
              <PaymentRow
                label="Paid directly to crew"
                amount={crewPayment.directAmountLabel}
                detail={crewPayment.statusLabel}
              />
            </View>
          ) : null}
        </View>

        <View className="mt-3 flex-row">
          <Link href={receiptHref(engagementId) as never} asChild>
            <Pressable accessibilityRole="button" className={buttonStyles({ variant: "outline", size: "sm" })}>
              <Text className="text-sm font-semibold text-text">
                {crewPayment === null ? "View receipt" : "View payment record"}
              </Text>
            </Pressable>
          </Link>
        </View>
        {crewPayment !== null ? <WageLine className="mt-3" /> : null}
      </View>
    );
  }

  return (
    <View>
      <DocumentReceipt engagementId={engagementId} view={view} receipt={receipt} />
      <BackLink engagementId={engagementId} />
    </View>
  );
}

/** The price and the coupon behind the amount paid. Nothing when no coupon was used. */
function CouponNote({ receipt }: { receipt: NonNullable<EngagementView["accessReceipt"]> }) {
  const payment = receipt.payment;
  if (payment === null || payment.coupon_discount_paise === 0) return null;
  return (
    <Text className="mt-1 text-xs tabular-nums text-text-secondary">
      {`${formatMoney(payment.bill_paise)} less ${couponLabel(payment.coupon_code)} (−${formatMoney(payment.coupon_discount_paise)})`}
    </Text>
  );
}

function DocumentReceipt({
  engagementId,
  view,
  receipt,
}: {
  engagementId: string;
  view: EngagementView;
  receipt: NonNullable<EngagementView["accessReceipt"]>;
}) {
  const guard = useAuthGuard(getApiClient());
  const phoneNumber = guard.user?.phone_number ?? null;
  const crewPayment = toCrewPaymentRecord(view);

  return (
    <>
    <View className="mb-4 flex-row flex-wrap items-center gap-2">
      <DownloadButton
        engagementId={engagementId}
        number={receipt.number}
        label={crewPayment === null ? "Download PDF" : "Download V Solve Hub receipt (PDF)"}
      />
    </View>
    <View className="overflow-hidden rounded-card border border-line bg-surface">
      <View className="flex-row flex-wrap items-start justify-between gap-4 border-b-2 border-action-secondary p-5">
        <Logo />
        <View className="items-end gap-1.5">
          <Text className="text-xs font-extrabold uppercase tracking-[1.7px] text-text-secondary">
            {crewPayment === null ? "Payment receipt" : "Booking payment record"}
          </Text>
          <View className="flex-row items-center gap-1.5 rounded-full border border-success-line bg-success-surface px-2.5 py-1">
            <Svg width={10} height={10} viewBox="0 0 24 24" fill="none">
              <Path d="m5 12 5 5 9-10" stroke={COLOR_TOKENS.success} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
            <Text className="text-xs font-extrabold text-success-text">
              {crewPayment?.allDaysConfirmed === true ? "All payments confirmed" : "Vsolve payment received"}
            </Text>
          </View>
        </View>
      </View>

      <View className="border-b border-line">
        <Reference label="Receipt number" value={receipt.number} />
        {receipt.paidOn === null ? null : <Reference label="Date of payment" value={receipt.paidOn} />}
        <Reference label="Booking reference" value={bookingReference(engagementId)} last />
      </View>

      <View className="gap-6 border-b border-line p-5">
        <Party label="Received from">
          {phoneNumber === null ? (
            <Text className="text-sm text-text-secondary">Signed in as the account that made this payment.</Text>
          ) : (
            <Text className="text-sm font-semibold tabular-nums text-text">{phoneNumber}</Text>
          )}
        </Party>
        <Party label="Received by">
          <Text className="text-sm font-semibold text-text">V Solve Hub</Text>
          <Text className="mt-1 text-sm text-text-secondary">{SUPPORT.email}</Text>
          {SUPPORT.phone ? <Text className="mt-1 text-sm text-text-secondary">{SUPPORT.phone.display}</Text> : null}
        </Party>
      </View>

      {crewPayment !== null ? (
        <View className="flex-row flex-wrap items-end justify-between gap-3 border-b border-line p-5">
          <View className="min-w-0">
            <Text className="text-xs font-extrabold uppercase tracking-[1.1px] text-text-secondary">Entire booking</Text>
            <Text className="mt-1 text-sm leading-6 text-text-secondary">
              One record, split by who received each payment.
            </Text>
          </View>
          <Text className="text-3xl font-extrabold leading-none tracking-tight tabular-nums text-text">
            {crewPayment.totalLabel}
          </Text>
        </View>
      ) : null}

      <View className="gap-4 p-5">
        <View className="min-w-0">
          <Text className="text-xs font-extrabold uppercase tracking-[1.1px] text-text-secondary">
            {crewPayment === null ? "What this paid for" : "Paid to V Solve Hub"}
          </Text>
          <Text className="mt-1 text-base font-bold tracking-tight text-text">{receipt.purpose}</Text>
          {receipt.paidOn !== null ? (
            <Text className="mt-1 text-sm text-text-secondary">{`Received ${receipt.paidOn}`}</Text>
          ) : null}
        </View>
        <View className="relative self-start overflow-hidden rounded-plate border border-action-line bg-surface py-3 pl-5 pr-4">
          <View className="absolute bottom-0 left-0 top-0 w-1 bg-action" />
          <Text className="text-xs font-extrabold uppercase tracking-[1.1px] text-text-secondary">
            Total paid to V Solve Hub
          </Text>
          <Text className="mt-0.5 text-3xl font-extrabold leading-none tracking-tight tabular-nums text-text">
            {receipt.paidLabel}
          </Text>
          {receipt.payment !== null ? (
            <Text className="mt-2 text-xs text-text-secondary">{paidWith(receipt.payment)}</Text>
          ) : null}
        </View>
      </View>

      {receipt.payment !== null ? (
        <View className="border-t border-line p-5">
          <PaymentTotals summary={receipt.payment} />
        </View>
      ) : null}

      {crewPayment !== null ? (
        <View className="border-t border-line p-5">
          <Text accessibilityRole="header" className="text-xs font-extrabold uppercase tracking-[1.1px] text-text-secondary">
            Paid directly to crew
          </Text>
          <View className="mt-2 flex-row flex-wrap items-baseline justify-between gap-2">
            <Text className="text-sm font-semibold text-text">{crewPayment.statusLabel}</Text>
            <Text className="text-xl font-extrabold tabular-nums text-text">{crewPayment.directAmountLabel}</Text>
          </View>
          {crewPayment.days.length > 0 ? (
            <View className="mt-3 overflow-hidden rounded-control border border-line">
              {crewPayment.days.map((day, index) => (
                <View
                  key={day.stageId}
                  className={`flex-row items-center justify-between gap-3 px-3 py-2 ${
                    index === 0 ? "" : "border-t border-line"
                  }`}
                >
                  <Text className="text-sm text-text">{day.label}</Text>
                  <Text className={day.confirmed ? "text-sm font-semibold text-success-text" : "text-sm text-text-secondary"}>
                    {day.confirmed ? "Confirmed paid" : day.statusLabel}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          <WageLine className="mt-3" />
          <Text className="mt-1 text-xs leading-5 text-text-secondary">
            This section is the booking&apos;s acknowledgement record. It is not a V Solve Hub receipt
            because Vsolve did not collect this money.
          </Text>
        </View>
      ) : null}

      <View className="border-t border-line p-5">
        <Text className="text-xs leading-5 text-text-secondary">
          <Text className="font-bold text-text">
            {crewPayment === null
              ? "This is a receipt, not a tax invoice."
              : "Only the V Solve Hub payment above is a receipt."}
          </Text>{" "}
          It records money V Solve Hub received from you; direct crew payments are shown only as
          acknowledged booking activity. Quote{" "}
          <Text className="font-mono font-semibold text-text">{receipt.number}</Text> if you contact us
          about this payment.
        </Text>
      </View>
    </View>
    </>
  );
}

/**
 * The website's Download button. The PDF is fetched through the app's API client (the download is
 * authenticated) and handed to the phone's share sheet to save or open.
 */
function DownloadButton({
  engagementId,
  number,
  label,
}: {
  engagementId: string;
  number: string;
  label: string;
}) {
  const [state, setState] = useState<"idle" | "working" | "failed">("idle");

  async function download() {
    setState("working");
    try {
      const bytes = await request(() =>
        getApiClient().GET("/api/v1/engagements/{engagement_id}/receipt/download/", {
          params: { path: { engagement_id: engagementId } },
          parseAs: "arrayBuffer",
        }),
      );
      await sharePdf(bytes, `receipt-${number}.pdf`, label);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <View>
      <Button variant="primary" onPress={() => void download()} loading={state === "working"} loadingLabel="Preparing">
        {label}
      </Button>
      {state === "failed" ? (
        <Text accessibilityRole="alert" className="mt-1 text-xs text-danger-text">
          Could not download. Try again.
        </Text>
      ) : null}
    </View>
  );
}

function bookingReference(engagementId: string): string {
  const head = engagementId.split("-")[0] ?? engagementId;
  return `VSH-${head.toUpperCase()}`;
}

function BackLink({ engagementId }: { engagementId: string }) {
  return (
    <View className="mt-6 flex-row">
      <Link href={engagementHref(engagementId) as never} asChild>
        <Pressable accessibilityRole="button" className={buttonStyles({ variant: "ghost" })}>
          <Text className="text-sm font-semibold text-text">Back to this booking</Text>
        </Pressable>
      </Link>
    </View>
  );
}

function PaymentRow({ label, amount, detail }: { label: string; amount: string; detail: string }) {
  return (
    <View className="flex-row items-start justify-between gap-3 px-3 py-2.5">
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-semibold text-text">{label}</Text>
        <Text className="mt-0.5 text-xs leading-5 text-text-secondary">{detail}</Text>
      </View>
      <Text className="shrink-0 text-sm font-bold tabular-nums text-text">{amount}</Text>
    </View>
  );
}

function Reference({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return (
    <View className={`bg-canvas px-5 py-3 ${last ? "" : "border-b border-line"}`}>
      <Text className="text-xs font-extrabold uppercase tracking-[0.9px] text-text-secondary">{label}</Text>
      <Text className="mt-0.5 text-sm font-bold tracking-tight tabular-nums text-text">{value}</Text>
    </View>
  );
}

function Party({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View>
      <Text className="text-xs font-extrabold uppercase tracking-[0.9px] text-text-secondary">{label}</Text>
      <View className="mt-1.5">{children}</View>
    </View>
  );
}
