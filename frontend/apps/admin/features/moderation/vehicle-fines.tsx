"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import { FINE_NAMES, type OpsVehicleFine } from "@vsolve/query/vehicle-after";
import { momentOf } from "@vsolve/query/vehicle-booking";
import { REASON_NAMES } from "@vsolve/query/vehicle-return";
import { Button, Card, Field, Input, Textarea, formatMoney } from "@vsolve/ui";
import { useState } from "react";

import { rupeesToPaise } from "@/features/loyalty/coupon-form";

import { decideOpsVehicleFine, fetchOpsVehicleFines } from "./queries";
import { Photos } from "./vehicle-charges";

const KEY = ["ops-vehicle-fines"];

function Fine({ row }: { row: OpsVehicleFine }) {
  const queryClient = useQueryClient();
  const { fine } = row;
  const asked = fine.amount_paise;
  const [amount, setAmount] = useState(String(asked / 100));
  const [note, setNote] = useState("");
  const [wrong, setWrong] = useState(false);
  const decide = useMutation({
    mutationFn: (approved: number) => decideOpsVehicleFine(fine.id, approved, note.trim()),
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
        <p className="font-semibold text-navy-900">{`${FINE_NAMES[fine.kind]} · ${formatMoney(asked)}`}</p>
        <p className="text-sm text-text-secondary">
          {`${row.vehicle_title} · ${row.registration_number} · #${row.reference}`}
        </p>
        <p className="text-sm text-text-secondary">{`Customer: ${row.customer_name}. Partner: ${row.partner_name}.`}</p>
      </div>
      <p className="text-sm text-text">{`${momentOf(fine.occurred_at)} at ${fine.place}`}</p>
      {row.handed_over_at && row.returned_at ? (
        <p className="text-sm text-text-secondary">
          {`The customer had the vehicle from ${momentOf(row.handed_over_at)} to ${momentOf(row.returned_at)}.`}
        </p>
      ) : null}
      <p className="text-sm text-text">{`Customer: ${fine.dispute_note || REASON_NAMES.NO_REPLY}`}</p>
      <Photos title="Proof sent" photos={fine.photos} />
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

/** Disputed fines and tolls. Hidden while there are none. */
export function VehicleFines() {
  const queue = useQuery({ queryKey: KEY, queryFn: fetchOpsVehicleFines });
  const rows = queue.data ?? [];
  if (queue.error) return <p className="text-sm text-danger-text">{friendlyErrorMessage(queue.error)}</p>;
  if (rows.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-xl font-bold text-navy-900">Fines and tolls after return</h1>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.fine.id}>
            <Fine row={row} />
          </li>
        ))}
      </ul>
    </section>
  );
}
