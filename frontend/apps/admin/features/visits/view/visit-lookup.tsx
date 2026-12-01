"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  ConfirmAction,
  Dialog,
  ErrorState,
  Field,
  Select,
  Spinner,
  Textarea,
  formatMoney,
} from "@vsolve/ui";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import {
  isStepUpRequired,
  useRequestRefund,
  type StepUpSession,
} from "@/features/finance/queries";
import { StepUpGate } from "@/features/finance/view/step-up-gate";
import { useDispatchExplanation } from "@/features/dispatch-recovery/queries";
import { DispatchCommands } from "@/features/dispatch-recovery/view/dispatch-commands";
import { DispatchExplanation } from "@/features/dispatch-recovery/view/dispatch-explanation";
import {
  isNotOfferable,
  useCreateManualOffer,
} from "@/features/manual-offer/queries";
import {
  PartnerPicker,
  type PickedPartner,
} from "@/features/partners/view/partner-picker";
import { isUuid } from "@/features/shared/identifiers";

import {
  MORE_TIME_STATUS_LABEL,
  VISIT_STATUS_LABEL,
  useAssistedStart,
  useCancelVisit,
  useConfirmReplacement,
  useGiveMoreTime,
  useVisit,
  visitActions,
  type OperationsBooking,
} from "../queries";

const WHEN = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

function when(value: string | null | undefined): string {
  return value ? WHEN.format(new Date(value)) : "—";
}

/**
 * One home-service visit, opened from a booking row or a case link, with the actions a visit can
 * need. Operations finds a visit by searching Home services › Bookings, not by typing an id here.
 */
export function VisitLookup() {
  const params = useSearchParams();
  const current = params.get("id");
  const bookingId = current && isUuid(current) ? current : null;
  const visit = useVisit(bookingId);

  return (
    <div className="flex w-full min-w-0 max-w-6xl flex-col gap-5 sm:gap-6">
      <header className="min-w-0">
        <Link
          href="/operations/home-services"
          className="inline-flex min-h-9 items-center text-sm font-semibold text-text-link hover:underline"
        >
          ← All home-service bookings
        </Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">Visit</h1>
      </header>

      {bookingId === null ? (
        <Card className="p-5">
          <p className="text-sm text-text-secondary">
            Find the visit in{" "}
            <Link
              href="/operations/home-services"
              className="font-semibold text-text-link hover:underline"
            >
              Home services › Bookings
            </Link>
            , where you can search by customer or partner name, phone or booking
            number.
          </p>
        </Card>
      ) : visit.isPending ? (
        <p className="flex items-center gap-2 text-sm text-text-secondary">
          <Spinner size="sm" /> Loading the visit…
        </p>
      ) : visit.isError || !visit.data ? (
        <ErrorState
          severity="warning"
          title="No visit with that id"
          message="Check the id. Rentals and stays have their own pages."
        />
      ) : (
        <VisitRecord booking={visit.data} />
      )}
    </div>
  );
}

/**
 * Where the visit is and how to reach both people.
 *
 * Not on the Partner's two-hour clock: an operator working a case the day
 * before — a customer asking who is coming, a partner who cannot find the
 * building — needs these whenever the case is open (contract 1.82.0).
 */
function VisitContacts({ booking }: { booking: OperationsBooking }) {
  const address = booking.site_address;
  return (
    <Card padding="none" className="h-full min-w-0 p-4 sm:p-5">
      <h2 className="text-base font-bold text-navy-900">Location and contacts</h2>
      <div className="mt-3 flex flex-col gap-3 text-sm">
        <div className="min-w-0 rounded-control border border-line bg-surface-sunken/60 p-3">
          <p className="text-xs font-medium text-text-muted">Visit address</p>
          <div className="mt-1 break-words text-text">
            {address === null ? (
              "—"
            ) : (
              <>
                <span className="block">
                  {[address.line1, address.line2]
                    .filter((part) => part.trim() !== "")
                    .join(", ")}
                </span>
                {address.landmark.trim() === "" ? null : (
                  <span className="mt-0.5 block text-xs text-text-secondary sm:text-sm">
                    Near {address.landmark}
                  </span>
                )}
                <span className="mt-0.5 block">
                  {[
                    address.locality,
                    address.city,
                    address.state,
                    address.postal_code,
                  ]
                    .filter((part) => part.trim() !== "")
                    .join(", ")}
                </span>
                {address.directions_url ? (
                  <a
                    className="mt-1 inline-flex min-h-10 items-center text-xs font-semibold text-text-link hover:underline sm:min-h-8"
                    href={address.directions_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open in Google Maps
                  </a>
                ) : null}
              </>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="min-w-0 rounded-control border border-line bg-surface-sunken/60 px-3 py-2.5">
            <dt className="text-xs font-medium text-text-muted">Customer</dt>
            <dd className="mt-0.5 min-w-0">
              <span className="block break-words font-medium text-text">
                {booking.customer_name.trim() || "Name not given"}
              </span>
              <a
                className="mt-0.5 inline-flex min-h-10 items-center break-all text-xs font-semibold text-text-link hover:underline sm:min-h-8"
                href={`tel:${booking.customer_phone}`}
              >
                {booking.customer_phone}
              </a>
            </dd>
          </div>
          <div className="min-w-0 rounded-control border border-line bg-surface-sunken/60 px-3 py-2.5">
            <dt className="text-xs font-medium text-text-muted">Partner</dt>
            <dd className="mt-0.5 min-w-0">
              <span className="block break-words font-medium text-text">
                {booking.partner_display_name}
              </span>
              <a
                className="mt-0.5 inline-flex min-h-10 items-center break-all text-xs font-semibold text-text-link hover:underline sm:min-h-8"
                href={`tel:${booking.partner_phone}`}
              >
                {booking.partner_phone}
              </a>
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

function VisitRecord({ booking }: { booking: OperationsBooking }) {
  const actions = visitActions(booking);
  const bottomAction = booking.operations_cancellation ? (
    <CancelVisit
      booking={booking}
      preview={booking.operations_cancellation}
    />
  ) : REFUNDABLE_AFTER_WORK.has(booking.status) && booking.fulfilment_unit_id ? (
    <RefundVisit booking={booking} />
  ) : null;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch">
        <Card padding="none" className="h-full min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-base font-bold text-navy-900 sm:text-lg">
                {when(booking.scheduled_start)}
              </p>
              <p className="mt-0.5 text-sm text-text-secondary">
                Partner: {booking.partner_display_name} · about{" "}
                {booking.estimated_duration_minutes} min
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
              <Badge
                tone={
                  booking.status === "RECOVERY_REQUIRED" ||
                  booking.status === "DISPUTED"
                    ? "danger"
                    : "info"
                }
              >
                {VISIT_STATUS_LABEL[booking.status ?? ""] ?? booking.status}
              </Badge>
              {booking.payout_hold ? (
                <Badge tone="warning">Partner payout on hold</Badge>
              ) : null}
            </div>
          </div>

          {booking.cancellation_reason ? (
            <p className="mt-3 rounded-control border border-line bg-surface-sunken/70 px-3 py-2 text-sm text-text-secondary">
              Cancelled: {booking.cancellation_reason}
            </p>
          ) : null}

          <dl className="mt-4 grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-2">
            <div className="min-w-0 rounded-control border border-line bg-surface-sunken/60 px-3 py-2">
              <dt className="text-xs font-medium text-text-muted">On the way</dt>
              <dd className="mt-0.5 font-medium text-text" data-numeric>
                {when(booking.en_route_at)}
              </dd>
            </div>
            <div className="min-w-0 rounded-control border border-line bg-surface-sunken/60 px-3 py-2">
              <dt className="text-xs font-medium text-text-muted">Arrived</dt>
              <dd className="mt-0.5 font-medium text-text" data-numeric>
                {when(booking.arrived_at)}
              </dd>
            </div>
            <div className="min-w-0 rounded-control border border-line bg-surface-sunken/60 px-3 py-2">
              <dt className="text-xs font-medium text-text-muted">
                Fulfilment unit (for Dispatch)
              </dt>
              <dd className="mt-0.5 break-all font-mono text-xs leading-snug text-text">
                {booking.fulfilment_unit_id ?? "—"}
              </dd>
            </div>
            <div className="min-w-0 rounded-control border border-line bg-surface-sunken/60 px-3 py-2">
              <dt className="text-xs font-medium text-text-muted">Order</dt>
              <dd className="mt-0.5 break-all font-mono text-xs leading-snug text-text">
                {booking.order_id ?? "—"}
              </dd>
            </div>
          </dl>
        </Card>

        <VisitContacts booking={booking} />
      </div>

      {actions.findReplacement ? (
        <Card className="border-warning-line bg-warning-surface p-4 text-sm text-warning-text sm:p-5">
          <p className="font-semibold">This visit needs a new partner.</p>
          <p className="mt-1">
            Run recovery or offer it to a partner under Dispatch below. Once a replacement
            accepts, confirm them here.
          </p>
        </Card>
      ) : null}
      {actions.confirmReplacement ? (
        <ConfirmReplacement booking={booking} />
      ) : null}
      {actions.assistedStart ? <AssistedStart booking={booking} /> : null}
      {booking.fulfilment_unit_id && NEEDS_DISPATCH_HELP.has(booking.status) ? (
        <VisitDispatch unitId={booking.fulfilment_unit_id} />
      ) : null}
      <RunningLate booking={booking} />

      <div
        className={
          bottomAction
            ? "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-stretch"
            : "flex flex-col gap-4"
        }
      >
        {bottomAction}

        <Card padding="none" className="h-full min-w-0 p-4 sm:p-5">
          <h2 className="text-base font-bold text-text">History</h2>
          {booking.status_history.length === 0 ? (
            <p className="mt-2 text-sm text-text-secondary">
              No changes recorded yet.
            </p>
          ) : (
            <ol className="mt-3 divide-y divide-line">
              {booking.status_history.map((entry) => (
                <li key={entry.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="font-medium text-text">
                      {VISIT_STATUS_LABEL[entry.from_status] ?? entry.from_status} →{" "}
                      {VISIT_STATUS_LABEL[entry.to_status] ?? entry.to_status}
                    </span>
                    <span className="text-xs text-text-muted tabular-nums" data-numeric>
                      {when(entry.created_at)}
                    </span>
                  </div>
                  {entry.reason ? (
                    <p className="mt-1 break-words text-xs text-text-secondary sm:text-sm">
                      {entry.reason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}

/**
 * Running late (`apps.fulfilment.more_time`): every "can you wait?" on this visit and how it ended,
 * and — after you have spoken to the customer — a later arrival they agreed to. Giving more time
 * reopens the partner's "On my way"; the start code at the door still decides the start.
 */
function RunningLate({ booking }: { booking: OperationsBooking }) {
  const give = useGiveMoreTime();
  const [minutes, setMinutes] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const options = booking.more_time_options;
  const asks = booking.more_time_requests;

  if (asks.length === 0 && options.length === 0 && !booking.customer_choice_until) return null;

  return (
    <Card padding="none" className="min-w-0 p-4 sm:p-5">
      <h2 className="text-base font-bold text-text">Running late</h2>
      {booking.customer_choice_until ? (
        <p className="mt-2 text-sm text-warning-text">
          The partner handed this visit back too late for a search. The customer is choosing a new
          time or a refund until {when(booking.customer_choice_until)}; after that it is refunded in
          full automatically.
        </p>
      ) : null}
      {booking.arrival_extended_until ? (
        <p className="mt-2 text-sm text-text-secondary">
          Agreed later arrival: by {when(booking.arrival_extended_until)}
        </p>
      ) : null}
      {asks.length > 0 ? (
        <ol className="mt-3 space-y-2">
          {asks.map((ask) => (
            <li key={ask.id} className="text-sm">
              <span className="text-text">
                {ask.asked_by === "OPERATIONS" ? "Operations" : "Partner"}: reach by {when(ask.arrive_by)}
              </span>
              <span className="ml-2 text-text-secondary">
                {MORE_TIME_STATUS_LABEL[ask.status] ?? ask.status} · asked {when(ask.created_at)}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {options.length > 0 ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-text-secondary">
            Spoke to the customer and they will wait? Record the time they agreed to.
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Later arrival">
            {options.map((option) => (
              <Button
                key={option.minutes}
                variant={minutes === option.minutes ? "primary" : "outline"}
                aria-pressed={minutes === option.minutes}
                onClick={() => setMinutes(option.minutes)}
              >
                {`By ${when(option.arrive_by)}`}
              </Button>
            ))}
          </div>
          <Field label="How the customer agreed">
            <Textarea
              value={reason}
              maxLength={240}
              placeholder="Customer agreed on a call"
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {give.error ? (
            <p role="alert" className="text-sm text-danger-text">
              {friendlyErrorMessage(give.error)}
            </p>
          ) : null}
          <Button
            disabled={minutes === null || reason.trim().length === 0}
            loading={give.isPending}
            loadingLabel="Saving"
            onClick={() =>
              minutes !== null &&
              give.mutate(
                { bookingId: booking.id, minutes, reason: reason.trim(), expectedVersion: booking.version },
                {
                  onSuccess: () => {
                    setMinutes(null);
                    setReason("");
                  },
                },
              )
            }
          >
            Give more time
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function ConfirmReplacement({ booking }: { booking: OperationsBooking }) {
  const confirm = useConfirmReplacement();
  const [open, setOpen] = useState(false);
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <h2 className="text-base font-bold text-text">
        A replacement partner has accepted
      </h2>
      <p className="mt-1 text-sm text-text-secondary">
        Confirm to hand this visit to them. The customer keeps the same booking.
      </p>
      <Button
        className="mt-3 min-h-10 w-full sm:min-h-9 sm:w-auto"
        onClick={() => setOpen(true)}
      >
        Confirm replacement
      </Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title="Hand this visit to the replacement partner"
        consequence="The visit moves to the new partner at their accepted slot, and the old partner is released."
        confirmLabel="Confirm replacement"
        pending={confirm.isPending}
        onConfirm={() =>
          confirm.mutate(
            {
              bookingId: booking.id,
              offerId: booking.replacement_offer_id as string,
              expectedVersion: booking.version,
            },
            { onSuccess: () => setOpen(false) },
          )
        }
      >
        {confirm.isError ? (
          <p role="alert" className="text-sm text-danger-text">
            {friendlyErrorMessage(confirm.error)}
          </p>
        ) : null}
      </ConfirmAction>
    </Card>
  );
}

function AssistedStart({ booking }: { booking: OperationsBooking }) {
  const start = useAssistedStart();
  const [session, setSession] = useState<StepUpSession | null>(null);
  const [reason, setReason] = useState("");
  const needsStepUp = isStepUpRequired(start.error);
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <h2 className="text-base font-bold text-text">
        Start without the customer&apos;s code
      </h2>
      <p className="mt-1 text-sm text-text-secondary">
        Only when the start code cannot reach the customer (SMS or app outage).
        It is recorded with your name and reason, and needs a fresh identity
        check.
      </p>
      {needsStepUp || session === null ? (
        <div className="mt-3">
          <StepUpGate session={session} onSteppedUp={setSession} />
        </div>
      ) : null}
      <Field label="What is down" required className="mt-3">
        <Textarea
          value={reason}
          maxLength={480}
          onChange={(event) => setReason(event.target.value)}
        />
      </Field>
      <Button
        className="mt-3 min-h-10 w-full sm:min-h-9 sm:w-auto"
        variant="danger"
        disabled={reason.trim() === ""}
        loading={start.isPending}
        onClick={() =>
          start.mutate({
            bookingId: booking.id,
            outageReason: reason.trim(),
            expectedVersion: booking.version,
          })
        }
      >
        Start the work
      </Button>
      {start.isError && !needsStepUp ? (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {friendlyErrorMessage(start.error)}
        </p>
      ) : null}
    </Card>
  );
}

/**
 * Cancel the visit for the customer and refund it, here, with the amounts stated. Refunding a
 * visit used to mean copying its order id into the Refunds page and typing fulfilment-unit ids.
 */
function CancelVisit({
  booking,
  preview,
}: {
  booking: OperationsBooking;
  preview: NonNullable<OperationsBooking["operations_cancellation"]>;
}) {
  const cancel = useCancelVisit();
  const [session, setSession] = useState<StepUpSession | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [fullRefund, setFullRefund] = useState(true);
  const needsStepUp = isStepUpRequired(cancel.error);
  const feeApplies = !fullRefund && preview.policy_fee_paise > 0;
  const refund = feeApplies
    ? Math.max(0, preview.refundable_paise - preview.policy_fee_paise)
    : preview.refundable_paise;

  return (
    <Card className="h-full min-w-0 p-4 sm:p-5">
      <h2 className="text-base font-bold text-text">Cancel and refund</h2>
      <p className="mt-1 text-sm text-text-secondary">
        Cancel this visit for the customer. The partner is released and the
        refund goes back the way they paid.
      </p>
      <Button
        className="mt-3 min-h-10 w-full sm:min-h-9 sm:w-auto"
        variant="outline"
        onClick={() => setOpen(true)}
      >
        Cancel this visit
      </Button>
      {open ? (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !cancel.isPending) setOpen(false);
          }}
          title="Cancel this visit?"
          description={`The customer is refunded ${formatMoney(refund)}. This cannot be undone.`}
          footer={
            <>
              <Button
                variant="outline"
                disabled={cancel.isPending}
                onClick={() => setOpen(false)}
              >
                Keep the visit
              </Button>
              <Button
                variant="danger"
                disabled={reason.trim() === ""}
                loading={cancel.isPending}
                loadingLabel="Cancelling"
                onClick={() =>
                  cancel.mutate(
                    {
                      bookingId: booking.id,
                      reason: reason.trim(),
                      fullRefund,
                      expectedVersion: booking.version,
                    },
                    { onSuccess: () => setOpen(false) },
                  )
                }
              >
                Cancel and refund
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            {needsStepUp || session === null ? (
              <StepUpGate session={session} onSteppedUp={setSession} />
            ) : null}
            <fieldset className="flex flex-col gap-2 text-sm">
              <legend className="mb-1 font-semibold text-text">Refund</legend>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="refund"
                  checked={fullRefund}
                  onChange={() => setFullRefund(true)}
                />
                Full refund: {formatMoney(preview.refundable_paise)}
              </label>
              {preview.policy_fee_paise > 0 ? (
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="refund"
                    checked={!fullRefund}
                    onChange={() => setFullRefund(false)}
                  />
                  Keep the cancellation fee of{" "}
                  {formatMoney(preview.policy_fee_paise)}: refund{" "}
                  {formatMoney(
                    Math.max(
                      0,
                      preview.refundable_paise - preview.policy_fee_paise,
                    ),
                  )}
                </label>
              ) : null}
            </fieldset>
            <Field
              label="Reason"
              required
              description="Kept in the visit's history."
            >
              <Textarea
                value={reason}
                maxLength={240}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {cancel.isError && !needsStepUp ? (
              <p role="alert" className="text-sm text-danger-text">
                {friendlyErrorMessage(cancel.error)}
              </p>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </Card>
  );
}

/** Visits that can no longer be cancelled but may still be refunded, for example over quality. */
const REFUNDABLE_AFTER_WORK = new Set([
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "DISPUTED",
  "ABORTED",
]);

/** Why Operations refunds a finished visit. Sent as the refund's reason code. */
const REFUND_REASONS = [
  { code: "quality-issue", label: "The work was not done properly" },
  { code: "service-not-delivered", label: "The service was not delivered" },
  { code: "partner-no-show", label: "The partner did not turn up" },
  { code: "overcharged", label: "The customer was overcharged" },
  { code: "goodwill", label: "Goodwill" },
] as const;

/**
 * Refund a finished visit in full, from the visit itself. It used to need its order id and
 * fulfilment-unit id typed into the Refunds page.
 */
function RefundVisit({ booking }: { booking: OperationsBooking }) {
  const refund = useRequestRefund();
  const [session, setSession] = useState<StepUpSession | null>(null);
  const [open, setOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState<string>(REFUND_REASONS[0].code);
  const needsStepUp = isStepUpRequired(refund.error);

  return (
    <Card className="h-full min-w-0 p-4 sm:p-5">
      <h2 className="text-base font-bold text-text">Refund this visit</h2>
      <p className="mt-1 text-sm text-text-secondary">
        Refunds what the customer paid for this visit, back the way they paid.
      </p>
      {refund.isSuccess ? (
        <p
          role="status"
          className="mt-3 text-sm font-semibold text-success-text"
        >
          Refund requested. Track it on Money › Refunds.
        </p>
      ) : (
        <Button
          className="mt-3 min-h-10 w-full sm:min-h-9 sm:w-auto"
          variant="outline"
          onClick={() => setOpen(true)}
        >
          Refund this visit
        </Button>
      )}
      {open ? (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next && !refund.isPending) setOpen(false);
          }}
          title="Refund this visit?"
          description="The customer is refunded in full for this visit. This cannot be undone."
          footer={
            <>
              <Button
                variant="outline"
                disabled={refund.isPending}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={refund.isPending}
                loadingLabel="Refunding"
                onClick={() =>
                  refund.mutate(
                    {
                      orderId: booking.order_id,
                      fulfilmentUnitIds: [booking.fulfilment_unit_id as string],
                      reasonCode,
                    },
                    { onSuccess: () => setOpen(false) },
                  )
                }
              >
                Refund
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            {needsStepUp || session === null ? (
              <StepUpGate session={session} onSteppedUp={setSession} />
            ) : null}
            <Field label="Why" required>
              <Select
                className="text-sm"
                value={reasonCode}
                onChange={(event) => setReasonCode(event.target.value)}
              >
                {REFUND_REASONS.map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {entry.label}
                  </option>
                ))}
              </Select>
            </Field>
            {refund.isError && !needsStepUp ? (
              <p role="alert" className="text-sm text-danger-text">
                {friendlyErrorMessage(refund.error)}
              </p>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </Card>
  );
}

/** Visits whose partner is not settled: where dispatch help and a manual offer belong. */
const NEEDS_DISPATCH_HELP = new Set(["CONFIRMED", "RECOVERY_REQUIRED"]);

/**
 * Why this visit is or is not placed, the dispatch commands, and offering it to a named partner.
 * All of it used to be opened by pasting the visit's fulfilment-unit id and a partner id.
 */
function VisitDispatch({ unitId }: { unitId: string }) {
  const explanation = useDispatchExplanation(unitId);
  const unitVersion = explanation.data?.unit_version ?? null;
  const offer = useCreateManualOffer();
  const [partner, setPartner] = useState<PickedPartner | null>(null);

  return (
    <section aria-labelledby="visit-dispatch-heading" className="flex min-w-0 flex-col gap-4">
      <h2 id="visit-dispatch-heading" className="text-base font-bold text-text">
        Dispatch
      </h2>
      <DispatchExplanation unitId={unitId} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] xl:items-stretch">
        <DispatchCommands unitId={unitId} unitVersion={unitVersion} />
        <Card padding="none" className="flex h-full min-w-0 flex-col p-4 sm:p-5">
          <h3 className="text-base font-bold text-text">Offer to a partner</h3>
          <p className="mt-1 text-xs leading-5 text-text-secondary sm:text-sm sm:leading-6">
            When dispatch cannot place it, or the customer asked for someone.
            The partner still has to accept.
          </p>
          <div className="mt-3 min-w-0">
            <PartnerPicker
              value={partner}
              onChange={(next) => {
                setPartner(next);
                offer.reset();
              }}
            />
          </div>
          {offer.isSuccess ? (
            <p
              role="status"
              className="mt-3 text-sm font-semibold text-success-text"
            >
              Offer sent to {partner?.display_name}. It is theirs to accept.
            </p>
          ) : (
            <div className="mt-auto pt-4">
              <Button
                className="min-h-10 w-full sm:min-h-9 sm:w-auto"
                disabled={partner === null}
                loading={offer.isPending}
                loadingLabel="Sending the offer"
                onClick={() =>
                  partner &&
                  offer.mutate({
                    target: "fulfilment-unit",
                    targetId: unitId,
                    partnerId: partner.id,
                  })
                }
              >
                Send offer
              </Button>
            </div>
          )}
          {offer.isError ? (
            <p role="alert" className="mt-2 text-sm text-danger-text">
              {isNotOfferable(offer.error)
                ? "This visit cannot be offered right now. It may already have a partner or an open offer."
                : friendlyErrorMessage(offer.error)}
            </p>
          ) : null}
        </Card>
      </div>
    </section>
  );
}
