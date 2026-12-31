"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Dialog, EmptyState, Field, Input, Spinner, formatMoney, useToast } from "@vsolve/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Stacked, Table, Td, Th, Toolbar } from "@/features/rides/view/layout";

import {
  EMPTY_STOP,
  MAX_ROUTE_KM,
  MAX_STOPS,
  readStop,
  routeBody,
  type RouteStopWrite,
  type StopText,
} from "../ops-model";
import { useAddRoute, useSaveRoute, useSharedRoutes, type RouteWrite, type SharedRoute } from "../ops-queries";
import { DecisionDialog, DetailHead, LoadProblem, Section } from "./parts";

const PLACE_HELP = "In Google Maps, right-click the place, then click the two numbers to copy them.";
const money = (paise: number | null) => (paise === null ? "—" : formatMoney(paise));
const nameOf = (route: SharedRoute) => `${route.stops[0]?.town ?? "—"} – ${route.stops.at(-1)?.town ?? "—"}`;

function StopFields({
  heading,
  value,
  onChange,
  kmLabel,
}: {
  heading?: string;
  value: StopText;
  onChange: (next: StopText) => void;
  /** Leave out for the first town, which is always at 0 km. */
  kmLabel?: string;
}) {
  const set = (name: keyof StopText) => (event: { target: { value: string } }) =>
    onChange({ ...value, [name]: event.target.value });
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      {heading ? <legend className="mb-2 font-semibold text-text">{heading}</legend> : null}
      <Field label="Town" required>
        <Input value={value.town} maxLength={80} onChange={set("town")} />
      </Field>
      <Field label="Meeting point" required>
        <Input value={value.point} maxLength={160} onChange={set("point")} />
      </Field>
      <Field label="Location" required description={PLACE_HELP}>
        <Input value={value.place} placeholder="17.3457, 78.5522" onChange={set("place")} />
      </Field>
      {kmLabel ? (
        <Field label={kmLabel} required>
          <Input value={value.km} inputMode="numeric" onChange={set("km")} />
        </Field>
      ) : null}
    </fieldset>
  );
}

function Problem({ text }: { text: string | undefined }) {
  return text ? (
    <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text">
      {text}
    </p>
  ) : null;
}

function AddRoute({ onClose }: { onClose: () => void }) {
  const add = useAddRoute();
  const router = useRouter();
  const { notify } = useToast();
  const [road, setRoad] = useState("");
  const [from, setFrom] = useState<StopText>({ ...EMPTY_STOP, km: "0" });
  const [to, setTo] = useState<StopText>(EMPTY_STOP);
  const [problem, setProblem] = useState<string>();

  function save() {
    const first = readStop(from, [], { min: 0, max: 0 });
    if ("problem" in first) return setProblem(`From: ${first.problem}`);
    const last = readStop(to, [first.stop], { min: 1, max: MAX_ROUTE_KM });
    if ("problem" in last) return setProblem(`To: ${last.problem}`);
    setProblem(undefined);
    add.mutate(
      { road_name: road.trim(), is_active: true, stops: [first.stop, last.stop] },
      {
        onSuccess: (route) => {
          notify("Route added.");
          router.push(`/operations/rides/routes/${route.id}`);
        },
      },
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !add.isPending) onClose();
      }}
      title="Add a route"
      description="It works in both directions."
      footer={
        <>
          <Button variant="outline" disabled={add.isPending} onClick={onClose}>
            Go back
          </Button>
          <Button loading={add.isPending} loadingLabel="Saving" onClick={save}>
            Add route
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <StopFields heading="From" value={from} onChange={setFrom} />
        <StopFields heading="To" value={to} onChange={setTo} kmLabel="Distance between them (km)" />
        <Field label="Highway">
          <Input value={road} maxLength={40} placeholder="NH 65" onChange={(event) => setRoad(event.target.value)} />
        </Field>
        <Problem text={problem ?? (add.error ? friendlyErrorMessage(add.error) : undefined)} />
      </div>
    </Dialog>
  );
}

/** Operations › Rides › Routes & fares: the towns suggested to drivers, with their fares. */
export function RoutesTab() {
  const routes = useSharedRoutes();
  const [adding, setAdding] = useState(false);
  if (routes.isPending) return <Spinner />;
  if (!routes.data) return <LoadProblem what="the routes" error={routes.error} onRetry={routes.refetch} />;
  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        action={
          <Button size="sm" onClick={() => setAdding(true)}>
            Add a route
          </Button>
        }
      >
        <p className="text-sm text-text-secondary">
          Suggested and highest fares come from the{" "}
          <Link href="/operations/rides?tab=shared-rules" className="font-semibold text-text-link hover:underline">
            shared rules
          </Link>
          .
        </p>
      </Toolbar>
      {routes.data.length === 0 ? (
        <EmptyState title="No routes yet" description="Add the first route to suggest to drivers." />
      ) : (
        <Table
          head={
            <>
              <Th>Route</Th>
              <Th>Suggested stops</Th>
              <Th numeric>Distance</Th>
              <Th numeric>Suggested fare</Th>
              <Th numeric>Maximum</Th>
              <Th>Status</Th>
            </>
          }
        >
          {routes.data.map((route) => {
            const last = route.stops.at(-1);
            return (
              <tr key={route.id} className="relative hover:bg-surface-sunken">
                <Td>
                  <Stacked
                    main={
                      <Link
                        href={`/operations/rides/routes/${route.id}`}
                        className="font-semibold text-text-link after:absolute after:inset-0 hover:underline"
                      >
                        {nameOf(route)}
                      </Link>
                    }
                    sub={route.road_name}
                  />
                </Td>
                <Td>
                  {route.stops
                    .slice(1, -1)
                    .map((stop) => stop.town)
                    .join(", ") || "None yet"}
                </Td>
                <Td numeric>{last?.km_from_start ?? 0} km</Td>
                <Td numeric>{money(last?.suggested_paise ?? null)}</Td>
                <Td numeric>{money(last?.maximum_paise ?? null)}</Td>
                <Td>
                  <OnOff on={route.is_active} />
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      {adding ? <AddRoute onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function OnOff({ on }: { on: boolean }) {
  return <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>;
}

// One route -------------------------------------------------------------------------------------

/** Add a stop, or edit the one at `index`. The first town stays at 0 km and the last stays last. */
function EditStop({ route, index, onClose }: { route: SharedRoute; index: number | null; onClose: () => void }) {
  const save = useSaveRoute(route.id);
  const { notify } = useToast();
  const body = routeBody(route);
  const old = index === null ? undefined : body.stops[index];
  const rest = body.stops.filter((_, at) => at !== index);
  const [text, setText] = useState<StopText>(
    old
      ? {
          town: old.town,
          point: old.meeting_point,
          place: `${old.latitude}, ${old.longitude}`,
          km: String(old.km_from_start),
        }
      : EMPTY_STOP,
  );
  const [problem, setProblem] = useState<string>();
  const isFirst = index === 0;
  const isLast = index === body.stops.length - 1;

  function submit() {
    const farthest = rest.at(-1)?.km_from_start ?? 0;
    const limits = isFirst
      ? { min: 0, max: 0 }
      : isLast
        ? { min: farthest + 1, max: MAX_ROUTE_KM }
        : { min: 1, max: farthest - 1 };
    const read = readStop(text, rest, limits);
    if ("problem" in read) return setProblem(read.problem);
    setProblem(undefined);
    const stops: RouteStopWrite[] = [...rest, read.stop].sort((a, b) => a.km_from_start - b.km_from_start);
    save.mutate(
      { ...body, stops },
      {
        onSuccess: () => {
          notify(`${read.stop.town} ${old ? "saved" : "added"}.`);
          onClose();
        },
      },
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !save.isPending) onClose();
      }}
      title={old ? `Edit ${old.town}` : "Add a stop"}
      description={nameOf(route)}
      footer={
        <>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>
            Go back
          </Button>
          <Button loading={save.isPending} loadingLabel="Saving" onClick={submit}>
            {old ? "Save stop" : "Add stop"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <StopFields
          value={text}
          onChange={setText}
          kmLabel={isFirst ? undefined : `Distance from ${route.stops[0]?.town ?? "the start"} (km)`}
        />
        <Problem text={problem ?? (save.error ? friendlyErrorMessage(save.error) : undefined)} />
      </div>
    </Dialog>
  );
}

/** A change that only needs a yes: remove a stop, or switch the route on or off. */
function ConfirmChange({
  route,
  body,
  title,
  description,
  confirmLabel,
  done,
  danger,
  onClose,
}: {
  route: SharedRoute;
  body: RouteWrite;
  title: string;
  description: string;
  confirmLabel: string;
  done: string;
  danger: boolean;
  onClose: () => void;
}) {
  const save = useSaveRoute(route.id);
  const { notify } = useToast();
  return (
    <DecisionDialog
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      danger={danger}
      command={save}
      onClose={onClose}
      onConfirm={() =>
        save.mutate(body, {
          onSuccess: () => {
            notify(done);
            onClose();
          },
        })
      }
    />
  );
}

type Change = { kind: "add" } | { kind: "edit"; index: number } | { kind: "remove"; index: number } | { kind: "switch" };

export function RouteDetail({ routeId }: { routeId: string }) {
  const routes = useSharedRoutes();
  const [change, setChange] = useState<Change | null>(null);
  if (routes.isPending) return <Spinner />;
  if (!routes.data) return <LoadProblem what="this route" error={routes.error} onRetry={routes.refetch} />;
  const route = routes.data.find((one) => one.id === routeId);
  if (!route) return <EmptyState title="Route not found" description="Go back to the list to choose another." />;
  const body = routeBody(route);
  const lastIndex = route.stops.length - 1;
  const close = () => setChange(null);

  return (
    <div className="flex flex-col gap-4">
      <DetailHead
        title={nameOf(route)}
        badges={<OnOff on={route.is_active} />}
        sub={[route.road_name, `${route.stops.at(-1)?.km_from_start ?? 0} km`, "Works in both directions"]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Button variant="outline" onClick={() => setChange({ kind: "switch" })}>
              {route.is_active ? "Switch off" : "Switch on"}
            </Button>
            <Button disabled={route.stops.length >= MAX_STOPS} onClick={() => setChange({ kind: "add" })}>
              Add a stop
            </Button>
          </>
        }
      />
      <Section title="Suggested stops">
        <Table
          head={
            <>
              <Th>Town</Th>
              <Th>Meeting point</Th>
              <Th numeric>Distance</Th>
              <Th numeric>Suggested fare</Th>
              <Th numeric>Maximum</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </>
          }
        >
          {route.stops.map((stop, index) => (
            <tr key={stop.town}>
              <Td>
                <Stacked main={stop.town} sub={index === 0 ? "First stop" : index === lastIndex ? "Last stop" : undefined} />
              </Td>
              <Td>{stop.meeting_point}</Td>
              <Td numeric>{index === 0 ? "Start" : `${stop.km_from_start} km`}</Td>
              <Td numeric>{index === 0 ? "—" : money(stop.suggested_paise)}</Td>
              <Td numeric>{index === 0 ? "—" : money(stop.maximum_paise)}</Td>
              <Td>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Edit ${stop.town}`}
                    onClick={() => setChange({ kind: "edit", index })}
                  >
                    Edit
                  </Button>
                  {index > 0 && index < lastIndex ? (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Remove ${stop.town}`}
                      onClick={() => setChange({ kind: "remove", index })}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
        <p className="text-sm text-text-secondary">
          Drivers see these towns first. They can still add any other town, or remove these from their own ride.
        </p>
      </Section>
      {change?.kind === "add" ? <EditStop route={route} index={null} onClose={close} /> : null}
      {change?.kind === "edit" ? <EditStop route={route} index={change.index} onClose={close} /> : null}
      {change?.kind === "remove" ? (
        <ConfirmChange
          route={route}
          body={{ ...body, stops: body.stops.filter((_, at) => at !== change.index) }}
          title={`Remove ${body.stops[change.index]?.town}?`}
          description="Drivers won't see it as a suggestion. Rides already posted keep it."
          confirmLabel="Remove"
          done={`${body.stops[change.index]?.town} removed.`}
          danger
          onClose={close}
        />
      ) : null}
      {change?.kind === "switch" ? (
        <ConfirmChange
          route={route}
          body={{ ...body, is_active: !route.is_active }}
          title={route.is_active ? "Switch off this route?" : "Switch on this route?"}
          description={
            route.is_active
              ? "It is no longer suggested to drivers or shown as popular. Rides already posted still run."
              : "It is suggested to drivers and shown as popular again."
          }
          confirmLabel={route.is_active ? "Switch off" : "Switch on"}
          done={`Route switched ${route.is_active ? "off" : "on"}.`}
          danger={route.is_active}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
