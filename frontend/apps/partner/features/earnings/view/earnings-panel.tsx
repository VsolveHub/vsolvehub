"use client";

import {
  Badge,
  Button,
  Card,
  ErrorState,
  Skeleton,
  Spinner,
  formatDate,
  formatMoney,
  useT,
} from "@vsolve/ui";
import Link from "next/link";

import { Pictogram, type PictogramName } from "@/components/pictogram";

import {
  usePartnerBalance,
  usePartnerLedger,
  usePartnerPerformance,
  type LedgerEntry,
} from "../queries";
import { EarningsChart, toDailyEarnings } from "./earnings-chart";
import { PayoutAccountCard } from "./payout-account-card";
import { WithdrawCard } from "./withdraw-card";

/**
 * What the Partner has earned.
 *
 * ## Four numbers, not one
 *
 * "You have ₹4,200" is not true in any useful sense when ₹1,800 of it is held behind an open
 * quality case. A Partner planning their week needs to know which part is actually coming, so
 * the balance is shown split and the held part is labelled rather than folded into a total.
 *
 * ## Clearing is not on hold
 *
 * Money still inside the Customer's dispute window is waiting on time, not on a decision, so it
 * has its own tile. Only money a dispute or a case is freezing is called "on hold".
 *
 * ## Withdraw comes from the server's rules
 *
 * `WithdrawCard` draws itself from the withdrawal preview, and draws nothing while withdrawals
 * are switched off (contract 1.85.0).
 *
 * ## The cooling period is explained, not hidden
 *
 * A newly added account is verified and still unpayable for a day. Without saying so, the
 * Partner sees a verified account and no money, which reads as a bug.
 */

const STATUS_TONE: Record<string, "neutral" | "info" | "success" | "warning"> = {
  PENDING: "warning",
  AVAILABLE: "info",
  RESERVED: "info",
  PAID: "success",
  RELEASED: "neutral",
};

const STATUS_LABEL_KEY: Record<string, string> = {
  PENDING: "money.earnings.status.pending",
  AVAILABLE: "money.earnings.status.available",
  RESERVED: "money.earnings.status.reserved",
  PAID: "money.earnings.status.paid",
  RELEASED: "money.earnings.status.released",
};

/** Withdrawal fee lines and their refunds read as what they are, not as "for the work". */
function feeLabelKey(entry: LedgerEntry): string | null {
  if (entry.kind === "FEE") return "money.earnings.entry.withdrawalFee";
  if (entry.reason.startsWith("withdrawal_fee_refund")) {
    return "money.earnings.entry.withdrawalFeeRefund";
  }
  return null;
}

/** The rate TDS was held at (0.1 or 5), read from the line's own snapshot; null if it has none. */
function tdsRatePercent(entry: LedgerEntry): string | null {
  const basisPoints = (entry.calculation_snapshot as { rate_basis_points?: unknown } | null)
    ?.rate_basis_points;
  return typeof basisPoints === "number" ? String(basisPoints / 100) : null;
}

type LedgerOrigin = LedgerEntry["origin"];

/** Where a line's booking opens in this app; null when there is nothing to open. */
export function originHref(origin: LedgerOrigin): string | null {
  if (origin.type === "HOME_VISIT" && origin.booking_id) return `/work/jobs/${origin.booking_id}`;
  if (origin.type === "RENTAL" && origin.rental_booking_id) {
    return `/rentals/bookings?booking=${origin.rental_booking_id}`;
  }
  if (origin.engagement_id) return `/work/jobs/${origin.engagement_id}`;
  return null;
}

/** The day, or the first and last day, the money was for. */
function originDates(origin: LedgerOrigin): string {
  if (!origin.starts_on) return "";
  const start = formatDate(origin.starts_on);
  return origin.ends_on && origin.ends_on !== origin.starts_on
    ? `${start} – ${formatDate(origin.ends_on)}`
    : start;
}

/**
 * What a line was for: the service or item name (tappable to its booking), then its kind and
 * dates. Withdrawal fees keep their own wording.
 */
export function EntryOrigin({ entry }: { entry: LedgerEntry }) {
  const t = useT();
  const origin = entry.origin;
  const tdsRate = origin.type === "TDS" ? tdsRatePercent(entry) : null;
  const typeLabel =
    tdsRate !== null
      ? t("money.earnings.origin.TDSRate", { rate: tdsRate })
      : t(`money.earnings.origin.${origin.type}`);
  const title = origin.title || typeLabel;
  const href = originHref(origin);
  const meta = [
    origin.title ? typeLabel : "",
    origin.stage_position !== null && origin.stage_position !== undefined
      ? t("money.earnings.origin.stage", {
          position: origin.stage_position,
          label: origin.stage_label,
        })
      : "",
    originDates(origin),
    entry.kind === "REVERSAL" ? t("money.earnings.origin.refund") : "",
  ].filter(Boolean);

  return (
    <>
      {href ? (
        <Link
          href={href}
          aria-label={t("money.earnings.origin.open", { title })}
          className="block truncate font-semibold text-text underline-offset-2 hover:underline"
        >
          {title}
        </Link>
      ) : (
        <p className="truncate font-semibold text-text">{title}</p>
      )}
      {meta.length > 0 ? (
        <p className="text-xs text-text-muted">{meta.join(" · ")}</p>
      ) : null}
    </>
  );
}

const BALANCE_TONE = {
  info: "border-info-line bg-info-surface text-info-text",
  warning: "border-warning-line bg-warning-surface text-warning-text",
  success: "border-success-line bg-success-surface text-success-text",
} as const;

function BalanceTile({
  label,
  amountPaise,
  tone,
  icon,
}: {
  label: string;
  amountPaise: number;
  tone: keyof typeof BALANCE_TONE;
  icon: PictogramName;
}) {
  return (
    <div className={`rounded-plate border p-2.5 sm:p-3 ${BALANCE_TONE[tone]}`}>
      <p className="flex items-center gap-1 truncate text-[0.625rem] font-semibold uppercase tracking-wide sm:text-[0.6875rem]">
        <Pictogram name={icon} size="xs" />
        {label}
      </p>
      <p data-numeric className="mt-1 truncate text-base font-bold sm:text-lg">
        {formatMoney(amountPaise)}
      </p>
    </div>
  );
}

export function EarningsPanel() {
  const t = useT();
  const balance = usePartnerBalance();
  const ledger = usePartnerLedger();
  const performance = usePartnerPerformance();

  if (balance.isPending) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label={t("money.earnings.loading.ariaLabel")}>
        <Skeleton className="h-32 w-full rounded-[var(--radius-card)]" />
        <Skeleton className="h-48 w-full rounded-[var(--radius-card)]" />
        <Skeleton className="h-64 w-full rounded-[var(--radius-card)]" />
      </div>
    );
  }

  if (balance.isError || !balance.data) {
    return (
      <ErrorState
        title={t("money.earnings.error.title")}
        message={t("common.nothingChanged")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void balance.refetch()}
      />
    );
  }

  const data = balance.data;
  const entries = ledger.data?.pages.flatMap((page) => page.results) ?? [];
  const vsolveOutstanding = data.available_paise + data.reserved_paise + data.pending_paise;
  const monthDirect = performance.data?.month_direct_paise ?? 0;

  return (
    <div className="space-y-5">
      {/* Warning banner */}
      {data.held_paise > 0 ? (
        <div className="flex gap-3 rounded-card border border-warning-line bg-warning-surface p-4">
          <Pictogram name="later" size="sm" className="mt-0.5 shrink-0 text-warning-text" />
          <div>
            <p className="text-sm font-semibold text-warning-text">
              {t("money.earnings.onHold.title")}
            </p>
            <p className="mt-0.5 text-sm text-warning-text/80">
              {t("money.earnings.onHold.body")}
            </p>
          </div>
        </div>
      ) : null}

      {/* Earnings lead. A direct-paid crew job is real income even though it is
          not money Vsolve can pay a second time. */}
      <Card className="p-5">
        <p className="text-sm font-semibold text-text-secondary">{t("money.earnings.totalThisMonth.title")}</p>
        {performance.isPending ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-text-secondary">
            <Spinner size="sm" />
            {t("money.earnings.totalThisMonth.loading")}
          </p>
        ) : performance.isError || !performance.data ? (
          <p className="mt-2 text-sm text-text-secondary">{t("money.earnings.totalThisMonth.unavailable")}</p>
        ) : (
          <>
            <p data-numeric className="mt-1 text-4xl font-bold leading-tight text-text">
              {formatMoney(performance.data.month_net_paise)}
            </p>
            <p className="mt-2 text-sm text-text-secondary">
              {monthDirect > 0
                ? t("money.earnings.totalThisMonth.directNote", { amount: formatMoney(monthDirect) })
                : t("money.earnings.totalThisMonth.genericNote")}
            </p>
          </>
        )}
      </Card>

      <Card className="p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-text-secondary">{t("money.earnings.vsolveBalance.title")}</h2>
            <p className="mt-1 text-xs leading-5 text-text-secondary">
              {t("money.earnings.vsolveBalance.subtitle")}
            </p>
          </div>
          <p data-numeric className="shrink-0 text-2xl font-bold text-text">
            {formatMoney(vsolveOutstanding)}
          </p>
        </div>
        {vsolveOutstanding === 0 && monthDirect > 0 ? (
          <p className="mt-3 rounded-plate bg-info-surface px-3 py-2 text-xs leading-5 text-info-text">
            {t("money.earnings.vsolveBalance.nothingDue", { amount: formatMoney(monthDirect) })}
          </p>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <BalanceTile label={t("money.earnings.tile.ready")} amountPaise={data.available_paise} tone="info" icon="money" />
          <BalanceTile label={t("money.earnings.tile.clearing")} amountPaise={data.clearing_paise} tone="info" icon="time" />
          <BalanceTile label={t("money.earnings.tile.onHold")} amountPaise={data.held_paise} tone="warning" icon="held" />
          <BalanceTile label={t("money.earnings.tile.onTheWay")} amountPaise={data.reserved_paise} tone="success" icon="go" />
        </div>
        <p className="mt-3 text-xs leading-5 text-text-secondary">
          {data.clearing_paise > 0 ? `${t("money.earnings.clearingNote")} ` : ""}
          {t("money.earnings.paidSoFar")}{" "}
          <span data-numeric className="font-semibold text-text">
            {formatMoney(data.paid_paise)}
          </span>
        </p>
      </Card>

      <WithdrawCard />

      <Card className="p-5">
        <h2 className="text-base font-bold text-text">{t("money.earnings.howYouAreDoing")}</h2>
        <div className="mt-3">
          {/* The series is the server's, not a regrouping of the ledger page this screen
              happens to hold — see `toDailyEarnings`. Its own loading and failure states are
              rendered here rather than falling back to the ledger, because a chart drawn from
              a partial source is the failure this replaced. */}
          {performance.isError ? (
            <p className="rounded-card border border-line bg-surface-sunken p-4 text-sm text-text-secondary">
              {t("money.earnings.trend.error")}
            </p>
          ) : performance.isPending ? (
            <p className="flex items-center gap-2 p-4 text-sm text-text-secondary">
              <Spinner size="sm" />
              {t("money.earnings.trend.loading")}
            </p>
          ) : (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3">
                <div className="rounded-plate border border-line bg-surface-sunken p-3">
                  <p className="text-xs font-semibold text-text-secondary">{t("money.earnings.earnedToday")}</p>
                  <p data-numeric className="mt-1 text-xl font-bold text-text">
                    {formatMoney(performance.data?.today_net_paise ?? 0)}
                  </p>
                </div>
                <div className="rounded-plate border border-line bg-surface-sunken p-3">
                  <p className="text-xs font-semibold text-text-secondary">
                    {t("money.earnings.jobsDoneThisMonth")}
                  </p>
                  <p data-numeric className="mt-1 text-xl font-bold text-text">
                    {performance.data?.month_jobs ?? 0}
                  </p>
                </div>
              </div>
              <EarningsChart days={toDailyEarnings(performance.data?.daily ?? [])} />
            </>
          )}
        </div>
      </Card>

      <PayoutAccountCard />

      {/* Recent Activity */}
      <section aria-labelledby="ledger">
        <h2 id="ledger" className="text-base font-bold text-text">
          {t("money.earnings.recentActivity")}
        </h2>

        {ledger.isPending ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-text-secondary">
            <Spinner size="sm" />
            {t("money.earnings.loading")}
          </p>
        ) : null}

        {!ledger.isPending && entries.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            {t("money.earnings.noActivity")}
          </p>
        ) : null}

        {entries.length > 0 ? (
          <div className="mt-3 overflow-hidden rounded-card border border-line">
            {/* Table header */}
            <div className="flex items-center justify-between bg-surface-sunken px-4 py-2">
              <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-text-muted">
                {t("money.earnings.table.status")}
              </span>
              <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-text-muted">
                {t("money.earnings.table.amount")}
              </span>
            </div>

            {/* Entries */}
            <ul className="list-none divide-y divide-line">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-3 bg-surface px-4 py-3"
                >
                  <div className="min-w-0">
                    {feeLabelKey(entry) ? null : <EntryOrigin entry={entry} />}
                    <Badge
                      className={feeLabelKey(entry) ? undefined : "mt-1"}
                      tone={STATUS_TONE[entry.status] ?? "neutral"}
                    >
                      {STATUS_LABEL_KEY[entry.status] ? t(STATUS_LABEL_KEY[entry.status]!) : entry.status}
                    </Badge>
                    {feeLabelKey(entry) ? (
                      <p className="mt-1 text-sm text-text-secondary">{t(feeLabelKey(entry)!)}</p>
                    ) : entry.origin.type === "TDS" ? null : (
                      <>
                        <p className="mt-1 text-sm text-text-secondary">
                          {t(entry.origin.type === "CANCELLATION_FEE_SHARE" ? "money.earnings.entry.cancellationFee" : "money.earnings.entry.forTheWork", {
                            amount: formatMoney(entry.gross_paise),
                          })}
                          {entry.commission_paise > 0 ? (
                            <>
                              {" "}
                              {t("money.earnings.entry.lessCommission", {
                                amount: formatMoney(entry.commission_paise),
                              })}
                            </>
                          ) : null}
                        </p>
                        {entry.reason ? (
                          <p className="mt-0.5 text-xs text-text-muted">{entry.reason}</p>
                        ) : null}
                      </>
                    )}
                  </div>
                  <span data-numeric className="shrink-0 text-base font-bold text-text">
                    {formatMoney(entry.net_paise)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {ledger.hasNextPage ? (
          <div className="mt-4 flex justify-center">
            <Button
              variant="outline"
              icon={<Pictogram name="more" size="xs" />}
              loading={ledger.isFetchingNextPage}
              loadingLabel={t("money.earnings.loading")}
              onClick={() => void ledger.fetchNextPage()}
            >
              {t("money.earnings.loadMore")}
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
