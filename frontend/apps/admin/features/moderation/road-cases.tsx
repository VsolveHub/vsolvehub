"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import {
  CASE_NAMES,
  RESOLUTION_NAMES,
  type CaseResolution,
  type OpsRoadCase,
} from "@vsolve/query/vehicle-road";
import { Badge, Button, Card, EmptyState, Field, Input, Textarea, formatDate } from "@vsolve/ui";
import { useState } from "react";

import { addOpsRoadNote, fetchOpsRoadCases, resolveOpsRoadCase, takeOpsRoadCase } from "./queries";

const KEY = ["ops-road-cases"];
const REFRESH_MS = 30_000;
const RESOLUTIONS = Object.keys(RESOLUTION_NAMES) as CaseResolution[];

const clock = (value: string): string =>
  new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

function Person({ label, name, phone }: { label: string; name: string; phone: string }) {
  return (
    <p className="text-sm text-text">
      <span className="text-text-secondary">{`${label}: `}</span>
      {name}
      {phone ? (
        <>
          {" · "}
          <a className="font-semibold text-text-link" href={`tel:${phone}`}>
            {phone}
          </a>
        </>
      ) : null}
    </p>
  );
}

function Case({ row }: { row: OpsRoadCase }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [resolution, setResolution] = useState<CaseResolution | "">("");
  const [closing, setClosing] = useState("");
  const after = { onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }) };
  const take = useMutation({ mutationFn: () => takeOpsRoadCase(row.id), ...after });
  const write = useMutation({
    mutationFn: () => addOpsRoadNote(row.id, note.trim()),
    onSuccess: () => setNote(""),
    ...after,
  });
  const resolve = useMutation({
    mutationFn: (chosen: CaseResolution) => resolveOpsRoadCase(row.id, chosen, closing.trim()),
    ...after,
  });
  const open = row.status !== "RESOLVED";
  const problem = take.error ?? write.error ?? resolve.error;
  const mapsUrl =
    row.latitude && row.longitude
      ? `https://www.google.com/maps/search/?api=1&query=${row.latitude},${row.longitude}`
      : null;

  return (
    <Card padding="md" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-navy-900">{`${CASE_NAMES[row.kind]} · #${row.number}`}</p>
          <p className="text-sm text-text-secondary">
            {`${row.vehicle_title} · ${row.registration_number} · #${row.reference} · ${formatDate(row.created_at)}, ${clock(row.created_at)}`}
          </p>
        </div>
        <Badge tone={open ? (row.owner_id ? "info" : "warning") : "success"}>
          {open ? (row.owner_id ? `With ${row.owner_name}` : "Not taken") : "Resolved"}
        </Badge>
      </div>
      {open && row.kind === "ACCIDENT" ? (
        <p className="text-sm font-semibold text-danger-text">
          Call the customer first and check that everyone is safe.
        </p>
      ) : null}
      <Person label="Customer" name={row.customer_name} phone={row.customer_phone} />
      <Person label="Partner" name={row.partner_name} phone={row.partner_phone} />
      <p className="text-sm text-text">{row.description}</p>
      {row.place ? <p className="text-sm text-text-secondary">{row.place}</p> : null}
      {row.report_number ? (
        <p className="text-sm text-text-secondary">{`Police report: ${row.report_number}`}</p>
      ) : null}
      {mapsUrl ? (
        <a className="text-sm font-semibold text-text-link" href={mapsUrl} target="_blank" rel="noreferrer">
          Open the location
        </a>
      ) : null}
      {row.photos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {row.photos.map((photo) =>
            photo.url ? (
              <li key={photo.id}>
                <a href={photo.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt="Customer photo" className="aspect-square w-full rounded-card object-cover" />
                </a>
              </li>
            ) : null,
          )}
        </ul>
      ) : null}
      <ul className="flex flex-col gap-1">
        {row.entries.map((entry, index) => (
          <li key={index} className="text-sm text-text-secondary">
            {`${clock(entry.created_at)} · ${entry.text}`}
          </li>
        ))}
      </ul>
      {!open && row.closing_note ? <p className="text-sm text-text">{row.closing_note}</p> : null}
      {problem ? (
        <p role="alert" className="text-sm text-danger-text">
          {friendlyErrorMessage(problem)}
        </p>
      ) : null}
      {open ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label="Note">
                <Input maxLength={480} value={note} onChange={(event) => setNote(event.target.value)} />
              </Field>
            </div>
            <Button variant="outline" disabled={!note.trim() || write.isPending} onClick={() => write.mutate()}>
              Add note
            </Button>
          </div>
          {row.owner_id ? (
            <div className="flex flex-col gap-2">
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-1 text-sm font-semibold text-navy-900">How was it resolved?</legend>
                {RESOLUTIONS.map((value) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={resolution === value ? "primary" : "outline"}
                    aria-pressed={resolution === value}
                    onClick={() => setResolution(value)}
                  >
                    {RESOLUTION_NAMES[value]}
                  </Button>
                ))}
              </fieldset>
              <Field label="Closing note">
                <Textarea maxLength={480} value={closing} onChange={(event) => setClosing(event.target.value)} />
              </Field>
              <div>
                <Button
                  disabled={!resolution || resolve.isPending}
                  onClick={() => (resolution ? resolve.mutate(resolution) : undefined)}
                >
                  Resolve case
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <Button disabled={take.isPending} onClick={() => take.mutate()}>
                Take case
              </Button>
            </div>
          )}
        </>
      ) : null}
    </Card>
  );
}

export function RoadCases() {
  const queue = useQuery({ queryKey: KEY, queryFn: fetchOpsRoadCases, refetchInterval: REFRESH_MS });
  const rows = queue.data ?? [];
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h1 className="text-xl font-bold text-navy-900">Road help</h1>
        <p className="text-sm text-text-secondary">
          Accidents come first. The last resolved cases are listed below the open ones.
        </p>
      </div>
      {queue.isLoading ? <p className="text-sm text-text-secondary">Loading cases…</p> : null}
      {queue.error ? <p className="text-sm text-danger-text">{friendlyErrorMessage(queue.error)}</p> : null}
      {queue.data && rows.length === 0 ? (
        <EmptyState title="Nothing open" description="New breakdown and accident reports appear here." />
      ) : null}
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.id}>
            <Case row={row} />
          </li>
        ))}
      </ul>
    </section>
  );
}
