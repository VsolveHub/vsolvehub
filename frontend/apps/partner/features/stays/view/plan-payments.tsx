"use client";

import { useQuery } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, EmptyState, formatDate, formatMoney, useT } from "@vsolve/ui";
import { Receipt, Sparkles } from "lucide-react";

import { HOST_PAYMENTS_KEY, fetchHostPayments, type HostPayment } from "../plan-queries";
import { PUBLIC_API_BASE_URL } from "@/lib/api/config";

function day(value: string | null | undefined): string {
  return value ? formatDate(value) : "";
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
    <section
      aria-labelledby="stay-payments-heading"
      className="rounded-[var(--radius-card)] border border-line bg-surface p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="stay-payments-heading" className="text-lg font-bold text-text">
          {t("stays.payments.heading")}
        </h2>
        {rows.length > 0 ? (
          <p className="text-sm text-text-secondary">
            {t("stays.payments.total", { amount: formatMoney(total) })}
          </p>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-text-secondary">{t("stays.payments.intro")}</p>

      {payments.isLoading ? <p className="mt-3 text-sm text-text-secondary">{t("common.loading")}</p> : null}
      {payments.error ? (
        <p className="mt-3 text-sm text-danger-text">{friendlyErrorMessage(payments.error)}</p>
      ) : null}
      {payments.isSuccess && rows.length === 0 ? (
        <EmptyState compact title={t("stays.payments.emptyTitle")} description={t("stays.payments.emptyBody")} />
      ) : null}

      {rows.length > 0 ? (
        <ul className="mt-4 divide-y divide-line rounded-control border border-line">
          {rows.map((row) => (
            <PaymentRow key={`${row.kind}-${row.id}`} row={row} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function PaymentRow({ row }: { row: HostPayment }) {
  const t = useT();
  const Icon = row.kind === "PLAN" ? Receipt : Sparkles;
  const refunded = row.refunded_paise > 0;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 gap-3">
        <Icon className="mt-0.5 size-4 shrink-0 text-text-secondary" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-text">
            {row.kind === "PLAN" ? row.item : t("stays.payments.slot")}
            {row.detail ? <span className="font-normal text-text-secondary"> · {row.detail}</span> : null}
          </p>
          <p className="text-xs text-text-secondary">
            {t("stays.payments.paidOn", { date: day(row.paid_at) })}
            {row.starts_at && row.ends_at
              ? ` · ${t("stays.payments.period", { from: day(row.starts_at), to: day(row.ends_at) })}`
              : ""}
          </p>
          <p className="text-xs text-text-muted">{t("stays.payments.reference", { ref: row.reference })}</p>
          {row.document_id ? (
            <a className="text-sm underline" href={`${PUBLIC_API_BASE_URL}/api/v1/partner/stays/documents/${row.document_id}/pdf`}>
              {row.invoice_number} · Download invoice
            </a>
          ) : null}
          {row.credit_notes?.map((note) => (
            <a key={String(note.id)} className="block text-sm underline"
              href={`${PUBLIC_API_BASE_URL}/api/v1/partner/stays/documents/${String(note.id)}/pdf`}>
              {String(note.number)} · Download credit note
            </a>
          ))}
        </div>
      </div>
      <div className="text-right">
        <p className="text-sm font-bold tabular-nums text-navy-900">
          {formatMoney(row.base_paise)} + GST {formatMoney(row.gst_paise)} = {formatMoney(row.amount_paise)}
        </p>
        {refunded ? (
          <Badge tone="neutral">{t("stays.payments.refunded", { amount: formatMoney(row.refunded_paise) })}</Badge>
        ) : null}
      </div>
    </li>
  );
}
