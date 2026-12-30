"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { CHARGE_NAMES, REASON_NAMES, type OpsVehicleCharge } from "@vsolve/query/vehicle-return";
import { Button, Card, EmptyState, Field, Input, Textarea, formatMoney } from "@vsolve/ui";
import { useState } from "react";

import { rupeesToPaise } from "@/features/loyalty/coupon-form";

import { decideOpsVehicleCharge, fetchOpsVehicleCharges } from "./queries";

const KEY = ["ops-vehicle-charges"];

export function Photos({ title, photos }: { title: string; photos: readonly Schemas["ConditionPhoto"][] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-semibold text-navy-900">{title}</p>
      {photos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {photos.map((photo) => (
            <li key={photo.id}>
              {photo.url ? (
                <a href={photo.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.url}
                    alt={`${title}: ${photo.taken_by === "CUSTOMER" ? "customer" : "partner"} photo`}
                    className="aspect-square w-full rounded-card object-cover"
                  />
                </a>
              ) : (
                <p className="text-sm text-text-secondary">Photo not available.</p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-secondary">No photos.</p>
      )}
    </div>
  );
}

const reading = (record: OpsVehicleCharge["before"]): string =>
  record ? `${record.odometer_km.toLocaleString("en-IN")} km, fuel ${record.fuel_percent}%` : "Not recorded";

function Claim({ row }: { row: OpsVehicleCharge }) {
  const queryClient = useQueryClient();
  const { charge } = row;
  const asked = charge.amount_paise;
  const [amount, setAmount] = useState(String(asked / 100));
  const [note, setNote] = useState("");
  const [wrong, setWrong] = useState(false);
  const decide = useMutation({
    mutationFn: (approved: number) => decideOpsVehicleCharge(charge.id, approved, note.trim()),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }),
  });

  const approve = () => {
    const paise = rupeesToPaise(amount);
    const bad = paise === null || paise > asked;
    setWrong(bad);
    if (!bad) decide.mutate(paise);
  };

  return (
    <Card padding="md" className="flex flex-col gap-3">
      <div>
        <p className="font-semibold text-navy-900">
          {`${CHARGE_NAMES[charge.kind]} · ${formatMoney(asked)}`}
        </p>
        <p className="text-sm text-text-secondary">
          {`${row.vehicle_title} · ${row.registration_number} · #${row.reference}`}
        </p>
        <p className="text-sm text-text-secondary">
          {`Customer: ${row.customer_name}. Partner: ${row.partner_name}. Deposit ${formatMoney(row.deposit_paise)}.`}
        </p>
      </div>
      {charge.note ? <p className="text-sm text-text">{`Partner: ${charge.note}`}</p> : null}
      <p className="text-sm text-text">
        {`Customer: ${REASON_NAMES[charge.dispute_reason] ?? "Disputed"}${charge.dispute_note ? `. ${charge.dispute_note}` : ""}`}
      </p>
      <p className="text-sm text-text-secondary">
        {`At handover: ${reading(row.before)}. At return: ${reading(row.after)}.`}
      </p>
      <Photos title="Proof sent" photos={charge.evidence} />
      <Photos title="At handover" photos={row.before?.photos ?? []} />
      <Photos title="At return" photos={row.after?.photos ?? []} />
      <Field label="Amount to approve · ₹" error={wrong ? `Enter up to ${formatMoney(asked)}.` : undefined}>
        <Input
          inputMode="decimal"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
            setWrong(false);
          }}
        />
      </Field>
      <Field label="Note to both sides">
        <Textarea maxLength={480} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      {decide.error ? (
        <p role="alert" className="text-sm text-danger-text">
          {friendlyErrorMessage(decide.error)}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={decide.isPending} onClick={approve}>
          Approve amount
        </Button>
        <Button variant="danger" disabled={decide.isPending} onClick={() => decide.mutate(0)}>
          Dismiss charge
        </Button>
      </div>
    </Card>
  );
}

export function VehicleCharges() {
  const queue = useQuery({ queryKey: KEY, queryFn: fetchOpsVehicleCharges });
  const rows = queue.data ?? [];
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h1 className="text-xl font-bold text-navy-900">Vehicle charges</h1>
        <p className="text-sm text-text-secondary">
          The customer disputed these, or did not reply in time. The deposit stays held until every
          charge on the booking is decided.
        </p>
      </div>
      {queue.isLoading ? <p className="text-sm text-text-secondary">Loading charges…</p> : null}
      {queue.error ? <p className="text-sm text-danger-text">{friendlyErrorMessage(queue.error)}</p> : null}
      {queue.data && rows.length === 0 ? (
        <EmptyState
          title="No vehicle charges waiting"
          description="A disputed charge shows up here with both sets of photos."
        />
      ) : null}
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.charge.id}>
            <Claim row={row} />
          </li>
        ))}
      </ul>
    </section>
  );
}
