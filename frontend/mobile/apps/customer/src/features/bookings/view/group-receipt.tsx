// Ported from frontend/apps/customer/features/payment/view/receipt.tsx
import type { Schemas } from "@vsolve/api-client";
import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { AppHeader, Button, COLOR_TOKENS, ErrorState, Logo, Screen, Skeleton, Text } from "@vsolve/mobile-ui";
import { describeError, groupPaymentBadge, refundsToShow, tracksRefunds } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { CircleCheck, Clock, Share2, TriangleAlert, Undo2, XCircle } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useBookingGroup } from "@/features/bookings/queries";
import { formatBookingDate, formatBookingTime } from "@/features/bookings/view/booking-format";
import {
  ORDER_STATUS_LABELS,
  arrivalEndsAt,
  couponDiscount,
  documentTitle,
  hasTestDocument,
  isTaxInvoice,
  paymentDocument,
  pdfFileName,
  receiptLines,
  totalPaid,
  walletOrCoinsSplit,
} from "@/features/payment/model/receipt";
import { useOrder, type TaxDocument } from "@/features/payment/queries";
import { useBookingRefunds } from "@/features/payment/refund-queries";
import { Money } from "@/features/payment/view/money";
import { ReferenceRow } from "@/features/payment/view/reference-row";
import { RefundCard } from "@/features/payment/view/refund-card";
import { SharingUnavailableError, sharePdf } from "@/lib/pdf-document";
import { SUPPORT } from "@/lib/support";

/**
 * The receipt for a paid booking: how much, when, for what, and the PDF to keep or send.
 *
 * The website offers Download and Share. A phone has no downloads folder an app can write to, so
 * here one button hands the PDF file to the share sheet, where it is sent (WhatsApp, email) or
 * saved (Files, Drive). It shares the document itself: a link would not open for the recipient,
 * because the download is authenticated (see `@/lib/pdf-document`).
 */

type OrderStatus = Schemas["Order"]["status"];

const STATUS_MARKS: Record<OrderStatus, { icon: ReactNode; className: string }> = {
  CONFIRMED: { icon: <CircleCheck size={24} color={COLOR_TOKENS.successText} />, className: "bg-success-surface" },
  REFUNDING: { icon: <Clock size={24} color={COLOR_TOKENS.warningText} />, className: "bg-warning-surface" },
  REFUNDED: { icon: <Undo2 size={24} color={COLOR_TOKENS.textSecondary} />, className: "bg-surface-sunken" },
  CANCELLED: { icon: <XCircle size={24} color={COLOR_TOKENS.textSecondary} />, className: "bg-surface-sunken" },
};

function formatPaidAt(instant: string): string {
  return new Date(instant).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

type PdfState = "idle" | "working" | "failed" | "unavailable";

/** One document's PDF, fetched through the API client and handed to the share sheet. */
function useSharePdf(document: TaxDocument) {
  const [state, setState] = useState<PdfState>("idle");

  async function share() {
    setState("working");
    try {
      const bytes = await request(() =>
        getApiClient().GET("/api/v1/tax-documents/{document_id}/download/", {
          params: { path: { document_id: document.id } },
          parseAs: "arrayBuffer",
        }),
      );
      await sharePdf(bytes, pdfFileName(document), `${document.title} ${document.number}`);
      setState("idle");
    } catch (error) {
      setState(error instanceof SharingUnavailableError ? "unavailable" : "failed");
    }
  }

  return { state, share };
}

function PdfMessage({ state }: { state: PdfState }) {
  if (state === "failed") {
    return (
      <Text className="text-xs text-danger-text" accessibilityRole="alert">
        The PDF could not be prepared. Try again.
      </Text>
    );
  }
  if (state === "unavailable") {
    return (
      <Text className="text-xs text-danger-text" accessibilityRole="alert">
        This phone cannot open or save files from this app.
      </Text>
    );
  }
  return null;
}

function SharePdfAction({ document }: { document: TaxDocument }) {
  const pdf = useSharePdf(document);
  return (
    <View className="mt-6 gap-2">
      <Button
        block
        onPress={() => void pdf.share()}
        loading={pdf.state === "working"}
        loadingLabel="Preparing PDF"
        icon={<Share2 size={16} color={COLOR_TOKENS.actionText} />}
      >
        Share or save PDF
      </Button>
      {pdf.state === "idle" || pdf.state === "working" ? (
        <Text className="text-center text-xs text-text-secondary">
          Send it on WhatsApp or email, or save it to your phone.
        </Text>
      ) : (
        <PdfMessage state={pdf.state} />
      )}
    </View>
  );
}

function DocumentRow({ document, first }: { document: TaxDocument; first: boolean }) {
  const pdf = useSharePdf(document);
  return (
    <View className={first ? "gap-1 py-3" : "gap-1 border-t border-line py-3"}>
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-medium text-text">{document.title}</Text>
          <Text className="font-mono text-xs text-text-secondary">{document.number}</Text>
        </View>
        <Money value={document.total} className="text-sm tabular-nums text-text" />
        <Button
          variant="ghost"
          size="sm"
          onPress={() => void pdf.share()}
          loading={pdf.state === "working"}
          loadingLabel="Preparing PDF"
          accessibilityLabel={`Share ${document.title.toLowerCase()} ${document.number}`}
        >
          PDF
        </Button>
      </View>
      <PdfMessage state={pdf.state} />
    </View>
  );
}

/** The booking and order IDs, folded away: a support agent needs them, a Customer rarely does. */
function References({ bookingId, orderId }: { bookingId: string; orderId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View className="rounded-card border border-line bg-surface px-5 py-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        className="min-h-11 flex-row items-center gap-1.5"
      >
        <Text className="text-sm text-text-link">{open ? "▾" : "▸"}</Text>
        <Text className="flex-1 text-sm font-semibold text-text-link">Booking and order IDs</Text>
        <Text className="text-xs text-text-muted">For support</Text>
      </Pressable>
      {open ? (
        <View className="gap-3 pb-3 pt-1">
          <ReferenceRow label="Booking ID" value={bookingId} />
          <ReferenceRow label="Order ID" value={orderId} />
          <Text className="text-xs text-text-secondary">
            Quote these if you write to {SUPPORT.email} about this payment.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** The mark beside a scheduled booking's payment status, whose words come from its refunds. */
const REFUND_MARKS: Record<string, OrderStatus> = {
  Paid: "CONFIRMED",
  "Refund in progress": "REFUNDING",
  "Refund delayed": "REFUNDING",
  "Refund processed": "REFUNDED",
};

/** Wallet money, V Coins and the online payment, so the total never hides where it came from. */
function HowYouPaid({ split }: { split: Schemas["OrderPaymentSplit"] }) {
  const discounted = split.coin_discount.amount_paise > 0;
  return (
    <View className="mt-4 gap-2 border-t border-line pt-4">
      <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted" accessibilityRole="header">
        How you paid
      </Text>
      {discounted ? (
        <View className="flex-row justify-between gap-3">
          <Text className="min-w-0 flex-1 text-sm text-text">V Coins ({split.coins_used} coins)</Text>
          <Text className="shrink-0 text-sm tabular-nums text-success-text">
            <Money value={split.coin_discount} className="text-sm tabular-nums text-success-text" />
          </Text>
        </View>
      ) : null}
      {split.wallet.amount_paise > 0 ? (
        <View className="flex-row justify-between gap-3">
          <Text className="min-w-0 flex-1 text-sm text-text">From your wallet</Text>
          <Money value={split.wallet} className="shrink-0 text-sm tabular-nums text-text" />
        </View>
      ) : null}
      {split.online.amount_paise > 0 ? (
        <View className="flex-row justify-between gap-3">
          <Text className="min-w-0 flex-1 text-sm text-text">Paid online</Text>
          <Money value={split.online} className="shrink-0 text-sm tabular-nums text-text" />
        </View>
      ) : null}
    </View>
  );
}

export function GroupReceipt({ groupId }: { groupId: string }) {
  const groupQuery = useBookingGroup(groupId);
  const group = groupQuery.data;
  const orderId = group?.order_id ?? null;
  const orderQuery = useOrder(orderId);
  const refunds = useBookingRefunds(group);
  const [refreshing, setRefreshing] = useState(false);
  const router = useRouter();

  // The credit note is issued when the refund is processed, after this screen may have been opened.
  const isRefundProcessed = refunds.summary?.status === "PROCESSED";
  const refetchOrder = orderQuery.refetch;
  useEffect(() => {
    if (isRefundProcessed && orderId !== null) void refetchOrder();
  }, [isRefundProcessed, orderId, refetchOrder]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      groupQuery.refetch(),
      orderQuery.refetch(),
      ...(tracksRefunds(group) ? [refunds.refetch()] : []),
    ]);
    setRefreshing(false);
  };

  const header = (
    <AppHeader
      title="Your receipt"
      backLabel="Back to booking"
      onBack={() => {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace(`/bookings/${groupId}` as never);
        }
      }}
    />
  );
  /** Every state keeps the header, so there is always a way back. */
  const framed = (body: ReactNode) => (
    <Screen header={header} contentClassName="px-4 pt-4">
      {body}
    </Screen>
  );

  if (groupQuery.isPending) {
    return framed(
      <View className="gap-4">
        <Skeleton className="h-72 w-full rounded-card" />
        <Skeleton className="h-48 w-full rounded-card" />
      </View>,
    );
  }

  if (group == null) {
    return framed(
      <ErrorState
        severity="warning"
        title="We could not open this booking"
        message={
          groupQuery.isError ? describeError(groupQuery.error, "read").message : "This booking could not be found."
        }
      />,
    );
  }

  if (orderId === null) {
    // A payment can arrive after a booking has closed. It is sent back, and there is no receipt.
    if (refundsToShow(refunds.summary).length > 0) {
      return (
        <Screen scroll refreshing={refreshing} onRefresh={onRefresh} header={header} contentClassName="px-4 pb-6 pt-4">
          <RefundCard group={group} />
        </Screen>
      );
    }
    const isUnchargedKnown = !tracksRefunds(group) || refunds.summary !== undefined;
    return framed(
      <ErrorState
        severity="info"
        title="There is no receipt yet"
        message={
          isUnchargedKnown
            ? "A receipt appears once your payment is confirmed. You have not been charged."
            : "A receipt appears once your payment is confirmed."
        }
      />,
    );
  }

  if (orderQuery.isPending) return framed(<Skeleton className="h-72 w-full rounded-card" />);

  if (orderQuery.data == null) {
    return framed(
      <ErrorState
        severity="warning"
        title="We could not show your receipt"
        message={
          orderQuery.isError ? describeError(orderQuery.error, "read").message : "This receipt could not be loaded."
        }
        actionLabel="Try again"
        onAction={() => void orderQuery.refetch()}
      />,
    );
  }

  const order = orderQuery.data;
  const document = paymentDocument(order);
  const isTracked = tracksRefunds(group);
  const split = walletOrCoinsSplit(order);
  const coupon = couponDiscount(order);
  const paid = totalPaid(order);
  // The Order's own status speaks for the whole booking, so a scheduled one asks its visits. When
  // they differ, the payment is still a payment and the refund card names the visit.
  const status = isTracked
    ? (groupPaymentBadge(group, refunds)?.label ?? "Payment")
    : ORDER_STATUS_LABELS[order.status];
  const mark = STATUS_MARKS[isTracked ? (REFUND_MARKS[status] ?? "CANCELLED") : order.status];
  const visits = group.units;
  const manyVisits = visits.length > 1;

  return (
    <Screen scroll refreshing={refreshing} onRefresh={onRefresh} header={header} contentClassName="gap-4 px-4 pb-6 pt-2">

      {hasTestDocument(order) ? (
        <View className="flex-row gap-2 rounded-card border border-warning-line bg-warning-surface p-3">
          <TriangleAlert size={16} color={COLOR_TOKENS.warningText} />
          <Text className="flex-1 text-sm text-warning-text">
            <Text className="text-sm font-semibold text-warning-text">Test document.</Text> This payment was made in
            test mode, so this receipt is not valid for accounts or reimbursement.
          </Text>
        </View>
      ) : null}

      <View className="items-center rounded-card border border-line bg-surface p-5 shadow-xs">
        <Logo />
        <View className={`mt-6 h-12 w-12 items-center justify-center rounded-full ${mark.className}`}>{mark.icon}</View>
        <Text className="mt-2 text-sm font-semibold text-text">{status}</Text>
        <Money
          value={paid}
          className="mt-1 text-4xl font-bold tracking-tight tabular-nums text-text"
        />
        <Text className="mt-2 text-sm text-text-secondary">Paid on {formatPaidAt(order.created_at)}</Text>
        {document === null ? (
          <Text className="mt-6 text-xs text-text-secondary">The PDF appears here once it has been issued.</Text>
        ) : (
          <>
            <Text className="mt-1 text-center text-xs text-text-secondary">
              {documentTitle(document)} <Text className="font-mono text-xs text-text-secondary">{document.number}</Text>
            </Text>
            <View className="w-full">
              <SharePdfAction document={document} />
            </View>
          </>
        )}
      </View>

      <RefundCard group={group} />

      <View className="rounded-card border border-line bg-surface p-5 shadow-xs">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted" accessibilityRole="header">
          What you paid for
        </Text>
        <View className="mt-3">
          {visits.map((unit, index) => (
            <View key={unit.id} className={index === 0 ? "pb-4" : "border-t border-line py-4"}>
              {manyVisits ? (
                <Text className="text-xs font-semibold text-text-muted">
                  Visit {index + 1} of {visits.length}
                </Text>
              ) : null}
              <Text className="text-sm font-semibold text-text">
                {formatBookingDate(unit.starts_at)} · {formatBookingTime(unit.starts_at)} –{" "}
                {formatBookingTime(arrivalEndsAt(unit))}
              </Text>
              {unit.professional !== null ? (
                <Text className="text-xs text-text-secondary">With {unit.professional.display_name}</Text>
              ) : null}
              <View className="mt-3 gap-2">
                {receiptLines(unit).map((line) => (
                  <View key={line.id} className="flex-row items-start justify-between gap-3">
                    <Text className="min-w-0 flex-1 text-sm text-text">{line.label}</Text>
                    <Money value={line.amount} className="shrink-0 text-sm tabular-nums text-text" />
                  </View>
                ))}
              </View>
              {manyVisits ? (
                <View className="mt-2 flex-row justify-between gap-3">
                  <Text className="text-xs text-text-secondary">Visit total</Text>
                  <Money value={unit.total} className="text-xs tabular-nums text-text-secondary" />
                </View>
              ) : null}
            </View>
          ))}
        </View>
        {coupon !== null ? (
          <View className="gap-2 border-t border-line py-4">
            <View className="flex-row justify-between gap-3">
              <Text className="min-w-0 flex-1 text-sm text-text">Bill total</Text>
              <Money value={order.total} className="shrink-0 text-sm tabular-nums text-text" />
            </View>
            <View className="flex-row justify-between gap-3">
              <Text className="min-w-0 flex-1 text-sm text-text">
                {`Coupon ${group.checkout_coupon_code ?? "discount"}`}
              </Text>
              <Text className="shrink-0 text-sm tabular-nums text-success-text">
                −<Money value={coupon} className="text-sm tabular-nums text-success-text" />
              </Text>
            </View>
          </View>
        ) : null}
        <View className="flex-row items-baseline justify-between gap-3 border-t border-line-strong pt-4">
          <Text className="text-base font-bold text-text">Total paid</Text>
          <Money value={paid} className="text-lg font-bold tabular-nums text-text" />
        </View>
        {split !== null ? <HowYouPaid split={split} /> : null}
      </View>

      {order.tax_documents.length > 1 ? (
        <View className="rounded-card border border-line bg-surface p-5 shadow-xs">
          <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted" accessibilityRole="header">
            Documents
          </Text>
          <View className="mt-1">
            {order.tax_documents.map((doc, index) => (
              <DocumentRow key={doc.id} document={doc} first={index === 0} />
            ))}
          </View>
        </View>
      ) : null}

      <References bookingId={group.id} orderId={order.id} />

      <Text className="px-2 text-center text-xs text-text-secondary">
        {isTaxInvoice(document)
          ? "This is a computer-generated tax invoice. The PDF is the formal copy."
          : "This is a receipt for your payment to V Solve Hub. It is not a tax invoice."}
      </Text>
    </Screen>
  );
}
