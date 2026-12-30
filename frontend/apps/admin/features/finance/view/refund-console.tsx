"use client";

import { Badge, Button, Card, ErrorState, Field, Input, Readout, Spinner, Textarea, cn, formatMoney } from "@vsolve/ui";
import { Plus, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import type { Schemas } from "@vsolve/api-client";

import { maskId } from "@/features/shared/identifiers";
import {
  MAX_UNITS,
  STARTED_BY_LABEL,
  STARTED_BY_MEANING,
  STARTED_BY_TONE,
  paidForLabel,
  reasonLabel,
  type RefundStartedBy,
  RECONCILIATION_LABEL,
  RECONCILIATION_TONE,
  STATUS_LABEL,
  STATUS_MEANING,
  STATUS_TONE,
  amountLabel,
  isOutcomeUnknown,
  parseUnitIds,
  validateRefund,
  type RefundDraft,
} from "../model/refunds";
import {
  isInProgress,
  isKeyReused,
  isProviderUnavailable,
  isRefundRefused,
  isStepUpRequired,
  useReconcileRefund,
  useRetryRefund,
  useRequestRefund,
  useOperationsRefunds,
} from "../queries";

/**
 * Issuing a refund, and asking the provider what became of one.
 *
 * ## The console holds no refund it was not just handed
 *
 * There is no staff read of a refund in the contract, so everything on screen is the
 * response to the command that ran. That limitation is stated rather than
 * papered over: an empty panel labelled "Refunds" reads as "there are none
 * pending", which would be a claim about money made from no data at all.
 *
 * ## `202` is not "refunded"
 *
 * The created refund comes back as `REQUESTED`, before anything reaches the
 * provider. Every status gets its own sentence, and the ones that mean "we do
 * not know yet" say so — because the failure mode here is an operator telling a
 * Customer their money is on the way, and then a second operator issuing the
 * refund again.
 */

const EMPTY: RefundDraft = { orderId: "", unitIds: "", reasonCode: "" };

/**
 * Where a refund goes. The bill it reverses can be more than the money returned: a coupon's share
 * was never the customer's money, and V Coins come back as coins.
 */
function RefundShares({ refund }: { refund: Schemas["Refund"] }) {
  const parts = [
    refund.online_paise ? `${formatMoney(refund.online_paise)} online` : null,
    refund.wallet_paise ? `${formatMoney(refund.wallet_paise)} to wallet` : null,
    refund.coin_share_paise ? `${formatMoney(refund.coin_share_paise)} as V Coins` : null,
    refund.coupon_share_paise ? `${formatMoney(refund.coupon_share_paise)} coupon, not returned` : null,
  ].filter((part) => part !== null);
  if (refund.cash_paise === refund.amount.amount_paise && refund.wallet_paise === 0) return null;
  return (
    <span className="mt-1 block text-xs font-normal text-text-secondary">
      {parts.join(" · ")} · bill reversed {formatMoney(refund.amount.amount_paise)}
    </span>
  );
}

function RefundCard({
  refund,
  onReconcile,
  isReconciling,
  reconcileError,
}: {
  refund: Schemas["Refund"];
  onReconcile: () => void;
  isReconciling: boolean;
  reconcileError: unknown;
}) {
  return (
    <Card padding="none" className="p-4 shadow-none sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-text">This refund</h3>
        <div className="flex flex-wrap gap-2">
          <Badge tone={STATUS_TONE[refund.status]}>{STATUS_LABEL[refund.status]}</Badge>
          <Badge tone={RECONCILIATION_TONE[refund.reconciliation_state]}>
            {RECONCILIATION_LABEL[refund.reconciliation_state]}
          </Badge>
        </div>
      </div>

      <p className="mt-1 text-sm text-text-secondary">
        Reference <span data-numeric>{maskId(refund.id)}</span>
        {refund.provider_refund_id ? (
          <>
            {" · provider "}
            <span data-numeric>{refund.provider_refund_id}</span>
          </>
        ) : null}
      </p>

      <div className="mt-4">
        <Readout label={amountLabel(refund.status)} value={formatMoney(refund.cash_paise)} size="sm" />
        <RefundShares refund={refund} />
      </div>

      <p className="mt-4 max-w-prose text-sm leading-6 text-text-secondary">
        {STATUS_MEANING[refund.status]}
      </p>

      {refund.failure_code ? (
        <p className="mt-2 text-sm text-danger-text">
          Provider code <span data-numeric>{refund.failure_code}</span>
        </p>
      ) : null}

      {refund.allocations.length > 0 ? (
        <>
          <h4 className="mt-4 text-sm font-bold text-text">Bill reversed, per visit</h4>
          <ul className="mt-1 flex list-none flex-col gap-1 p-0 text-sm text-text-secondary">
            {refund.allocations.map((allocation) => (
              <li key={allocation.id}>
                <span data-numeric>{maskId(allocation.fulfilment_unit_id)}</span> —{" "}
                <span data-numeric>{formatMoney(allocation.amount.amount_paise)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {isOutcomeUnknown(refund) ? (
        <p className="mt-4 max-w-prose text-sm font-semibold text-warning-text">
          The outcome is not settled. Do not issue a second refund for these
          visits — reconcile this one to find out where it got to.
        </p>
      ) : null}

      {reconcileError ? (
        <ErrorState
          inline
          className="mt-4"
          severity={isProviderUnavailable(reconcileError) ? "warning" : "error"}
          title={
            isProviderUnavailable(reconcileError)
              ? "We could not reach the provider"
              : isStepUpRequired(reconcileError)
                ? "Confirm it is you again"
                : "We could not reconcile this refund"
          }
          message={
            isProviderUnavailable(reconcileError)
              ? "The refund is unchanged and nothing was sent. Try again shortly — do not issue another refund."
              : isStepUpRequired(reconcileError)
                ? "Your confirmation has lapsed. Confirm above and try again. The refund is unchanged."
                : "The refund is unchanged. Check your connection and try again."
          }
        />
      ) : null}

      <div className="mt-4">
        <Button
          variant="outline"
          onClick={onReconcile}
          loading={isReconciling}
          loadingLabel="Asking the provider"
        >
          Ask the provider what happened
        </Button>
      </div>
    </Card>
  );
}

export function RefundConsole({ onStepUpRequired }: { onStepUpRequired: (reason: string) => void }) {
  const [draft, setDraft] = useState<RefundDraft>(() => ({ ...EMPTY, orderId: typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("order") ?? "" }));
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const create = useRequestRefund();
  const reconcile = useReconcileRefund();
  const retry = useRetryRefund();
  const refundsQuery = useOperationsRefunds();

  const allRefunds = refundsQuery.data?.pages.flatMap((page) => page.results) ?? [];
  const [startedBy, setStartedBy] = useState<RefundStartedBy | "ALL">("ALL");
  const [issuing, setIssuing] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("order"));
  const shownRefunds =
    startedBy === "ALL" ? allRefunds : allRefunds.filter((r) => r.started_by === startedBy);
  const countBy = (who: RefundStartedBy) => allRefunds.filter((r) => r.started_by === who).length;

  const errors = validateRefund(draft);
  const units = parseUnitIds(draft.unitIds);

  // Whichever refund the console was last handed. Never read back from the
  // server, because there is no read.
  const refund = reconcile.data ?? create.data ?? null;

  function set<K extends keyof RefundDraft>(key: K, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    setConfirming(false);
    if (create.isError || create.isSuccess) create.reset();
    reconcile.reset();
  }

  function raiseStepUp(error: unknown, what: string) {
    if (isStepUpRequired(error)) {
      onStepUpRequired(`Your confirmation lapsed before ${what}. Nothing was changed.`);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Card padding="none" className="overflow-hidden">
        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-text">All refunds</h2>
            <p className="mt-0.5 max-w-prose text-xs leading-5 text-text-secondary sm:text-sm">
              Every refund, including the ones the system started on its own after a
              cancellation. Reconcile asks the payment provider where a refund has got to. A failed refund can be sent again.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={!refundsQuery.isRefetching ? <RefreshCw aria-hidden className="h-3.5 w-3.5" /> : undefined}
              onClick={() => refundsQuery.refetch()}
              loading={refundsQuery.isRefetching}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-expanded={issuing}
              icon={issuing ? <X aria-hidden className="h-3.5 w-3.5" /> : <Plus aria-hidden className="h-3.5 w-3.5" />}
              onClick={() => setIssuing((on) => !on)}
            >
              {issuing ? "Close" : "Refund several visits of one order…"}
            </Button>
          </div>
        </div>

        {issuing || confirming || create.isError || refund ? (
          <div className="space-y-4 border-t border-line bg-surface-sunken/40 p-4 sm:p-5">
            {issuing ? (
              <Card padding="none" className="p-4 shadow-none sm:p-5">
                <h2 className="text-[15px] font-semibold tracking-tight text-text">
                  Refund several visits on one Order
                </h2>
                <p className="mt-1 max-w-prose text-xs leading-5 text-text-secondary sm:text-sm sm:leading-6">
                  To refund or cancel one visit, open it from Home services › Bookings — no ids needed.
                  For several visits on one Order, this form does not choose an amount: Django works out
                  how much is left on each one and cannot refund more than was paid.
                </p>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="Order id" required error={submitted ? errors.orderId : undefined}>
                    <Input
                      value={draft.orderId}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => set("orderId", event.target.value)}
                    />
                  </Field>

                  <Field
                    label="Reason code"
                    description="As Operations records it, for example service-not-delivered."
                    required
                    error={submitted ? errors.reasonCode : undefined}
                  >
                    <Input
                      value={draft.reasonCode}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => set("reasonCode", event.target.value)}
                    />
                  </Field>
                </div>

                <Field
                  className="mt-4"
                  label="Fulfilment unit ids"
                  description={`One id per line. Up to ${MAX_UNITS} visits in one refund.`}
                  required
                  error={submitted ? errors.unitIds : undefined}
                >
                  <Textarea
                    rows={4}
                    value={draft.unitIds}
                    spellCheck={false}
                    onChange={(event) => set("unitIds", event.target.value)}
                  />
                </Field>

                {!confirming ? (
                  <Button
                    className="mt-4"
                    variant="outline"
                    onClick={() => {
                      setSubmitted(true);
                      if (Object.keys(errors).length === 0) setConfirming(true);
                    }}
                  >
                    Review this refund
                  </Button>
                ) : null}
              </Card>
            ) : null}

            {confirming ? (
              <Card padding="none" className="border-danger-line bg-danger-surface p-4 sm:p-5">
                <h3 className="text-base font-bold text-danger-text">
                  Confirm — this sends money back to a Customer
                </h3>
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
                  <dt className="text-text-muted">Order</dt>
                  <dd className="text-text" data-numeric>
                    {maskId(draft.orderId)}
                  </dd>
                  <dt className="text-text-muted">Visits</dt>
                  <dd className="text-text" data-numeric>
                    {units.length}
                  </dd>
                  <dt className="text-text-muted">Reason</dt>
                  <dd className="text-text">{draft.reasonCode.trim()}</dd>
                </dl>

                <p className="mt-3 max-w-prose text-sm leading-6 text-text-secondary">
                  Django refunds whatever is still refundable on those visits. There is
                  no command in this console that takes a refund back.
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    variant="danger"
                    loading={create.isPending}
                    loadingLabel="Requesting the refund"
                    onClick={() =>
                      create.mutate(
                        {
                          orderId: draft.orderId,
                          fulfilmentUnitIds: units,
                          reasonCode: draft.reasonCode,
                        },
                        {
                          onSuccess: () => setConfirming(false),
                          onError: (error) => raiseStepUp(error, "the refund was requested"),
                        },
                      )
                    }
                  >
                    Request this refund
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirming(false)}>
                    Go back
                  </Button>
                </div>
              </Card>
            ) : null}

            {create.isError ? (
              <ErrorState
                severity={isInProgress(create.error) ? "warning" : "error"}
                title={
                  isStepUpRequired(create.error)
                    ? "Confirm it is you again"
                    : isInProgress(create.error)
                      ? "This refund is still being processed"
                      : isKeyReused(create.error)
                        ? "Those details do not match the earlier attempt"
                        : isRefundRefused(create.error)
                          ? "This refund was not accepted"
                          : "We could not request the refund"
                }
                message={
                  isStepUpRequired(create.error)
                    ? "Your confirmation lapsed. Confirm above and try again. Nothing was refunded."
                    : isInProgress(create.error)
                      ? "An identical request has not finished. Wait rather than sending it again — a second refund would be a second payment."
                      : isKeyReused(create.error)
                        ? "An earlier refund for this Order and these visits used different details. Find out what already exists before sending this again."
                        : isRefundRefused(create.error)
                          ? `${(create.error as Error).message} Nothing was refunded.`
                          : "Nothing was refunded. Check your connection and try again."
                }
              />
            ) : null}

            {refund ? (
              <RefundCard
                refund={refund}
                isReconciling={reconcile.isPending}
                reconcileError={reconcile.error}
                onReconcile={() =>
                  reconcile.mutate(refund.id, {
                    onError: (error) => raiseStepUp(error, "the provider was asked"),
                  })
                }
              />
            ) : null}
          </div>
        ) : null}

        {retry.isError && !isStepUpRequired(retry.error) ? (
          <div className="border-t border-line p-4 sm:p-5">
            <ErrorState
              inline
              title="The refund was not sent again"
              message={retry.error instanceof Error ? retry.error.message : "Nothing was changed. Try again."}
            />
          </div>
        ) : null}

        {refundsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2.5 border-t border-line px-4 py-12 text-sm text-text-secondary">
            <Spinner size="sm" />
            <span>Loading refunds...</span>
          </div>
        ) : refundsQuery.isError ? (
          <div className="border-t border-line p-4 sm:p-5">
            <ErrorState
              inline
              title="Could not load refunds"
              message="Check your connection or session step-up status and try again."
            />
          </div>
        ) : allRefunds.length === 0 ? (
          <div className="border-t border-line px-4 py-10 text-center text-sm text-text-muted">
            No refunds recorded yet.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-sunken/35 px-4 py-3 sm:px-5">
              <div
                role="group"
                aria-label="Show refunds started by"
                className="inline-flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto overflow-y-hidden rounded-control bg-surface-sunken p-1 ring-1 ring-inset ring-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {(["ALL", "AUTOMATIC", "CUSTOMER", "OPERATIONS"] as const).map((who) => {
                  const active = startedBy === who;
                  return (
                    <button
                      key={who}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStartedBy(who)}
                      className={cn(
                        "min-h-8 shrink-0 whitespace-nowrap rounded-[6px] px-3 py-1 text-xs transition-all",
                        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring",
                        active
                          ? "bg-surface font-semibold text-text shadow-2xs"
                          : "font-medium text-text-secondary hover:text-text",
                      )}
                    >
                      {who === "ALL"
                        ? `All (${allRefunds.length})`
                        : `${STARTED_BY_LABEL[who]} (${countBy(who)})`}
                    </button>
                  );
                })}
              </div>
              <span className="hidden text-xs font-medium text-text-muted tabular-nums sm:inline">
                Showing {shownRefunds.length}
                {refundsQuery.hasNextPage ? "+" : ""}{" "}
                {shownRefunds.length === 1 ? "refund" : "refunds"}
              </span>
            </div>

            {shownRefunds.length === 0 ? (
              <p className="border-t border-line px-4 py-8 text-center text-sm text-text-muted sm:px-5">
                None in the refunds loaded so far.
                {refundsQuery.hasNextPage ? " Load more to look further back." : ""}
              </p>
            ) : (
              <div className="overflow-x-auto lg:border-t lg:border-line">
                <table className="block w-full border-collapse text-left text-xs sm:text-sm lg:table">
                  <thead className="hidden border-b border-line bg-surface-sunken/50 text-xs font-semibold uppercase tracking-wider text-text-muted lg:table-header-group">
                    <tr>
                      <th className="py-2.5 pl-5 pr-3">When</th>
                      <th className="px-3 py-2.5">For and why</th>
                      <th className="px-3 py-2.5">Started by</th>
                      <th className="px-3 py-2.5 text-right">Refund amount</th>
                      <th className="px-3 py-2.5">Where it is</th>
                      <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="block space-y-3 bg-surface-sunken/20 p-3.5 sm:p-4 lg:table-row-group lg:space-y-0 lg:divide-y lg:divide-line lg:bg-surface lg:p-0">
                    {shownRefunds.map((r) => (
                      <tr
                        key={r.id}
                        className="grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-card border border-line bg-surface p-3.5 align-middle shadow-2xs transition-colors hover:bg-surface-hover/70 lg:table-row lg:rounded-none lg:border-0 lg:p-0 lg:shadow-none"
                      >
                        <td
                          className="order-4 col-span-1 flex flex-col justify-center text-xs text-text-secondary lg:order-none lg:table-cell lg:whitespace-nowrap lg:py-3.5 lg:pl-5 lg:pr-3"
                          data-numeric
                        >
                          <span className="text-xs font-medium text-text-muted lg:hidden">When</span>
                          <span className="tabular-nums">
                            {new Intl.DateTimeFormat("en-IN", {
                              dateStyle: "medium",
                              timeStyle: "short",
                              timeZone: "Asia/Kolkata",
                            }).format(new Date(r.created_at))}
                          </span>
                        </td>
                        <td className="order-1 col-span-2 lg:order-none lg:table-cell lg:px-3 lg:py-3.5">
                          <span className="block text-sm font-semibold text-text">{paidForLabel(r.paid_for)}</span>
                          <span className="mt-0.5 block text-xs text-text-secondary sm:text-[13px]">
                            {reasonLabel(r.reason_code)}
                          </span>
                          <span className="mt-1 block font-mono text-xs text-text-muted break-all" data-numeric>
                            {r.order_id ? `Order ${maskId(r.order_id)} · ` : ""}Refund {maskId(r.id)}
                          </span>
                        </td>
                        <td className="order-5 col-span-1 flex flex-col items-end justify-center lg:order-none lg:table-cell lg:px-3 lg:py-3.5 lg:text-left">
                          <span className="mb-1 text-xs font-medium text-text-muted lg:hidden">Started by</span>
                          <span title={STARTED_BY_MEANING[r.started_by]}>
                            <Badge tone={STARTED_BY_TONE[r.started_by]}>
                              {STARTED_BY_LABEL[r.started_by]}
                            </Badge>
                          </span>
                        </td>
                        <td
                          className="order-2 col-span-1 flex flex-col justify-center lg:order-none lg:table-cell lg:px-3 lg:py-3.5 lg:text-right"
                          data-numeric
                        >
                          <span className="text-xs font-medium text-text-muted lg:hidden">{amountLabel(r.status)}</span>
                          <span className="text-base font-bold text-text tabular-nums lg:text-sm lg:font-semibold">
                            {formatMoney(r.cash_paise)}
                          </span>
                          <RefundShares refund={r} />
                        </td>
                        <td className="order-3 col-span-1 flex flex-col items-end justify-center lg:order-none lg:table-cell lg:px-3 lg:py-3.5 lg:text-left">
                          <span className="mb-1 text-xs font-medium text-text-muted lg:hidden">Status</span>
                          <div className="flex flex-col items-end gap-1 lg:items-start">
                            <Badge tone={STATUS_TONE[r.status]} dot>
                              {STATUS_LABEL[r.status]}
                            </Badge>
                            {r.reconciliation_state !== "IN_SYNC" ? (
                              <Badge tone={RECONCILIATION_TONE[r.reconciliation_state]}>
                                {RECONCILIATION_LABEL[r.reconciliation_state]}
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                        <td className="order-6 col-span-2 flex justify-end border-t border-line pt-2.5 lg:order-none lg:table-cell lg:border-t-0 lg:py-3.5 lg:pl-3 lg:pr-5 lg:text-right">
                          {r.status === "FAILED" && r.replaced_by_id === null ? (
                            <Button
                              size="sm"
                              className="mr-2 w-full lg:w-auto"
                              loading={retry.isPending && retry.variables === r.id}
                              onClick={() => {
                                retry.mutate(r.id, {
                                  onError: (error) => raiseStepUp(error, "the refund was sent again"),
                                });
                              }}
                            >
                              Send again
                            </Button>
                          ) : null}
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full lg:w-auto"
                            loading={reconcile.isPending && reconcile.variables === r.id}
                            onClick={() => {
                              reconcile.mutate(r.id, {
                                onError: (error) => raiseStepUp(error, "the provider was asked"),
                              });
                            }}
                          >
                            Reconcile
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {refundsQuery.hasNextPage ? (
              <div className="flex justify-center border-t border-line bg-surface-sunken/30 px-4 py-3 sm:justify-start sm:px-5">
                <Button
                  variant="outline"
                  size="sm"
                  loading={refundsQuery.isFetchingNextPage}
                  onClick={() => refundsQuery.fetchNextPage()}
                >
                  Load more
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}
