"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";
import { UserFacingError, friendlyErrorMessage } from "@vsolve/query";
import { Button, Field, Input, Select, formatMoney } from "@vsolve/ui";
import { CheckCircle2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { getApiClient } from "@/lib/api/browser";
import { useCustomerSession } from "@/features/session/queries";
import { SignInCard } from "@/features/session/view/sign-in-gate";
import { completeOrOpenCheckout } from "@/features/payment/standalone-handoff";

const labels: Record<string, string> = { HOUR: "Hourly", DAY: "Daily", NIGHT: "Nightly", WEEK: "Weekly", MONTH: "Monthly" };
const fetchBooking = (id: string) => request(() => getApiClient().GET("/api/v1/me/stay-reservations/{reservation_id}", { params: { path: { reservation_id: id } } }));

export function StayBookingPanel({ propertyId }: { propertyId: string }) {
  const session = useCustomerSession();
  const search = useSearchParams();
  const [step, setStep] = useState(0);
  const [spaceId, setSpaceId] = useState("");
  const [period, setPeriod] = useState(search.get("period") ?? "MONTH");
  const [startsAt, setStartsAt] = useState(search.get("arrival") ?? "");
  const [length, setLength] = useState(search.get("duration") ?? "1");
  const [guests, setGuests] = useState("1");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [reservation, setReservation] = useState<Schemas["CustomerStayReservation"] | null>(null);
  const spaces = useQuery({ queryKey: ["stay-spaces", propertyId], queryFn: () => request(() => getApiClient().GET("/api/v1/stays/properties/{property_id}/spaces", { params: { path: { property_id: propertyId } } })) });
  const space = spaces.data?.find((item) => item.id === spaceId);
  const bookings = useQuery({ queryKey: ["my-stay-reservations", reservation?.id], queryFn: () => fetchBooking(reservation!.id), enabled: Boolean(reservation), refetchInterval: reservation ? 4000 : false });
  const current = bookings.data ?? reservation;
  const payload = () => {
    if (!spaceId || !startsAt) throw new UserFacingError("Choose a room or bed and an arrival date.");
    return { property_id: propertyId, space_id: spaceId, starts_at: new Date(startsAt).toISOString(), period: period as "HOUR" | "DAY" | "NIGHT" | "WEEK" | "MONTH", length: Number(length), guest_count: Number(guests) };
  };
  const quote = useMutation({ mutationFn: () => request(() => getApiClient().POST("/api/v1/stays/booking-quote", { body: payload() })), onSuccess: () => setStep(1) });
  const book = useMutation({ mutationFn: async () => {
    const key = requestKey ?? crypto.randomUUID(); setRequestKey(key);
    const created = await request(() => getApiClient().POST("/api/v1/stays/book", { body: { ...payload(), guest_name: name, guest_phone: phone, request_key: key } }));
    setReservation(created); setStep(2);
    return created;
  }});
  const pay = useMutation({ mutationFn: async () => {
    if (!current?.payment_attempt) throw new UserFacingError("Payment is not ready yet.");
    await completeOrOpenCheckout(current.payment_attempt, { businessName: "V Solve Hub" });
    await bookings.refetch();
  }});
  const error = spaces.error || quote.error || book.error || pay.error;
  const confirmed = current && ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT"].includes(current.status ?? "");
  return <section className="space-y-5" aria-label="Book your stay">
    <p role="status" className="rounded-control border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">Test booking · Razorpay sandbox payments only. This is not a live accommodation booking.</p>
    <ol className="grid grid-cols-3 gap-2 text-xs" aria-label="Booking progress">{["Select & dates", "Review & book", "Confirmation"].map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined} className={`rounded-control border p-2 text-center ${step === index ? "border-action bg-action-surface font-semibold text-action" : "border-line text-text-secondary"}`}>{index + 1}. {label}</li>)}</ol>
    {step === 0 ? <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); quote.mutate(); }}>
      <h2 className="text-xl font-semibold">Choose your room, unit or bed</h2>
      {spaces.isPending ? <p className="text-sm">Loading inventory…</p> : null}
      {!spaces.isPending && !spaces.data?.length ? <p className="text-sm text-text-secondary">This property has no bookable inventory yet.</p> : null}
      <Field label="Room / unit / bed" required><Select required value={spaceId} onChange={(event) => { const selected = spaces.data?.find((item) => item.id === event.target.value); setSpaceId(event.target.value); setPeriod(Object.keys(selected?.rates ?? {})[0] ?? "MONTH"); setGuests("1"); }}><option value="">Select accommodation</option>{spaces.data?.filter((item) => item.is_active).map((item) => <option key={item.id} value={item.id}>{item.floor} · {item.room_number} · {item.room_type}{item.kind === "BED" ? ` · ${item.label}` : ""}</option>)}</Select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Duration type" showOptional={false}><Select value={period} onChange={(event) => setPeriod(event.target.value)}>{Object.keys(space?.rates ?? { MONTH: 0 }).map((key) => <option key={key} value={key}>{labels[key]}</option>)}</Select></Field><Field label="Duration" required><Input required type="number" min={1} max={90} value={length} onChange={(event) => setLength(event.target.value)} /></Field></div>
      <Field label="Check-in / move-in date & time" required><Input required type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></Field>
      <Field label="Occupants" required><Input required type="number" min={1} max={space?.capacity ?? 1} value={guests} onChange={(event) => setGuests(event.target.value)} /></Field>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Guest name" required><Input required maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label="Phone" required><Input required type="tel" maxLength={32} autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></Field></div>
      <Button block type="submit" disabled={quote.isPending || !spaceId}>{quote.isPending ? "Checking…" : "Check availability & price"}</Button>
    </form> : null}
    {step === 1 && quote.data ? <div className="space-y-4"><h2 className="text-xl font-semibold">Review your booking</h2><p className="text-sm text-text-secondary">{space?.floor} · {space?.room_number} · {space?.label}<br />{new Date(quote.data.starts_at).toLocaleString("en-IN")} → {new Date(quote.data.ends_at).toLocaleString("en-IN")}<br />{name} · {guests} {Number(guests) === 1 ? "occupant" : "occupants"}</p><dl className="space-y-3 rounded-control border border-line bg-surface-sunken p-4 text-sm">{[["Stay price", quote.data.rent_paise], ["Security deposit", quote.data.deposit_paise], ["Due now", quote.data.due_now_paise], ["Rent balance at check-in", quote.data.balance_paise]].map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd className="font-semibold">{formatMoney(Number(value))}</dd></div>)}</dl><p className="text-xs text-text-secondary">{quote.data.approval === "OWNER" ? "The owner approves your request before you pay. You will see the payment action in your booking." : "Your booking is confirmed once your payment is received."}</p>{!quote.data.payment_enabled ? <p role="status" className="text-sm text-text-secondary">Online booking is awaiting payment setup.</p> : null}{session.isAnonymous ? <SignInCard title="Sign in to book" message="Your selected room and dates stay here while you sign in." /> : <Button block disabled={book.isPending || !quote.data.payment_enabled} onClick={() => book.mutate()}>{book.isPending ? "Reserving…" : quote.data.approval === "OWNER" ? "Request owner approval" : "Book now"}</Button>}<Button block variant="outline" onClick={() => setStep(0)}>← Edit details</Button></div> : null}
    {step === 2 && current ? <div className="space-y-4"><CheckCircle2 className={`size-10 ${confirmed ? "text-success-text" : "text-action"}`} /><h2 className="text-xl font-semibold">{confirmed ? "Booking confirmed" : current.status === "AWAITING_APPROVAL" ? "Awaiting owner approval" : current.status === "PAYMENT_PENDING" ? "Complete your payment" : (current.status ?? "").replaceAll("_", " ")}</h2><p className="break-all text-xs text-text-secondary">Booking ID: {current.id}</p><p className="text-sm">{current.property_title} · {space?.room_number} · {space?.label}</p>{confirmed ? <p className="text-sm text-text-secondary">Your accommodation is reserved. Show this booking ID at check-in / move-in.</p> : null}{current.status === "PAYMENT_PENDING" ? <Button block disabled={pay.isPending} onClick={() => pay.mutate()}>{pay.isPending ? "Opening secure payment…" : `Pay ${formatMoney(current.due_now_paise ?? 0)}`}</Button> : null}<a href="/activity?type=stays" className="block text-sm font-semibold text-text-link">View my bookings →</a></div> : null}
    {error ? <p role="alert" className="rounded-control border border-line p-3 text-sm text-danger-text">{friendlyErrorMessage(error)}</p> : null}
  </section>;
}
