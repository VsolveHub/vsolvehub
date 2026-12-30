"use client";

import { type Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  LoadMore,
  Spinner,
  Textarea,
  cn,
  formatMoney,
} from "@vsolve/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Phone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { decideOpsVehicle, fetchOpsVehiclesPage } from "./queries";

type Vehicle = Schemas["OpsVehicle"];
type Paper = Vehicle["papers"][number];
type PaperKind = Paper["kind"];

const VEHICLES_KEY = ["ops", "vehicle-approvals"] as const;
/** The links to the papers work for 10 minutes, so the list is read again before they stop. */
const REFRESH_MS = 8 * 60_000;
const SOON_DAYS = 15;
const DAY_MS = 86_400_000;

const REJECT_REASONS = [
  "Photos are unclear",
  "Number plate does not match",
  "Paper is unreadable",
  "Paper has expired",
  "Vehicle details are wrong",
  "Other",
] as const;

const KIND_NAMES: Record<Vehicle["kind"], string> = { CAR: "Car", BIKE: "Bike", SCOOTER: "Scooter" };
const FUEL_NAMES: Record<Vehicle["fuel"], string> = {
  PETROL: "Petrol",
  DIESEL: "Diesel",
  ELECTRIC: "Electric",
  CNG: "CNG",
  HYBRID: "Hybrid",
};
const GEARBOX_NAMES: Record<Vehicle["gearbox"], string> = {
  MANUAL: "Manual",
  AUTOMATIC: "Automatic",
  GEARED: "Geared",
  GEARLESS: "Gearless",
};
const BODY_NAMES: Record<Vehicle["body_type"], string> = {
  "": "",
  HATCHBACK: "Hatchback",
  SEDAN: "Sedan",
  SUV: "SUV",
  MPV: "MPV",
};
const ANGLE_NAMES: Record<Vehicle["photos"][number]["angle"], string> = {
  FRONT: "Front",
  REAR: "Rear",
  LEFT: "Left",
  RIGHT: "Right",
  INTERIOR: "Interior",
  DASHBOARD: "Dashboard",
  OTHER: "Other",
};

const PAPER_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function waitingFor(submittedAt: string | null, now: number): string {
  if (!submittedAt) return "Waiting";
  const minutes = Math.max(0, Math.floor((now - Date.parse(submittedAt)) / 60_000));
  if (minutes < 60) return `Waiting ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Waiting ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Waiting ${days} ${days === 1 ? "day" : "days"}`;
}

function expiresSoon(paper: Paper, now: number): boolean {
  return paper.expires_on !== null && Date.parse(paper.expires_on) - now <= SOON_DAYS * DAY_MS;
}

function vehicleLine(vehicle: Vehicle): string {
  return [
    KIND_NAMES[vehicle.kind],
    BODY_NAMES[vehicle.body_type],
    GEARBOX_NAMES[vehicle.gearbox],
    FUEL_NAMES[vehicle.fuel],
    vehicle.seats ? `${vehicle.seats} seats` : null,
    vehicle.engine_cc ? `${vehicle.engine_cc} cc` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function pickupAddress(vehicle: Vehicle): string {
  return [
    vehicle.pickup_address_line,
    vehicle.pickup_area,
    vehicle.pickup_city,
    vehicle.pickup_pincode,
  ]
    .filter(Boolean)
    .join(", ");
}

/** What was ticked belongs to this exact file on this exact version of the listing. */
const tickKey = (vehicle: Vehicle, paper: Paper) =>
  `${vehicle.id}:${vehicle.revision}:${paper.paper_id ?? paper.kind}`;

function Photo({ url, alt, className }: { url: string | undefined; alt: string; className: string }) {
  if (!url) return <span aria-hidden className={cn("block bg-surface-sunken", className)} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={alt} className={cn("bg-surface-sunken object-cover", className)} />
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-4">
      <h3 className="text-sm font-bold text-text">{title}</h3>
      {children}
    </section>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-text-secondary">{label}</dt>
      <dd className="break-words text-sm font-bold text-text">{children}</dd>
    </div>
  );
}

function PaperRow({
  paper,
  ticked,
  soon,
  onTick,
}: {
  paper: Paper;
  ticked: boolean;
  soon: boolean;
  onTick: (ticked: boolean) => void;
}) {
  return (
    <li className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
      <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-navy-700"
          checked={ticked}
          disabled={paper.view_url === null}
          onChange={(event) => onTick(event.target.checked)}
        />
        <span className="min-w-0">
          <span className="block text-sm font-bold text-text">{paper.name}</span>
          <span className="block text-xs text-text-secondary">
            {paper.expires_on
              ? `Valid until ${PAPER_DAY.format(new Date(paper.expires_on))}`
              : "No expiry date"}
          </span>
        </span>
      </label>
      {soon ? <Badge tone="warning">Expires soon</Badge> : null}
      {paper.view_url ? (
        <a
          href={paper.view_url}
          target="_blank"
          rel="noreferrer"
          aria-label={`View ${paper.name}`}
          className="inline-flex min-h-11 items-center px-2 text-sm font-bold text-navy-700 hover:underline"
        >
          View
        </a>
      ) : (
        <span className="text-xs text-danger-text">Can’t be opened right now</span>
      )}
    </li>
  );
}

export function Choices({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-3 rounded-control border px-3.5 text-sm font-semibold text-text",
            value === option.value ? "border-navy-700 bg-navy-50" : "border-line",
          )}
        >
          <input
            type="radio"
            name={label}
            className="size-4 shrink-0 accent-navy-700"
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

/**
 * New vehicles, and vehicles whose photos, details or papers changed. Approving needs all four
 * papers ticked. The version that was looked at goes back with the decision, so a change made by
 * the partner in between is refused by the server instead of being approved unseen.
 */
export function VehicleApprovals() {
  const queryClient = useQueryClient();
  const queue = usePagedList(VEHICLES_KEY, fetchOpsVehiclesPage);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set());
  const [step, setStep] = useState<"closed" | "reject" | "paper">("closed");
  const [choice, setChoice] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const { refetch } = queue;
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      void refetch();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refetch]);

  const decide = useMutation({
    mutationFn: ({
      vehicle,
      body,
    }: {
      vehicle: Vehicle;
      body: Omit<Schemas["VehicleDecisionRequest"], "revision">;
      told: string;
    }) => decideOpsVehicle(vehicle.id, { ...body, revision: vehicle.revision }),
    onSuccess: (_, { told }) => {
      setStep("closed");
      setPickedId(null);
      setDone(told);
    },
    // A refusal usually means the partner changed something, so the list is read again too.
    onSettled: () => queryClient.invalidateQueries({ queryKey: VEHICLES_KEY }),
  });

  if (queue.isLoading) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-secondary">
        <Spinner size="sm" /> Loading the vehicles…
      </p>
    );
  }
  if (queue.error) {
    return (
      <ErrorState
        title="The vehicles could not be loaded"
        message="Nothing has changed. Try again."
        actionLabel="Try again"
        onAction={() => void queue.refetch()}
      />
    );
  }

  const notice = done ? (
    <p role="status" className="rounded-control bg-success-surface px-3.5 py-3 text-sm text-success-text">
      {done}
    </p>
  ) : null;

  const vehicle = queue.items.find((item) => item.id === pickedId) ?? queue.items[0];
  if (!vehicle) {
    return (
      <div className="flex flex-col gap-4">
        {notice}
        <EmptyState
          title="No vehicles waiting"
          description="New listings and changed papers appear here."
        />
      </div>
    );
  }

  const isTicked = (paper: Paper) => ticks.has(tickKey(vehicle, paper));
  const allTicked = vehicle.papers.every(isTicked);
  const pick = (id: string) => {
    setPickedId(id);
    setDone("");
    decide.reset();
  };
  const tick = (paper: Paper, on: boolean) =>
    setTicks((before) => {
      const next = new Set(before);
      if (on) next.add(tickKey(vehicle, paper));
      else next.delete(tickKey(vehicle, paper));
      return next;
    });
  const open = (next: "reject" | "paper") => {
    setChoice("");
    setMessage("");
    decide.reset();
    setStep(next);
  };
  const close = (isOpen: boolean) => {
    if (!isOpen && !decide.isPending) setStep("closed");
  };
  const failure = decide.isError ? (
    <p role="alert" className="text-sm text-danger-text">
      {friendlyErrorMessage(decide.error)}
    </p>
  ) : null;
  const needsMessage = step === "reject" && choice === "Other";
  const canSend = choice !== "" && (!needsMessage || message.trim() !== "");
  const send = () =>
    step === "reject"
      ? decide.mutate({
          vehicle,
          body: { action: "reject", reason: choice, message: message.trim() },
          told: "Vehicle rejected. The partner can fix it and send it again.",
        })
      : decide.mutate({
          vehicle,
          body: {
            action: "ask-for-paper",
            reason: "",
            paper_kinds: [choice as PaperKind],
            message: message.trim(),
          },
          told: "Request sent. The vehicle stays off until the new paper is checked.",
        });

  return (
    <div className="flex flex-col gap-4">
      {notice}
      <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
            <h2 className="text-base font-bold text-text">Vehicles</h2>
            <Badge tone="neutral">
              {queue.items.length}
              {queue.hasMore ? "+" : ""} waiting
            </Badge>
          </div>
          <ul className="divide-y divide-line">
            {queue.items.map((item) => {
              const picked = item.id === vehicle.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={picked}
                    onClick={() => pick(item.id)}
                    className={cn(
                      "flex min-h-18 w-full items-center gap-3 border-l-[3px] px-4 py-3.5 text-left",
                      picked
                        ? "border-l-navy-700 bg-navy-50"
                        : "border-l-transparent hover:bg-surface-hover",
                    )}
                  >
                    <Photo
                      url={item.photos[0]?.url}
                      alt=""
                      className="h-14 w-19 shrink-0 rounded-control"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-bold text-text">{item.title}</span>
                      <span className="block text-xs text-text-secondary">{item.registration_number}</span>
                      <span className="block text-xs text-text-secondary">
                        {waitingFor(item.submitted_at, now)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <LoadMore
            hasMore={queue.hasMore}
            loading={queue.loadingMore}
            onLoadMore={queue.loadMore}
          />
        </Card>

        <Card padding="md" className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="break-words text-lg font-bold text-text">{vehicle.title}</h2>
              <p className="mt-0.5 text-sm text-text-secondary">{vehicleLine(vehicle)}</p>
            </div>
            <Badge tone="warning">In review</Badge>
          </div>

          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {vehicle.photos.map((photo) => (
              <li key={photo.url}>
                <a href={photo.url} target="_blank" rel="noreferrer">
                  <Photo
                    url={photo.url}
                    alt={`${ANGLE_NAMES[photo.angle]} photo`}
                    className="aspect-[4/3] w-full rounded-control"
                  />
                  <span aria-hidden className="mt-1 block text-xs text-text-secondary">
                    {ANGLE_NAMES[photo.angle]}
                  </span>
                </a>
              </li>
            ))}
          </ul>

          <Section title="Vehicle">
            <dl className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-5 gap-y-3.5">
              <Fact label="Vehicle number">{vehicle.registration_number}</Fact>
              <Fact label="Year">{vehicle.year}</Fact>
              <Fact label="Colour">{vehicle.colour}</Fact>
              <Fact label="Daily price">{formatMoney(vehicle.daily_rate_paise)}</Fact>
              <Fact label="Deposit">{formatMoney(vehicle.deposit_paise)}</Fact>
              <Fact label="Distance">
                {vehicle.km_limit_per_day === null
                  ? "Unlimited"
                  : `${vehicle.km_limit_per_day} km a day, then ${formatMoney(vehicle.extra_km_paise)}/km`}
              </Fact>
              <Fact label="Late fee">{formatMoney(vehicle.late_fee_per_hour_paise)} an hour</Fact>
            </dl>
          </Section>

          <Section title="Partner">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 rounded-control border border-line px-3.5 py-3">
                <p className="text-xs text-text-secondary">Partner</p>
                <p className="break-words text-sm font-bold text-text">{vehicle.partner_name}</p>
                <a
                  href={`tel:${vehicle.partner_phone}`}
                  className="mt-0.5 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-navy-700 hover:underline"
                >
                  <Phone className="size-4" aria-hidden />
                  {vehicle.partner_phone}
                </a>
              </div>
              <div className="min-w-0 rounded-control border border-line px-3.5 py-3">
                <p className="text-xs text-text-secondary">Pickup address</p>
                <p className="break-words text-sm font-bold text-text">{pickupAddress(vehicle)}</p>
              </div>
            </div>
          </Section>

          <Section title="Papers">
            <p className="text-sm text-text-secondary">
              Open each paper and tick it when the details match.
            </p>
            <ul className="divide-y divide-line">
              {vehicle.papers.map((paper) => (
                <PaperRow
                  key={paper.kind}
                  paper={paper}
                  ticked={isTicked(paper)}
                  soon={expiresSoon(paper, now)}
                  onTick={(on) => tick(paper, on)}
                />
              ))}
            </ul>
          </Section>

          {step === "closed" ? failure : null}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              className="max-sm:w-full"
              disabled={!allTicked}
              loading={decide.isPending && step === "closed"}
              loadingLabel="Approving"
              onClick={() =>
                decide.mutate({
                  vehicle,
                  body: { action: "approve", reason: "", message: "" },
                  told: "Vehicle approved. The partner has been told.",
                })
              }
            >
              Approve vehicle
            </Button>
            <Button
              variant="outline"
              className="max-sm:w-full"
              disabled={decide.isPending}
              onClick={() => open("paper")}
            >
              Ask for a new paper
            </Button>
            <Button
              variant="outline"
              className="max-sm:w-full"
              disabled={decide.isPending}
              onClick={() => open("reject")}
            >
              Reject
            </Button>
            {allTicked ? null : (
              <p className="text-xs text-text-secondary">
                Tick all {vehicle.papers.length} papers to approve.
              </p>
            )}
          </div>
        </Card>
      </div>

      {step !== "closed" ? (
        <Dialog
          open
          onOpenChange={close}
          dismissable={!decide.isPending}
          title={step === "reject" ? "Reject this vehicle" : "Ask for a new paper"}
          footer={
            <>
              <Button variant="outline" disabled={decide.isPending} onClick={() => setStep("closed")}>
                Go back
              </Button>
              <Button
                variant={step === "reject" ? "danger" : "primary"}
                disabled={!canSend}
                loading={decide.isPending}
                loadingLabel="Sending"
                onClick={send}
              >
                {step === "reject" ? "Reject vehicle" : "Send request"}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4 pb-3">
            <Choices
              label={step === "reject" ? "Reason" : "Paper"}
              options={
                step === "reject"
                  ? REJECT_REASONS.map((reason) => ({ value: reason, label: reason }))
                  : vehicle.papers.map((paper) => ({ value: paper.kind, label: paper.name }))
              }
              value={choice}
              onChange={setChoice}
            />
            <Field
              label={step === "reject" ? "Message to the partner" : "What is wrong?"}
              required={needsMessage}
            >
              <Textarea
                rows={3}
                maxLength={340}
                value={message}
                placeholder={
                  step === "reject"
                    ? "Say what to fix"
                    : "For example: the policy number is unreadable"
                }
                onChange={(event) => setMessage(event.target.value)}
              />
            </Field>
            {failure}
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
