"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  ConfirmAction,
  EmptyState,
  Field,
  Input,
  LoadMore,
  Select,
  Sheet,
  Textarea,
  formatDate,
  formatDateTime,
  formatMoney,
} from "@vsolve/ui";
import { Phone, Truck, Warehouse } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useDebounced } from "@/features/shared/use-debounced";

import {
  RENTAL_STATUS_LABEL,
  RENTAL_STATUS_TONE,
  TRANSPORT_STATUS_LABEL,
  addressLine,
  canCancelRental,
  vehicleEnding,
} from "./model/bookings";
import { ReportedLicence } from "./reported-licence";
import { cancelOpsRentalBooking, clearLicenceMismatch, fetchOpsRentalBookingsPage, type OpsRentalBooking } from "./queries";

const STATUS_FILTERS = ["", ...Object.keys(RENTAL_STATUS_LABEL)];

function day(iso: string | null | undefined): string {
  return iso ? formatDate(`${iso}T12:00:00`) : "—";
}

/** A vehicle is rented by the hour, for 24-hour days. Everything else by the date. */
const vehiclePeriod = (vehicle: NonNullable<OpsRentalBooking["vehicle"]>): string =>
  `${formatDateTime(vehicle.starts_at)} – ${formatDateTime(vehicle.ends_at)} · ${vehicle.days} ${
    vehicle.days === 1 ? "day" : "days"
  }`;

/**
 * Every rental booking, newest first: who rented what from whom, how it reaches the customer,
 * and what was paid. Operations can cancel before handover; the server refunds in full.
 */
export function RentalBookings() {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<OpsRentalBooking | null>(null);
  const [mode, setMode] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [status, setStatus] = useState("");
  // `?q=` opens the list on one booking, from a link on the customer record.
  const params = useSearchParams();
  const [search, setSearch] = useState(() => params.get("q") ?? "");
  const [cancelling, setCancelling] = useState<OpsRentalBooking | null>(null);
  const [clearing, setClearing] = useState<OpsRentalBooking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const q = useDebounced(search.trim());
  const bookings = usePagedList(["ops-rental-bookings", status, q], (cursor) =>
    fetchOpsRentalBookingsPage(cursor, { status: status || undefined, q: q || undefined }),
  );
  const rows = bookings.items.filter((row) =>
    (!mode || row.pickup_or_delivery_mode === mode) &&
    (!from || (row.end_date ?? "") >= from) &&
    (!until || (row.start_date ?? "") <= until)
  );

  const cancel = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => cancelOpsRentalBooking(id, note),
    onSuccess: () => {
      setCancelling(null);
      void qc.invalidateQueries({ queryKey: ["ops-rental-bookings"] });
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  const clear = useMutation({
    mutationFn: clearLicenceMismatch,
    onSuccess: () => {
      setClearing(null);
      void qc.invalidateQueries({ queryKey: ["ops-rental-bookings"] });
    },
  });

  return (
    <section className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <Field label="Search bookings" showOptional={false}>
          <Input
            value={search}
            placeholder="Customer, phone, owner, equipment, vehicle or booking id"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <Field label="Status" showOptional={false}>
          <Select value={status} onChange={(event) => setStatus(event.target.value)}>
            {STATUS_FILTERS.map((value) => (
              <option key={value || "all"} value={value}>
                {value ? RENTAL_STATUS_LABEL[value] : "All bookings"}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Fulfilment" showOptional={false}><Select value={mode} onChange={(event) => setMode(event.target.value)}><option value="">Pickup and delivery</option><option value="PICKUP">Pickup</option><option value="DELIVERY">Delivery</option></Select></Field>
        <Field label="Rental from" showOptional={false}><Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
        <Field label="Rental until" showOptional={false}><Input type="date" min={from || undefined} value={until} onChange={(event) => setUntil(event.target.value)} /></Field>
        <div className="flex items-end"><Button variant="ghost" onClick={() => { setSearch(""); setStatus(""); setMode(""); setFrom(""); setUntil(""); }}>Reset filters</Button></div>
      </div>
      <p className="text-xs text-text-secondary">Date and fulfilment filters apply to loaded bookings. Load more to search additional results.</p>
      {bookings.isLoading ? <p className="text-sm text-text-secondary">Loading…</p> : null}
      {bookings.error ? (
        <p className="text-sm text-danger-text">{friendlyErrorMessage(bookings.error)}</p>
      ) : null}
      {!bookings.isLoading && !bookings.error && rows.length === 0 ? (
        <EmptyState title="No bookings" description="Rental bookings matching this filter appear here." />
      ) : null}

      <p className="text-xs text-text-secondary">Showing {rows.length} bookings · Newest first</p>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-1">
        {rows.map((row) => <li key={row.id} className="rounded-card border border-line bg-surface p-4 sm:p-5">
          <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-center">
            <div className="min-w-0"><h3 className="break-words font-semibold text-navy-900">{row.asset?.title ?? "Rental"}</h3>{row.vehicle_details ? <p className="mt-0.5 text-xs font-semibold text-text-secondary">#{row.vehicle_details.reference} · {row.vehicle_details.registration_number}</p> : null}<p className="mt-1 text-sm text-text-secondary">{row.vehicle ? vehiclePeriod(row.vehicle) : <>{day(row.start_date)} – {day(row.end_date)} · Qty {row.quantity ?? 1}</>}</p><p className="mt-1 text-xs text-text-secondary">{row.pickup_or_delivery_mode === "DELIVERY" ? "Delivery" : "Pickup"}</p></div>
            <div className="text-sm"><p className="text-xs text-text-muted">Customer / owner</p><p className="mt-1 break-words">{row.customer_name || "–"}</p><p className="break-words text-text-secondary">{row.partner_name || "–"}</p></div>
            <div><p className="text-xs text-text-muted">Customer pays</p><p className="mt-1 font-semibold tabular-nums">{formatMoney(row.amount_due_paise ?? 0)}</p></div>
            <div className="flex flex-wrap items-center gap-3 xl:flex-col xl:items-end"><Badge tone={RENTAL_STATUS_TONE[row.status ?? ""] ?? "neutral"}>{RENTAL_STATUS_LABEL[row.status ?? ""] ?? row.status}</Badge>{row.vehicle_details?.licence_mismatch ? <Badge tone="danger">Licence mismatch</Badge> : null}<Button size="sm" variant="outline" onClick={() => setSelected(row)}>View details</Button></div>
          </div>
        </li>)}
      </ul>
      <Sheet side="end" open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }} title="Booking details">
        {selected ? (() => {
          const row = selected;
          const delivery = row.pickup_or_delivery_mode === "DELIVERY";
          const transport = row.transport;
          return (              <Card padding="md" className="border-0 shadow-none">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-navy-900">{row.asset?.title ?? "Rental"}</p>
                    <p className="text-sm text-text-secondary">
                      {row.vehicle
                        ? vehiclePeriod(row.vehicle)
                        : `${day(row.start_date)} – ${day(row.end_date)} · Qty ${row.quantity ?? 1}`}
                    </p>
                  </div>
                  <Badge tone={RENTAL_STATUS_TONE[row.status ?? ""] ?? "neutral"}>
                    {RENTAL_STATUS_LABEL[row.status ?? ""] ?? row.status}
                  </Badge>
                </div>

                <dl className="mt-3 grid grid-cols-1 gap-3 text-sm grid-cols-1">
                  {row.vehicle_details ? (
                    <div>
                      <dt className="text-xs font-semibold uppercase text-text-muted">Vehicle</dt>
                      <dd className="text-navy-900">{row.vehicle_details.registration_number}</dd>
                      <dd className="text-xs text-text-secondary">
                        Booking #{row.vehicle_details.reference} ·{" "}
                        {row.vehicle_details.licence_added
                          ? "Driving licence added"
                          : "No driving licence yet"}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-xs font-semibold uppercase text-text-muted">Customer</dt>
                    <dd className="text-navy-900">{row.customer_name || "—"}</dd>
                    {row.customer_phone ? (
                      <dd>
                        <a className="inline-flex items-center gap-1 text-text-link" href={`tel:${row.customer_phone}`}>
                          <Phone className="size-3" /> {row.customer_phone}
                        </a>
                      </dd>
                    ) : null}
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase text-text-muted">Owner</dt>
                    <dd className="text-navy-900">{row.partner_name || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase text-text-muted">Customer pays</dt>
                    <dd className="text-navy-900">{formatMoney(row.amount_due_paise ?? 0)}</dd>
                    <dd className="text-xs text-text-secondary">
                      Rent {formatMoney(row.price_paise ?? 0)} · Deposit{" "}
                      {formatMoney(row.deposit?.amount_paise ?? 0)}
                      {row.transport_paise ? ` · Delivery ${formatMoney(row.transport_paise)}` : ""}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 flex items-start gap-2 rounded-card bg-surface-sunken p-2 text-sm">
                  {delivery ? <Truck className="mt-0.5 size-4 shrink-0" /> : <Warehouse className="mt-0.5 size-4 shrink-0" />}
                  <div>
                    <p className="font-medium text-navy-900">
                      {delivery ? "Owner delivers" : "Customer picks up"}
                    </p>
                    {delivery ? (
                      <p className="text-text-secondary">
                        {addressLine(row.delivery_address) || "No address"}
                        {transport?.status ? ` · ${TRANSPORT_STATUS_LABEL[transport.status] ?? transport.status}` : ""}
                        {typeof transport?.quote_paise === "number" ? ` · ${formatMoney(transport.quote_paise)}` : ""}
                      </p>
                    ) : null}
                  </div>
                </div>

                {row.vehicle_details?.licence_mismatch ? (
                  <div className="mt-3 rounded-card bg-warning-surface p-3 text-sm text-warning-text">
                    <p className="font-semibold">Licence mismatch reported</p>
                    <p>
                      The partner says the original does not match. The handover is on hold. If the
                      licence is not valid, cancel the booking: the customer gets a full refund.
                    </p>
                    <ReportedLicence bookingId={row.id} />
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={() => {
                        clear.reset();
                        setSelected(null);
                        setClearing(row);
                      }}
                    >
                      Mark as resolved
                    </Button>
                  </div>
                ) : null}

                {row.vehicle_details?.ended_by ? (
                  <p className="mt-2 text-sm text-text-secondary">{vehicleEnding(row.vehicle_details)}</p>
                ) : row.cancellation_reason ? (
                  <p className="mt-2 text-sm text-text-secondary">Cancelled: {row.cancellation_reason}</p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-text-muted">Booking <span className="break-all">{row.id}</span></p>
                  {canCancelRental(row.status) ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setError(null);
                        setReason("");
                        cancel.reset();
                        setSelected(null);
                        setCancelling(row);
                      }}
                    >
                      Cancel booking
                    </Button>
                  ) : null}
                </div>
              </Card>);
        })() : null}
      </Sheet>
      <LoadMore hasMore={bookings.hasMore} loading={bookings.loadingMore} onLoadMore={bookings.loadMore} />

      <ConfirmAction
        open={clearing !== null}
        onOpenChange={(open) => (open ? null : setClearing(null))}
        title="Resolve this licence mismatch"
        consequence="The handover can go on. The partner checks the original licence again first."
        confirmLabel="Resolve mismatch"
        pending={clear.isPending}
        onConfirm={() => {
          if (clearing) clear.mutate(clearing.id);
        }}
      >
        {clear.error ? (
          <p role="alert" className="text-sm text-danger-text">
            {friendlyErrorMessage(clear.error)}
          </p>
        ) : null}
      </ConfirmAction>

      <ConfirmAction
        open={cancelling !== null}
        onOpenChange={(open) => (open ? null : setCancelling(null))}
        title="Cancel this rental booking"
        consequence={
          <>
            The booking is cancelled and the item is free again. Anything the customer paid
            — rent, deposit and delivery — is refunded in full. This cannot be undone.
          </>
        }
        confirmLabel="Cancel and refund"
        destructive
        pending={cancel.isPending}
        onConfirm={() => {
          if (!reason.trim()) return setError("Write why, so the customer and owner can be told.");
          if (cancelling) cancel.mutate({ id: cancelling.id, note: reason.trim() });
        }}
      >
        <Field label="Reason" required>
          <Textarea value={reason} maxLength={480} onChange={(event) => setReason(event.target.value)} />
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-danger-text">
            {error}
          </p>
        ) : null}
      </ConfirmAction>
    </section>
  );
}
