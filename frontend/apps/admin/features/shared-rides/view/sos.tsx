"use client";

import { usePagedList } from "@vsolve/query";
import { Badge, Button, EmptyState, LoadMore, Spinner, cn, useToast } from "@vsolve/ui";
import Link from "next/link";
import { useState } from "react";

import { FilterGroup, Toolbar } from "@/features/rides/view/layout";
import { SosQueue } from "@/features/rides/view/sos-queue";
import { useLiveRefresh } from "@/features/rides/view/use-live-refresh";

import { RIDE_STATUS, many, whenText } from "../ops-model";
import { fetchSharedSos, sharedKeys, useResolveSharedSos, type SharedSos } from "../ops-queries";
import { CallButton, DecisionDialog, LoadProblem } from "./parts";

const sideOf = (sos: SharedSos) => (sos.by_driver ? "Driver" : "Passenger");

export function ResolveSos({ sos, onClose }: { sos: SharedSos; onClose: () => void }) {
  const resolve = useResolveSharedSos(sos.id);
  const { notify } = useToast();
  return (
    <DecisionDialog
      title="Resolve this SOS"
      description={`Raised by ${sos.raised_by.name} (${sideOf(sos)}). Say what you did; it is kept with the alert.`}
      noteLabel="What you did"
      noteMax={2000}
      confirmLabel="Resolve"
      command={resolve}
      onClose={onClose}
      onConfirm={(note) =>
        resolve.mutate(note, {
          onSuccess: () => {
            notify("SOS resolved.");
            onClose();
          },
        })
      }
    />
  );
}

function SharedSosCard({ sos, onResolve }: { sos: SharedSos; onResolve: () => void }) {
  const open = sos.status === "OPEN";
  const place = sos.latitude !== null && sos.longitude !== null ? `${sos.latitude},${sos.longitude}` : null;
  return (
    <article
      className={cn(
        "flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-surface p-4",
        open ? "border-l-4 border-danger-line" : "border-line",
      )}
    >
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        <h3 className="flex flex-wrap items-center gap-2 font-semibold text-text">
          <Badge tone={open ? "danger" : "success"}>{open ? "SOS" : "Resolved"}</Badge>
          {sos.raised_by.name} · {sideOf(sos)}
        </h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-text-secondary">Trip</dt>
          <dd>
            <Link href={`/operations/rides/shared/${sos.ride_id}`} className="font-semibold text-text-link hover:underline">
              {sos.ride_code}
            </Link>{" "}
            · {RIDE_STATUS[sos.ride_status].label}
          </dd>
          <dt className="text-text-secondary">Raised</dt>
          <dd>{whenText(sos.created_at)}</dd>
          <dt className="text-text-secondary">Place</dt>
          <dd>
            {place ? (
              <a
                href={`https://www.google.com/maps?q=${place}`}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-text-link hover:underline"
              >
                Open on the map
              </a>
            ) : (
              "No location sent"
            )}
          </dd>
          {sos.resolved_at ? (
            <>
              <dt className="text-text-secondary">What we did</dt>
              <dd className="break-words">{sos.resolution_note}</dd>
              <dt className="text-text-secondary">Resolved</dt>
              <dd>
                {whenText(sos.resolved_at)}
                {sos.resolved_by_name ? ` by ${sos.resolved_by_name}` : ""}
              </dd>
            </>
          ) : null}
        </dl>
      </div>
      {open ? (
        <div className="flex flex-wrap items-center gap-2">
          <CallButton name={sos.raised_by.name} phone={sos.raised_by.phone_number} />
          {sos.by_driver ? null : <CallButton name={sos.driver.name} phone={sos.driver.phone_number} />}
          <Button size="sm" onClick={onResolve}>
            Resolve
          </Button>
        </div>
      ) : null}
    </article>
  );
}

function SharedSosList({ status }: { status: SosStatus }) {
  const list = usePagedList([...sharedKeys.sos, status], (cursor) => fetchSharedSos(status, cursor));
  const open = status === "OPEN";
  useLiveRefresh(list.refetch, open);
  const [resolving, setResolving] = useState<SharedSos | null>(null);

  if (list.isLoading) return <Spinner />;
  if (list.error) return <LoadProblem what="the shared trip alerts" error={list.error} onRetry={list.refetch} />;
  return (
    <div className="flex flex-col gap-3">
      {list.items.length === 0 ? (
        <EmptyState
          title={open ? "No open SOS alerts" : "No resolved SOS alerts"}
          description={open ? "This list checks again every 10 seconds." : undefined}
        />
      ) : open ? (
        <p className="text-sm text-text-secondary">
          {many(list.items.length, "open alert")}, oldest first. This list checks again every 10 seconds.
        </p>
      ) : null}
      {list.items.map((sos) => (
        <SharedSosCard key={sos.id} sos={sos} onResolve={() => setResolving(sos)} />
      ))}
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more alerts" />
      {resolving ? <ResolveSos sos={resolving} onClose={() => setResolving(null)} /> : null}
    </div>
  );
}

const STATUSES = [
  { key: "OPEN", label: "Open" },
  { key: "RESOLVED", label: "Resolved" },
] as const;
type SosStatus = (typeof STATUSES)[number]["key"];

const KINDS = [
  { key: "all", label: "All" },
  { key: "shared", label: "Shared" },
  { key: "private", label: "Private" },
] as const;
type SosKind = (typeof KINDS)[number]["key"];

/** Operations › Rides › SOS: alerts from shared trips and from every private ride. */
export function SosTab() {
  const [status, setStatus] = useState<SosStatus>("OPEN");
  const [kind, setKind] = useState<SosKind>("all");
  const headed = kind === "all";
  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <FilterGroup label="Status" options={STATUSES} value={status} onChange={setStatus} />
        <FilterGroup label="Trip" options={KINDS} value={kind} onChange={setKind} />
      </Toolbar>
      {kind !== "private" ? (
        <section aria-label="Shared trips" className="flex flex-col gap-3">
          {headed ? <h2 className="font-semibold text-text">Shared trips</h2> : null}
          <SharedSosList key={status} status={status} />
        </section>
      ) : null}
      {kind !== "shared" ? (
        <section aria-label="Private rides" className="flex flex-col gap-3">
          {headed ? <h2 className="font-semibold text-text">Private rides</h2> : null}
          <SosQueue key={status} status={status} />
        </section>
      ) : null}
    </div>
  );
}
