"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage, usePagedList, type Page } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  ConfirmAction,
  EmptyState,
  Field,
  Input,
  IsoDateField,
  LoadMore,
  Select,
  Textarea,
  formatDate,
} from "@vsolve/ui";
import { Phone, Star } from "lucide-react";
import { useState } from "react";

import { getApiClient } from "@/lib/api/browser";
import { useDebounced } from "@/features/shared/use-debounced";

export type OpsStayBooking = Schemas["StayBooking"];
export type OpsStayReview = Schemas["OpsStayReview"];
type BookingAction = "extend" | "set_move_out" | "complete" | "cancel" | "no_show";

export function fetchOpsStayBookingsPage(
  cursor: string | undefined,
  params: { tab: string; q?: string },
): Promise<Page<OpsStayBooking>> {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/bookings", {
      params: { query: { cursor, tab: params.tab, q: params.q } },
    }),
  );
}

export function opsStayBookingAction(id: string, action: BookingAction, reason: string, checkOut?: string | null) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/stays/bookings/{booking_id}/{action}", {
      params: { path: { booking_id: id, action: action.replace("_", "-") } },
      body: { reason, ...(checkOut !== undefined ? { check_out: checkOut } : {}) },
    }),
  );
}

export function fetchOpsStayReviewsPage(
  cursor: string | undefined,
  status: string,
): Promise<Page<OpsStayReview>> {
  return request(() =>
    getApiClient().GET("/api/v1/ops/stays/reviews", {
      params: { query: { cursor, status: status || undefined } },
    }),
  );
}

export function opsStayReviewAction(id: string, action: "hide" | "restore", reason: string) {
  return request(() =>
    getApiClient().POST("/api/v1/ops/stays/reviews/{review_id}/{action}", {
      params: { path: { review_id: id, action } },
      body: { reason },
    }),
  );
}

function day(iso: string | null | undefined): string {
  return iso ? formatDate(`${iso}T12:00:00`) : "—";
}

const STATUS: Record<string, { label: string; tone: "info" | "success" | "neutral" | "danger" }> = {
  BOOKED: { label: "Booked", tone: "info" },
  COMPLETED: { label: "Stay completed", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  NO_SHOW: { label: "Didn't move in", tone: "danger" },
};

const ACTION: Record<BookingAction, { label: string; consequence: string; destructive: boolean }> = {
  extend: {
    label: "Change move-out",
    consequence: "The new move-out date must not run into another booking of this room.",
    destructive: false,
  },
  set_move_out: {
    label: "Set move-out",
    consequence: "Leave the date empty to keep the stay open-ended.",
    destructive: false,
  },
  complete: {
    label: "Mark stay completed",
    consequence: "The room is free from today. The guest can review the stay.",
    destructive: false,
  },
  cancel: {
    label: "Cancel booking",
    consequence: "The dates become free. The host and guest are told. This cannot be undone.",
    destructive: true,
  },
  no_show: {
    label: "Mark didn't move in",
    consequence: "The room is free from today and the guest cannot review. This cannot be undone.",
    destructive: true,
  },
};

const SOURCE: Record<string, string> = { ENQUIRY: "Enquiry", VISIT: "Visit", MANUAL: "Added by host" };

/**
 * Offline bookings (from enquiries, visits and hosts' own walk-ins), for resolving issues: free a
 * booking, mark a stay completed or not started, or move its move-out. Every action needs a
 * reason, is written to the audit log, and tells the host and guest.
 */
export function StayBookings() {
  const qc = useQueryClient();
  const [tab, setTab] = useState("current");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const bookings = usePagedList(["ops-stays-bookings", tab, q], (cursor) =>
    fetchOpsStayBookingsPage(cursor, { tab, q: q || undefined }),
  );
  const [pending, setPending] = useState<{ booking: OpsStayBooking; action: BookingAction } | null>(null);
  const [reason, setReason] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [error, setError] = useState<string | null>(null);

  const act = useMutation({
    mutationFn: ({ booking, action }: { booking: OpsStayBooking; action: BookingAction }) =>
      opsStayBookingAction(
        booking.id,
        action,
        reason.trim(),
        action === "extend" || action === "set_move_out" ? checkOut || null : undefined,
      ),
    onSuccess: () => {
      setPending(null);
      void qc.invalidateQueries({ queryKey: ["ops-stays-bookings"] });
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });
  const changingDate = pending?.action === "extend" || pending?.action === "set_move_out";

  return (
    <section className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <Field label="Search">
          <Input
            value={search}
            placeholder="Guest, phone, property or room"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <Field label="Show">
          <Select value={tab} onChange={(event) => setTab(event.target.value)}>
            <option value="current">Booked now and upcoming</option>
            <option value="past">Completed, cancelled, didn&apos;t move in</option>
            <option value="all">All bookings</option>
          </Select>
        </Field>
      </div>

      {bookings.isLoading ? <p className="text-sm text-text-secondary">Loading…</p> : null}
      {bookings.error ? <p className="text-sm text-danger-text">{friendlyErrorMessage(bookings.error)}</p> : null}
      {!bookings.isLoading && !bookings.error && bookings.items.length === 0 ? (
        <EmptyState title="No bookings" description="Bookings from enquiries, visits and hosts show here." />
      ) : null}

      <ul className="flex flex-col gap-3">
        {bookings.items.map((row) => {
          const status = STATUS[row.status] ?? { label: row.status, tone: "neutral" as const };
          return (
            <li key={row.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-navy-900">
                      {row.property_title} · {row.unit_name} · {row.room_number}
                      {row.bed_label ? ` · ${row.bed_label}` : ""}
                    </p>
                    <p className="text-sm text-text-secondary">
                      {day(row.check_in)} to {row.check_out ? day(row.check_out) : "no move-out date"} ·{" "}
                      {SOURCE[row.source] ?? row.source}
                    </p>
                  </div>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                <p className="mt-2 text-sm text-text-secondary">
                  Guest: {row.guest_name || "—"}
                  {row.guest_phone ? (
                    <a className="ml-2 inline-flex items-center gap-1 text-text-link" href={`tel:${row.guest_phone}`}>
                      <Phone className="size-3" /> {row.guest_phone}
                    </a>
                  ) : null}
                </p>
                {row.needs_dates ? (
                  <p className="mt-1 text-xs font-semibold text-warning-text">
                    Dates were guessed when rooms moved to dated bookings. Ask the host for the real move-out.
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-text-muted">Booking {row.id}</p>
                  <div className="flex flex-wrap gap-2">
                    {(row.actions as BookingAction[]).map((action) => (
                      <Button
                        key={action}
                        size="sm"
                        variant={ACTION[action].destructive ? "danger" : "secondary"}
                        onClick={() => {
                          setReason("");
                          setError(null);
                          setCheckOut(row.check_out ?? "");
                          act.reset();
                          setPending({ booking: row, action });
                        }}
                      >
                        {ACTION[action].label}
                      </Button>
                    ))}
                  </div>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      <LoadMore hasMore={bookings.hasMore} loading={bookings.loadingMore} onLoadMore={bookings.loadMore} />

      <ConfirmAction
        open={pending !== null}
        onOpenChange={(open) => (open ? null : setPending(null))}
        title={pending ? ACTION[pending.action].label : ""}
        consequence={pending ? ACTION[pending.action].consequence : ""}
        confirmLabel={pending ? ACTION[pending.action].label : ""}
        destructive={pending ? ACTION[pending.action].destructive : false}
        pending={act.isPending}
        onConfirm={() => {
          if (!reason.trim()) return setError("Write why. It is kept in the audit log and sent to the host and guest.");
          if (pending?.action === "extend" && !checkOut) return setError("Choose the new move-out date.");
          if (pending) act.mutate(pending);
        }}
      >
        {changingDate && pending ? (
          <Field label="Move-out" showOptional={pending.action === "set_move_out"}>
            <IsoDateField value={checkOut} min={pending.booking.check_in} onChange={setCheckOut} />
          </Field>
        ) : null}
        <Field label="Reason" required>
          <Textarea value={reason} maxLength={240} onChange={(event) => setReason(event.target.value)} />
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

/** Guest reviews: hide one that breaks the rules (with a reason), or restore it. */
export function StayReviewModeration() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const reviews = usePagedList(["ops-stays-reviews", status], (cursor) => fetchOpsStayReviewsPage(cursor, status));
  const [pending, setPending] = useState<{ review: OpsStayReview; action: "hide" | "restore" } | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: ({ review, action }: { review: OpsStayReview; action: "hide" | "restore" }) =>
      opsStayReviewAction(review.id, action, reason.trim()),
    onSuccess: () => {
      setPending(null);
      void qc.invalidateQueries({ queryKey: ["ops-stays-reviews"] });
    },
    onError: (err: unknown) => setError(friendlyErrorMessage(err)),
  });

  return (
    <section className="flex flex-col gap-4">
      <Field label="Show" className="sm:max-w-56">
        <Select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All reviews</option>
          <option value="PUBLISHED">Published</option>
          <option value="HIDDEN">Hidden</option>
        </Select>
      </Field>
      {reviews.isLoading ? <p className="text-sm text-text-secondary">Loading…</p> : null}
      {reviews.error ? <p className="text-sm text-danger-text">{friendlyErrorMessage(reviews.error)}</p> : null}
      {!reviews.isLoading && !reviews.error && reviews.items.length === 0 ? (
        <EmptyState title="No reviews" description="Guest reviews of stays show here." />
      ) : null}
      <ul className="flex flex-col gap-3">
        {reviews.items.map((row) => {
          const hidden = row.status === "HIDDEN";
          return (
            <li key={row.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-navy-900">{row.property_title}</p>
                    <p className="flex items-center gap-1 text-sm text-text-secondary">
                      <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
                      {row.rating} · {row.customer_name} · {formatDate(row.created_at)}
                    </p>
                  </div>
                  <Badge tone={hidden ? "neutral" : "success"}>{hidden ? "Hidden" : "Published"}</Badge>
                </div>
                {row.comment ? <p className="mt-2 text-sm text-text">{row.comment}</p> : null}
                {hidden && row.hidden_reason ? (
                  <p className="mt-1 text-xs text-text-secondary">Hidden: {row.hidden_reason}</p>
                ) : null}
                <div className="mt-3 flex justify-end">
                  <Button
                    size="sm"
                    variant={hidden ? "secondary" : "danger"}
                    onClick={() => {
                      setReason("");
                      setError(null);
                      act.reset();
                      setPending({ review: row, action: hidden ? "restore" : "hide" });
                    }}
                  >
                    {hidden ? "Restore review" : "Hide review"}
                  </Button>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      <LoadMore hasMore={reviews.hasMore} loading={reviews.loadingMore} onLoadMore={reviews.loadMore} />

      <ConfirmAction
        open={pending !== null}
        onOpenChange={(open) => (open ? null : setPending(null))}
        title={pending?.action === "hide" ? "Hide this review" : "Restore this review"}
        consequence={
          pending?.action === "hide"
            ? "Guests stop seeing it, and it leaves the property's rating."
            : "Guests see it again, and it counts in the property's rating."
        }
        confirmLabel={pending?.action === "hide" ? "Hide review" : "Restore review"}
        destructive={pending?.action === "hide"}
        pending={act.isPending}
        onConfirm={() => {
          if (!reason.trim()) return setError("Write why. It is kept in the audit log.");
          if (pending) act.mutate(pending);
        }}
      >
        <Field label="Reason" required>
          <Textarea value={reason} maxLength={240} onChange={(event) => setReason(event.target.value)} />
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
