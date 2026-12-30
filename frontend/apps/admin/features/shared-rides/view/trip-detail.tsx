"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Spinner, cn, formatMoney, useToast } from "@vsolve/ui";
import { ShieldAlert } from "lucide-react";
import { useState } from "react";

import { Stacked, Table, Td, Th } from "@/features/rides/view/layout";

import { BOOKING_STATUS, RIDE_STATUS, hasEnded, isMoving, many, sideLabel, timeText, whenText } from "../ops-model";
import {
  useCancelTrip,
  useSharedTrip,
  useUnlockPin,
  type SharedPassenger,
  type SharedSos,
  type SharedTrip,
} from "../ops-queries";
import { CallButton, DecisionDialog, DetailHead, Line, LoadProblem, Section, StatusBadge } from "./parts";
import { ResolveSos } from "./sos";

const STOP_USE: Record<string, string> = { PICKUP: "Pickup only", DROP: "Drop-off only" };

function CancelTrip({ trip, onClose }: { trip: SharedTrip; onClose: () => void }) {
  const cancel = useCancelTrip(trip.id);
  const { notify } = useToast();
  const refund = trip.refund_if_cancelled_paise;
  const going = trip.passengers.filter((one) => one.status === "BOOKED" || one.status === "ON_BOARD");

  return (
    <DecisionDialog
      title="Cancel this trip?"
      description={`${trip.from_town} → ${trip.to_town} · ${whenText(trip.departs_at)}`}
      noteHint="Everyone on the trip will see this."
      noteMax={240}
      confirmLabel="Cancel trip"
      keepLabel="Keep the trip"
      danger
      command={cancel}
      onClose={onClose}
      onConfirm={(reason) =>
        cancel.mutate(reason, {
          onSuccess: () => {
            notify(refund ? `Trip cancelled. ${formatMoney(refund)} is being refunded.` : "Trip cancelled.");
            onClose();
          },
        })
      }
    >
      <dl>
        <Line label="Passengers to refund">{going.length ? going.map((one) => one.person.name).join(", ") : "None"}</Line>
        <Line label="Refunds">{formatMoney(refund)}</Line>
      </dl>
      {isMoving(trip.status) ? (
        <p className="rounded-lg bg-warning-surface px-3 py-2 text-sm text-warning-text">
          This trip has started. Call the driver before you cancel it.
        </p>
      ) : null}
    </DecisionDialog>
  );
}

function UnlockPin({ passenger, onClose }: { passenger: SharedPassenger; onClose: () => void }) {
  const unlock = useUnlockPin();
  const { notify } = useToast();
  return (
    <DecisionDialog
      title={`Unlock the PIN for ${passenger.person.name}?`}
      description="The driver typed a wrong PIN too many times. Call the passenger first and check who they are."
      confirmLabel="Unlock PIN"
      command={unlock}
      onClose={onClose}
      onConfirm={() =>
        unlock.mutate(passenger.id, {
          onSuccess: () => {
            notify("PIN unlocked. The driver can try again.");
            onClose();
          },
        })
      }
    />
  );
}

function SosBar({ sos, onResolve }: { sos: SharedSos; onResolve: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-line bg-danger-surface p-4 text-sm text-danger-text"
    >
      <span className="flex items-center gap-2">
        <ShieldAlert aria-hidden className="size-5 shrink-0" />
        <span>
          <b>{sos.raised_by.name} raised an SOS</b> at {timeText(sos.created_at)}
        </span>
      </span>
      <span className="flex flex-wrap gap-2">
        <CallButton name={sos.raised_by.name} phone={sos.raised_by.phone_number} />
        <Button size="sm" variant="danger" onClick={onResolve}>
          Resolve
        </Button>
      </span>
    </div>
  );
}

function SeatBar({ booked, offered }: { booked: number; offered: number }) {
  return (
    <p className="flex items-center gap-1 py-2 text-xs text-text-secondary">
      {Array.from({ length: offered }, (_, index) => (
        <i
          key={index}
          aria-hidden
          className={cn("h-1.5 w-5 rounded-full", index < booked ? "bg-action" : "bg-line-strong")}
        />
      ))}
      <span className="ml-1">
        {booked} of {offered} booked
      </span>
    </p>
  );
}

function StopsAndSeats({ trip }: { trip: SharedTrip }) {
  return (
    <ol className="flex flex-col">
      {trip.stops.map((stop, index) => {
        const section = trip.sections[index];
        const use = STOP_USE[stop.use];
        return (
          <li key={stop.id}>
            <div className="flex items-start justify-between gap-3 text-sm">
              <div className="min-w-0">
                <Stacked main={stop.town} sub={use ? `${stop.meeting_point} · ${use}` : stop.meeting_point} />
              </div>
              <div className="shrink-0 text-right">
                <div className="font-medium text-text">{timeText(stop.planned_at)}</div>
                {stop.arrived_at ? (
                  <div className="mt-0.5 text-xs text-text-secondary">Arrived {timeText(stop.arrived_at)}</div>
                ) : null}
              </div>
            </div>
            {section ? <SeatBar booked={section.seats_booked} offered={trip.seats_offered} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

function PassengerRow({ passenger, onUnlock }: { passenger: SharedPassenger; onUnlock: () => void }) {
  const { boarded_seats: boarded, seats, children } = passenger;
  const notes = [
    boarded !== null && boarded !== seats ? `${boarded} boarded` : null,
    children ? many(children, "child", "children") : null,
  ].filter(Boolean);
  return (
    <tr>
      <Td>
        <Stacked main={passenger.person.name} sub={passenger.code} />
      </Td>
      <Td>
        {passenger.from_town} → {passenger.to_town}
      </Td>
      <Td>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge shown={BOOKING_STATUS[passenger.status]} />
          {passenger.refunded ? <Badge tone="info">Refunded</Badge> : null}
          {passenger.pin_locked ? <Badge tone="danger">PIN locked</Badge> : null}
        </div>
      </Td>
      <Td>
        <Stacked main={seats} sub={notes.length ? notes.join(" · ") : undefined} />
      </Td>
      <Td numeric>
        <Stacked
          main={formatMoney(passenger.fare_paise + passenger.platform_fee_paise)}
          sub={`${formatMoney(passenger.fare_paise)} + ${formatMoney(passenger.platform_fee_paise)} fee`}
        />
      </Td>
      <Td>
        <div className="flex flex-wrap justify-end gap-2">
          {passenger.pin_locked ? (
            <Button size="sm" onClick={onUnlock}>
              Unlock PIN
            </Button>
          ) : null}
          <CallButton name={passenger.person.name} phone={passenger.person.phone_number} />
          {passenger.traveller_phone ? <CallButton name="Traveller" phone={passenger.traveller_phone} /> : null}
        </div>
      </Td>
    </tr>
  );
}

/** One shared trip: the car, the seats on each part, who is on it, and what happened. */
export function SharedTripDetail({ rideId }: { rideId: string }) {
  const query = useSharedTrip(rideId);
  const [cancelling, setCancelling] = useState(false);
  const [unlocking, setUnlocking] = useState<SharedPassenger | null>(null);
  const [resolving, setResolving] = useState<SharedSos | null>(null);

  if (query.isPending) return <Spinner />;
  if (!query.data) return <LoadProblem what="this trip" error={query.error} onRetry={query.refetch} />;
  const trip = query.data;

  return (
    <div className="flex flex-col gap-4">
      <DetailHead
        title={`${trip.from_town} → ${trip.to_town}`}
        badges={
          <>
            <StatusBadge shown={RIDE_STATUS[trip.status]} />
            {trip.women_only ? <Badge tone="info">Women only</Badge> : null}
          </>
        }
        sub={`${trip.code} · ${whenText(trip.departs_at)}`}
        actions={
          hasEnded(trip.status) ? null : (
            <Button variant="danger" onClick={() => setCancelling(true)}>
              Force cancel
            </Button>
          )
        }
      />
      {query.isError ? (
        // The trip stays on screen: a failed refresh is no reason to lose the phone numbers.
        <p role="status" className="rounded-lg bg-warning-surface px-3 py-2 text-sm text-warning-text">
          {friendlyErrorMessage(query.error)} You are seeing the last details we loaded.
        </p>
      ) : null}
      {trip.open_sos.map((sos) => (
        <SosBar key={sos.id} sos={sos} onResolve={() => setResolving(sos)} />
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Driver and car">
          <div className="flex items-center gap-3 text-sm">
            {trip.car_photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed photo link
              <img src={trip.car_photo_url} alt={trip.car_name} className="h-14 w-20 rounded-lg object-cover" />
            ) : null}
            <div className="min-w-0">
              <Stacked main={trip.driver.name} sub={`${trip.car_colour} ${trip.car_name} · ${trip.car_registration}`} />
            </div>
          </div>
          <dl>
            <Line label="Booking">{trip.instant ? "Instant" : "Driver approves each request"}</Line>
            <Line label="Seats offered">{trip.seats_offered}</Line>
            <Line label="Pets">{trip.pets ? "Allowed" : "Not allowed"}</Line>
            <Line label="Smoking">{trip.smoking ? "Allowed" : "Not allowed"}</Line>
            <Line label="Large bags">{trip.large_bags ? "Allowed" : "Not allowed"}</Line>
            <Line label="Driver earns">{formatMoney(trip.driver_earns_paise)}</Line>
            {trip.meeting_note ? <Line label="Driver's note">{trip.meeting_note}</Line> : null}
            {trip.cancelled_by ? (
              <Line label="Cancelled by">
                {[sideLabel(trip.cancelled_by), trip.cancel_reason].filter(Boolean).join(" · ")}
              </Line>
            ) : null}
          </dl>
          <div>
            <CallButton name={trip.driver.name} phone={trip.driver.phone_number} />
          </div>
        </Section>
        <Section title="Stops and seats">
          <StopsAndSeats trip={trip} />
        </Section>
      </div>

      <Section title="Passengers and payments">
        {trip.passengers.length === 0 ? (
          <p className="text-sm text-text-secondary">No seats booked yet.</p>
        ) : (
          <Table
            head={
              <>
                <Th>Passenger</Th>
                <Th>From and to</Th>
                <Th>Status</Th>
                <Th>Seats</Th>
                <Th numeric>Price</Th>
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              </>
            }
          >
            {trip.passengers.map((passenger) => (
              <PassengerRow key={passenger.id} passenger={passenger} onUnlock={() => setUnlocking(passenger)} />
            ))}
          </Table>
        )}
      </Section>

      <Section title="What happened">
        <ol className="flex flex-col gap-2 text-sm">
          {trip.history.map((step, index) => (
            <li key={`${step.at}-${index}`} className="flex flex-wrap gap-x-3">
              <time dateTime={step.at} className="w-44 shrink-0 text-text-secondary">
                {whenText(step.at)}
              </time>
              <span className="font-medium text-text">
                {step.event}
                {step.about ? ` · ${step.about}` : ""}
              </span>
              <span className="text-text-secondary">by {step.by ?? sideLabel(step.side)}</span>
            </li>
          ))}
        </ol>
      </Section>

      {cancelling ? <CancelTrip trip={trip} onClose={() => setCancelling(false)} /> : null}
      {unlocking ? <UnlockPin passenger={unlocking} onClose={() => setUnlocking(null)} /> : null}
      {resolving ? <ResolveSos sos={resolving} onClose={() => setResolving(null)} /> : null}
    </div>
  );
}
