"use client";

import type { Schemas } from "@vsolve/api-client";
import { describeError, groupPaymentBadge, refundsToShow, tracksRefunds } from "@vsolve/query";
import { Button, Disclosure, ErrorState, Logo, Skeleton, useHydrated } from "@vsolve/ui";
import { CircleCheck, Clock, Download, Share2, TriangleAlert, Undo2, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useBookingGroup } from "@/features/bookings/queries";
import { formatBookingDate, formatBookingTime } from "@/features/bookings/view/booking-format";
import { Money } from "@/features/checkout/view/money";
import { PUBLIC_API_BASE_URL } from "@/lib/api/config";
import { SUPPORT } from "@/lib/support";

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
} from "../model/receipt";
import { useOrder, type Order, type TaxDocument } from "../queries";
import { useBookingRefunds } from "../refund-queries";
import { ReferenceRow } from "./reference-row";
import { RefundCard } from "./refund-card";

/**
 * The receipt for a paid booking: how much, when, for what, and the PDF to keep or send.
 *
 * Answer first: the amount and its status lead, the PDF actions sit right under them, the
 * itemised bill follows, and the references a support agent needs are folded away. What the
 * document is called, and everything it may legally claim, comes from the server; see
 * `../model/receipt`.
 */

const STATUS_MARKS: Record<Order["status"], { icon: ReactNode; className: string }> = {
  CONFIRMED: { icon: <CircleCheck className="size-6" aria-hidden />, className: "bg-success-surface text-success-text" },
  REFUNDING: { icon: <Clock className="size-6" aria-hidden />, className: "bg-warning-surface text-warning-text" },
  REFUNDED: { icon: <Undo2 className="size-6" aria-hidden />, className: "bg-surface-sunken text-text-secondary" },
  CANCELLED: { icon: <XCircle className="size-6" aria-hidden />, className: "bg-surface-sunken text-text-secondary" },
};

function formatPaidAt(instant: string): string {
  return new Date(instant).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

/**
 * Whether this browser can hand a PDF file to the system share sheet (most phones can, many
 * desktops cannot). Where it cannot, Share is not offered: Download is the whole answer there.
 */
function canShareFiles(): boolean {
  try {
    const probe = new File([""], "receipt.pdf", { type: "application/pdf" });
    return typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

type PdfState = "idle" | "downloading" | "sharing" | "share-again" | "failed";

/**
 * One document's PDF: fetched with the session cookie, kept after the first fetch.
 *
 * Kept so a second tap on Share opens the share sheet at once. A browser opens it only in
 * response to a tap, and Safari stops treating the tap as one once the download has been
 * awaited, so the first Share can be refused with `NotAllowedError` after the file is ready.
 */
function usePdf(document: TaxDocument) {
  const file = useRef<File | null>(null);
  const [state, setState] = useState<PdfState>("idle");

  async function load(): Promise<File> {
    if (file.current !== null) return file.current;
    const response = await fetch(`${PUBLIC_API_BASE_URL}/api/v1/tax-documents/${document.id}/download/`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error(String(response.status));
    const blob = await response.blob();
    file.current = new File([blob], pdfFileName(document), { type: "application/pdf" });
    return file.current;
  }

  async function download() {
    setState("downloading");
    try {
      const pdf = await load();
      const url = URL.createObjectURL(pdf);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = pdf.name;
      window.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  async function share() {
    setState("sharing");
    let pdf: File;
    try {
      pdf = await load();
    } catch {
      setState("failed");
      return;
    }
    try {
      await navigator.share({ files: [pdf], title: `${document.title} ${document.number}` });
      setState("idle");
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      // Closing the share sheet is a choice, not a failure.
      if (name === "AbortError") setState("idle");
      else if (name === "NotAllowedError") setState("share-again");
      else setState("failed");
    }
  }

  return { state, download, share };
}

function PdfMessage({ state }: { state: PdfState }) {
  if (state === "failed") {
    return (
      <p className="text-xs text-danger-text" role="alert">
        The PDF could not be prepared. Try again.
      </p>
    );
  }
  if (state === "share-again") {
    return (
      <p className="text-xs text-text-secondary" role="status">
        Your PDF is ready. Tap Share again to send it.
      </p>
    );
  }
  return null;
}

function PdfActions({ document }: { document: TaxDocument }) {
  const hydrated = useHydrated();
  const shareable = hydrated && canShareFiles();
  const pdf = usePdf(document);
  const busy = pdf.state === "downloading" || pdf.state === "sharing";

  return (
    <div className="mt-6 space-y-2">
      <div className={shareable ? "grid grid-cols-2 gap-2" : "grid grid-cols-1"}>
        <Button
          block
          onClick={() => void pdf.download()}
          loading={pdf.state === "downloading"}
          loadingLabel="Preparing PDF"
          disabled={busy}
          icon={<Download className="size-4" aria-hidden />}
        >
          Download PDF
        </Button>
        {shareable ? (
          <Button
            block
            variant="outline"
            onClick={() => void pdf.share()}
            loading={pdf.state === "sharing"}
            loadingLabel="Preparing PDF"
            disabled={busy}
            icon={<Share2 className="size-4" aria-hidden />}
          >
            Share
          </Button>
        ) : null}
      </div>
      <PdfMessage state={pdf.state} />
    </div>
  );
}

function DocumentRow({ document }: { document: TaxDocument }) {
  const pdf = usePdf(document);
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="font-medium text-text">{document.title}</p>
          <p className="break-all font-mono text-xs text-text-secondary">{document.number}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Money value={document.total} className="text-sm tabular-nums text-text" />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void pdf.download()}
            loading={pdf.state === "downloading"}
            loadingLabel="Preparing PDF"
            aria-label={`Download ${document.title.toLowerCase()} ${document.number}`}
            icon={<Download className="size-3.5" aria-hidden />}
          >
            PDF
          </Button>
        </div>
      </div>
      <PdfMessage state={pdf.state} />
    </li>
  );
}

/** The mark beside a scheduled booking's payment status, whose words come from its refunds. */
const REFUND_MARKS: Record<string, Order["status"]> = {
  Paid: "CONFIRMED",
  "Refund in progress": "REFUNDING",
  "Refund delayed": "REFUNDING",
  "Refund processed": "REFUNDED",
};

/** Wallet money, V Coins and the online payment, so the total never hides where it came from. */
function HowYouPaid({ split }: { split: Schemas["OrderPaymentSplit"] }) {
  const discounted = split.coin_discount.amount_paise > 0;
  return (
    <div className="mt-4 border-t border-line pt-4">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">How you paid</h3>
      <dl className="mt-3 space-y-2 text-sm text-text">
        {discounted ? (
          <div className="flex justify-between gap-3">
            <dt>V Coins ({split.coins_used} coins)</dt>
            <dd className="shrink-0 tabular-nums text-success-text">
              <Money value={split.coin_discount} />
            </dd>
          </div>
        ) : null}
        {split.wallet.amount_paise > 0 ? (
          <div className="flex justify-between gap-3">
            <dt>From your wallet</dt>
            <dd className="shrink-0 tabular-nums">
              <Money value={split.wallet} />
            </dd>
          </div>
        ) : null}
        {split.online.amount_paise > 0 ? (
          <div className="flex justify-between gap-3">
            <dt>Paid online</dt>
            <dd className="shrink-0 tabular-nums">
              <Money value={split.online} />
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

export function Receipt({ groupId }: { groupId: string }) {
  const groupQuery = useBookingGroup(groupId);
  const group = groupQuery.data;
  const orderId = group?.order_id ?? null;
  const orderQuery = useOrder(orderId);
  const refunds = useBookingRefunds(group);

  // The credit note is issued when the refund is processed, after this page may have been opened.
  const isRefundProcessed = refunds.summary?.status === "PROCESSED";
  const refetchOrder = orderQuery.refetch;
  useEffect(() => {
    if (isRefundProcessed && orderId !== null) void refetchOrder();
  }, [isRefundProcessed, orderId, refetchOrder]);

  if (groupQuery.isPending) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-72 w-full rounded-card" />
        <Skeleton className="h-48 w-full rounded-card" />
      </div>
    );
  }

  if (group == null) {
    return (
      <ErrorState
        severity="warning"
        title="We could not open this booking"
        message={
          groupQuery.isError ? describeError(groupQuery.error, "read").message : "This booking could not be found."
        }
      />
    );
  }

  if (orderId === null) {
    // A payment can arrive after a booking has closed. It is sent back, and there is no receipt.
    if (refundsToShow(refunds.summary).length > 0) {
      return (
        <div className="mx-auto w-full max-w-xl space-y-4">
          <h1 className="text-xl font-bold text-text sm:text-2xl">Your refund</h1>
          <RefundCard group={group} />
        </div>
      );
    }
    const isUnchargedKnown = !tracksRefunds(group) || refunds.summary !== undefined;
    return (
      <ErrorState
        severity="info"
        title="There is no receipt yet"
        message={
          isUnchargedKnown
            ? "A receipt appears once your payment is confirmed. You have not been charged."
            : "A receipt appears once your payment is confirmed."
        }
      />
    );
  }

  if (orderQuery.isPending) return <Skeleton className="mx-auto h-72 w-full max-w-xl rounded-card" />;

  if (orderQuery.data == null) {
    return (
      <ErrorState
        severity="warning"
        title="We could not show your receipt"
        message={
          orderQuery.isError ? describeError(orderQuery.error, "read").message : "This receipt could not be loaded."
        }
        actionLabel="Try again"
        onAction={() => void orderQuery.refetch()}
      />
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
    <div className="mx-auto w-full min-w-0 max-w-xl space-y-4">
      <header className="space-y-1">
        <Link
          href={`/bookings/${group.id}`}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-text-link hover:underline"
        >
          ← Back to booking
        </Link>
        <h1 className="text-xl font-bold text-text sm:text-2xl">Your receipt</h1>
      </header>

      {hasTestDocument(order) ? (
        <div
          role="note"
          className="flex gap-2 rounded-card border border-warning-line bg-warning-surface p-3 text-sm text-warning-text"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <span className="font-semibold">Test document.</span> This payment was made in test mode, so this
            receipt is not valid for accounts or reimbursement.
          </p>
        </div>
      ) : null}

      <section
        aria-labelledby="receipt-status"
        className="rounded-card border border-line bg-surface p-5 text-center shadow-xs sm:p-8"
      >
        <Logo className="mx-auto h-6 w-auto" />
        <div className={`mx-auto mt-6 flex size-12 items-center justify-center rounded-full ${mark.className}`}>
          {mark.icon}
        </div>
        <p id="receipt-status" className="mt-2 text-sm font-semibold text-text">
          {status}
        </p>
        <Money
          value={paid}
          className="mt-1 block text-4xl font-bold tracking-tight tabular-nums text-text"
        />
        <p className="mt-2 text-sm text-text-secondary">Paid on {formatPaidAt(order.created_at)}</p>
        {document === null ? (
          <p className="mt-6 text-xs text-text-secondary">The PDF appears here once it has been issued.</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-text-secondary">
              {documentTitle(document)} <span className="break-all font-mono">{document.number}</span>
            </p>
            <PdfActions document={document} />
          </>
        )}
      </section>

      <RefundCard group={group} />

      <section aria-labelledby="receipt-items" className="rounded-card border border-line bg-surface p-5 shadow-xs sm:p-6">
        <h2 id="receipt-items" className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          What you paid for
        </h2>
        <ol className="mt-3 divide-y divide-line">
          {visits.map((unit, index) => (
            <li key={unit.id} className="py-4 first:pt-0">
              {manyVisits ? (
                <p className="text-xs font-semibold text-text-muted">
                  Visit {index + 1} of {visits.length}
                </p>
              ) : null}
              <p className="text-sm font-semibold text-text">
                {formatBookingDate(unit.starts_at)} · {formatBookingTime(unit.starts_at)} –{" "}
                {formatBookingTime(arrivalEndsAt(unit))}
              </p>
              {unit.professional !== null ? (
                <p className="text-xs text-text-secondary">With {unit.professional.display_name}</p>
              ) : null}
              <ul className="mt-3 space-y-2">
                {receiptLines(unit).map((line) => (
                  <li key={line.id} className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0 wrap-anywhere text-text">{line.label}</span>
                    <Money value={line.amount} className="shrink-0 tabular-nums text-text" />
                  </li>
                ))}
              </ul>
              {manyVisits ? (
                <div className="mt-2 flex justify-between gap-3 text-xs text-text-secondary">
                  <span>Visit total</span>
                  <Money value={unit.total} className="tabular-nums" />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
        {coupon !== null ? (
          <dl className="space-y-2 border-t border-line py-4 text-sm text-text">
            <div className="flex justify-between gap-3">
              <dt>Bill total</dt>
              <dd className="shrink-0 tabular-nums">
                <Money value={order.total} />
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>{`Coupon ${group.checkout_coupon_code ?? "discount"}`}</dt>
              <dd className="shrink-0 tabular-nums text-success-text">
                −<Money value={coupon} />
              </dd>
            </div>
          </dl>
        ) : null}
        <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-line-strong pt-4">
          <span className="text-base font-bold text-text">Total paid</span>
          <Money value={paid} className="text-lg font-bold tabular-nums text-text" />
        </div>
        {split !== null ? <HowYouPaid split={split} /> : null}
      </section>

      {order.tax_documents.length > 1 ? (
        <section aria-labelledby="receipt-documents" className="rounded-card border border-line bg-surface p-5 shadow-xs sm:p-6">
          <h2 id="receipt-documents" className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Documents
          </h2>
          <ul className="mt-3 divide-y divide-line">
            {order.tax_documents.map((doc) => (
              <DocumentRow key={doc.id} document={doc} />
            ))}
          </ul>
        </section>
      ) : null}

      <div className="rounded-card border border-line bg-surface px-5 py-3 shadow-xs">
        <Disclosure summary="Booking and order IDs" hint="For support">
          <dl className="space-y-3">
            <ReferenceRow label="Booking ID" value={group.id} />
            <ReferenceRow label="Order ID" value={order.id} />
          </dl>
          <p className="mt-3 text-xs">
            Quote these if you write to {SUPPORT.email} about this payment.
          </p>
        </Disclosure>
      </div>

      <p className="px-2 text-center text-xs text-pretty text-text-secondary">
        {isTaxInvoice(document)
          ? "This is a computer-generated tax invoice. The downloadable PDF is the formal copy."
          : "This is a receipt for your payment to V Solve Hub. It is not a tax invoice."}
      </p>
    </div>
  );
}
