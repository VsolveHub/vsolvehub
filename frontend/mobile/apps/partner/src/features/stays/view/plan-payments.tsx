import { useState } from "react";
import { Pressable, View } from "react-native";
import { enquiryDate } from "./enquiries-ui";

import { useQuery } from "@tanstack/react-query";
import { describeError } from "@vsolve/query/native";
import { Badge, COLOR_TOKENS, EmptyState, Text, cn, formatMoney, useT } from "@vsolve/mobile-ui";
import { Receipt, Sparkles } from "lucide-react-native";

import { SharingUnavailableError, sharePdf } from "../pdf-document";
import { HOST_PAYMENTS_KEY, fetchHostDocumentPdf, fetchHostPayments, type HostPayment } from "../plan-queries";

function day(value: string | null | undefined): string {
  return value ? enquiryDate(value) : "";
}

/**
 * Every payment the host made to the platform (host plans, bought featured slots), so they
 * can see what they paid, for which period, and the reference to quote to support.
 */
export function PlanPayments() {
  const t = useT();
  const payments = useQuery({ queryKey: HOST_PAYMENTS_KEY, queryFn: fetchHostPayments });
  const rows = payments.data ?? [];
  const total = rows.reduce((sum, row) => sum + row.amount_paise - row.refunded_paise, 0);

  return (
    <View className="rounded-card border border-line bg-surface p-5">
      <View className="flex-row flex-wrap items-baseline justify-between gap-2">
        <Text accessibilityRole="header" className="text-lg font-bold text-text">{t("stays.payments.heading")}</Text>
        {rows.length > 0 ? (
          <Text className="text-sm text-text-secondary">
            {t("stays.payments.total", { amount: formatMoney(total) })}
          </Text>
        ) : null}
      </View>
      <Text className="mt-1 text-sm text-text-secondary">{t("stays.payments.intro")}</Text>

      {payments.isLoading ? <Text className="mt-3 text-sm text-text-secondary">{t("common.loading")}</Text> : null}
      {payments.error ? (
        <Text className="mt-3 text-sm text-danger-text">{friendlyErrorMessage(payments.error)}</Text>
      ) : null}
      {payments.isSuccess && rows.length === 0 ? (
        <EmptyState compact borderStyle="solid" title={t("stays.payments.emptyTitle")} description={t("stays.payments.emptyBody")} />
      ) : null}

      {rows.length > 0 ? (
        <View className="mt-4 rounded-control border border-line">
          {rows.map((row, index) => (
            <PaymentRow key={`${row.kind}-${row.id}`} row={row} className={index > 0 ? "border-t border-line" : undefined} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

type PdfState = "idle" | "working" | "failed" | "unavailable";

/** One invoice or credit note: fetched through the API client and handed to the share sheet. */
function DocumentDownload({ id, number, credit }: { id: string; number?: string | null; credit: boolean }) {
  const t = useT();
  const [state, setState] = useState<PdfState>("idle");

  async function share() {
    setState("working");
    try {
      const bytes = await fetchHostDocumentPdf(id);
      await sharePdf(bytes, number || id, label);
      setState("idle");
    } catch (error) {
      setState(error instanceof SharingUnavailableError ? "unavailable" : "failed");
    }
  }

  const label = t(credit ? "stays.payments.downloadCreditNote" : "stays.payments.downloadInvoice");
  const working = state === "working";
  return (
    <View className="items-start gap-1">
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ busy: working, disabled: working }}
        className="min-h-11 justify-center"
        onPress={() => void share()}
        disabled={working}
      >
        <Text className="text-sm text-text underline">
          {working ? t("common.loading") : number ? `${number} · ${label}` : label}
        </Text>
      </Pressable>
      {state === "failed" ? (
        <Text className="text-xs text-danger-text" accessibilityRole="alert">
          {t("stays.payments.pdfFailed")}
        </Text>
      ) : null}
      {state === "unavailable" ? (
        <Text className="text-xs text-danger-text" accessibilityRole="alert">
          {t("stays.payments.pdfUnavailable")}
        </Text>
      ) : null}
    </View>
  );
}

/** A credit note the server lists on a refunded purchase. */
function creditNotes(row: HostPayment): { id: string; number: string }[] {
  return (row.credit_notes ?? []).map((note) => ({ id: String(note.id), number: String(note.number) }));
}

export function PaymentRow({ row, className }: { row: HostPayment; className?: string }) {
  const t = useT();
  const Icon = row.kind === "PLAN" ? Receipt : Sparkles;
  const refunded = row.refunded_paise > 0;
  return (
    <View className={cn("flex-row flex-wrap items-start justify-between gap-3 px-4 py-3", className)}>
      <View className="min-w-0 max-w-full flex-row gap-3">
        <Icon size={16} color={COLOR_TOKENS.textSecondary} className="mt-0.5 shrink-0" />
        <View className="min-w-0 shrink">
          <Text className="text-sm font-semibold text-text">
            {row.kind === "PLAN" ? row.item : t("stays.payments.slot")}
            {row.detail ? <Text className="font-normal text-text-secondary"> · {row.detail}</Text> : null}
          </Text>
          <Text className="text-xs text-text-secondary">
            {t("stays.payments.paidOn", { date: day(row.paid_at) })}
            {row.starts_at && row.ends_at
              ? ` · ${t("stays.payments.period", { from: day(row.starts_at), to: day(row.ends_at) })}`
              : ""}
          </Text>
          <Text selectable className="text-xs text-text-muted">
            {t("stays.payments.reference", { ref: row.reference })}
          </Text>
          {row.document_id ? (
            <DocumentDownload id={row.document_id} number={row.invoice_number} credit={false} />
          ) : null}
          {creditNotes(row).map((note) => (
            <DocumentDownload key={note.id} id={note.id} number={note.number} credit />
          ))}
        </View>
      </View>
      <View className="max-w-full items-end">
        <Text className="text-right text-sm font-bold tabular-nums text-navy-900">
          {row.gst_paise > 0
            ? t("stays.payments.split", {
                base: formatMoney(row.base_paise),
                gst: formatMoney(row.gst_paise),
                total: formatMoney(row.amount_paise),
              })
            : formatMoney(row.amount_paise)}
        </Text>
        {refunded ? (
          <Badge tone="neutral">{t("stays.payments.refunded", { amount: formatMoney(row.refunded_paise) })}</Badge>
        ) : null}
      </View>
    </View>
  );
}

function friendlyErrorMessage(error: unknown, fallback = "") {
  return describeError(error, "mutation").message || fallback;
}
