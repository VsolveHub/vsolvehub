"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request, type Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Drawer, Textarea, formatDate, formatMoney } from "@vsolve/ui";
import { getApiClient } from "@/lib/api/browser";

export function FinancialAlerts() {
  const [status, setStatus] = useState("OPEN");
  const [cursor, setCursor] = useState<string | undefined>();
  const [selected, setSelected] = useState<Schemas["FinancialAlert"] | null>(null);
  const [note, setNote] = useState("");
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["financial-alerts", status, cursor],
    queryFn: () => request(() => getApiClient().GET("/api/v1/operations/financial-exceptions/", {
      params: { query: { status, cursor } },
    })),
  });
  const resolve = useMutation({
    mutationFn: () => request(() => getApiClient().POST(
      "/api/v1/operations/financial-exceptions/{alert_id}/resolve",
      { params: { path: { alert_id: selected!.id } }, body: { note } },
    )),
    onSuccess: () => {
      setSelected(null);
      setNote("");
      void cache.invalidateQueries({ queryKey: ["financial-alerts"] });
    },
  });
  return (
    <section id="alerts" className="space-y-4">
      <h2 className="text-lg font-bold">Finance alerts</h2>
      <label>Status <select value={status} onChange={(event) => {
        setStatus(event.target.value); setCursor(undefined);
      }}><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option></select></label>
      {query.isLoading ? <p>Loading alerts…</p> : null}
      {query.error ? <p role="alert">{friendlyErrorMessage(query.error)}</p> : null}
      {query.isSuccess && !query.data.results.length ? <p>No {status.toLowerCase()} alerts.</p> : null}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{["When", "What happened", "Amount", "Who", "Status"].map(
          (label) => <th key={label} className="p-2">{label}</th>,
        )}</tr></thead>
        <tbody>{query.data?.results.map((alert) => (
          <tr key={alert.id} className="border-t border-line">
            <td className="p-2">{formatDate(alert.created_at)}</td>
            <td className="p-2"><button className="underline" onClick={() => {
              setSelected(alert); setNote(""); resolve.reset();
            }}>{alert.title}</button></td>
            <td className="p-2">{formatMoney(alert.refund_cash_paise || alert.payment_online_paise)}</td>
            <td className="p-2"><AlertParties parties={alert.parties} /></td>
            <td className="p-2">{alert.status}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {query.data?.next ? <Button onClick={() => setCursor(
        new URL(query.data!.next!, window.location.origin).searchParams.get("cursor") ?? undefined,
      )}>Next page</Button> : null}
      <Drawer trigger={null} size="xl" open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}
        title={selected?.title ?? "Finance alert"}>
        {selected ? <div className="space-y-4">
          <p>
            {selected.payment_purpose} · {formatMoney(selected.payment_online_paise)} online
            {selected.refund_cash_paise ? ` · ${formatMoney(selected.refund_cash_paise)} to return` : ""}
          </p>
          <AlertParties parties={selected.parties} />
          <AlertRecords parties={selected.parties} />
          <pre className="overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(selected.context, null, 2)}</pre>
          {selected.status === "OPEN" ? <>
            <label>Resolution note<Textarea value={note} onChange={(event) => setNote(event.target.value)} /></label>
            {resolve.error ? <p role="alert">{friendlyErrorMessage(resolve.error)}</p> : null}
            <Button disabled={!note.trim() || resolve.isPending} onClick={() => resolve.mutate()}>Mark resolved</Button>
          </> : <p>{selected.resolution_note}</p>}
        </div> : null}
      </Drawer>
    </section>
  );
}

type AlertParty = {
  customers?: { id: string; name: string }[];
  orders?: { id: string; customer_name: string; status?: string; total_paise?: number }[];
  partners?: { id: string; display_name: string }[];
  bookings?: { id: string; kind: string; status?: string; partner_name?: string }[];
  customer_names?: string[];
};

const BOOKING_PAGES: Record<string, { label: string; href: (id: string) => string }> = {
  home_service: { label: "Visit", href: (id) => `/operations/visits?id=${id}` },
  rental: { label: "Rental booking", href: () => "/operations/rentals" },
  stay: { label: "Stay reservation", href: () => "/operations/stays" },
  requirement: { label: "Request", href: (id) => `/operations/requests/${id}` },
};

function AlertParties({ parties }: { parties: Schemas["FinancialAlert"]["parties"] }) {
  const values = parties as AlertParty;
  const customers = values.customers?.map((customer) => customer.name) ?? values.customer_names ?? [];
  return (
    <div className="space-y-1">
      {[...new Set(customers)].map((name) => <p key={name}>{name}</p>)}
      {values.partners?.map((partner) => (
        <a className="block underline" key={partner.id} href={`/operations/partners?partner=${partner.id}`}>
          {partner.display_name}
        </a>
      ))}
    </div>
  );
}

/** The records an alert touches, each with what it is and where to open it. */
function AlertRecords({ parties }: { parties: Schemas["FinancialAlert"]["parties"] }) {
  const values = parties as AlertParty;
  if (!values.orders?.length && !values.bookings?.length) return <p>No linked order or booking.</p>;
  return (
    <ul className="space-y-1 text-sm">
      {values.orders?.map((order) => (
        <li key={order.id}>
          Order {order.id.slice(0, 8)} · {order.customer_name}
          {order.status ? ` · ${order.status}` : ""}
          {order.total_paise !== undefined ? ` · ${formatMoney(order.total_paise)}` : ""}
          {" · "}
          <a className="underline" href={`/finance?order=${order.id}`}>Refund this order</a>
        </li>
      ))}
      {values.bookings?.map((booking) => {
        const page = BOOKING_PAGES[booking.kind];
        return (
          <li key={booking.id}>
            {page?.label ?? "Booking"} {booking.id.slice(0, 8)}
            {booking.partner_name ? ` · ${booking.partner_name}` : ""}
            {booking.status ? ` · ${booking.status}` : ""}
            {page ? <>{" · "}<a className="underline" href={page.href(booking.id)}>Open</a></> : null}
          </li>
        );
      })}
    </ul>
  );
}
