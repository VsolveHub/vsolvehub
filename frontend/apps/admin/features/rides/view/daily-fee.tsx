"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Dialog, ErrorState, Input, Spinner, formatMoney } from "@vsolve/ui";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { VEHICLE_TYPES, fromInput, toInput } from "../model";
import { useFeeSlabs, useReplaceFeeSlabs, type FeeSlab, type VehicleType } from "../queries";
import { Table, Td, Th } from "./layout";

/** The server takes at most this many slabs for one vehicle. */
const MAX_SLABS = 50;

interface SlabRow {
  from: string;
  fee: string;
}

/** The headings and every row share one grid, so the boxes line up. */
const ROW_GRID = "grid grid-cols-[1fr_1fr_2.75rem] items-start gap-x-3";

type RowProblems = Partial<Record<keyof SlabRow, string>>;

/** One amount in a slab row. The column heading names it on screen, so the full name is for screen readers. */
function AmountInput({
  label,
  value,
  error,
  onChange,
}: {
  label: string;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const errorId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Input
        inputMode="decimal"
        required
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SlabsDialog({
  vehicle,
  slabs,
  onClose,
}: {
  vehicle: { code: VehicleType; label: string };
  slabs: FeeSlab[];
  onClose: () => void;
}) {
  const save = useReplaceFeeSlabs();
  const [rows, setRows] = useState<SlabRow[]>(
    slabs.length > 0
      ? slabs.map((slab) => ({ from: toInput(slab.from_paise, "rupees"), fee: toInput(slab.fee_paise, "rupees") }))
      : [{ from: "", fee: "" }],
  );
  // One entry per row. All of them go as soon as a row changes, because rows are checked together.
  const [problems, setProblems] = useState<RowProblems[]>([]);

  function change(next: SlabRow[]) {
    setRows(next);
    setProblems([]);
  }

  function edit(index: number, patch: Partial<SlabRow>) {
    change(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function submit() {
    const values = rows.map((row) => ({ from: fromInput(row.from, "rupees"), fee: fromInput(row.fee, "rupees") }));
    const found = values.map(({ from, fee }, index): RowProblems => {
      const problem: RowProblems = {};
      if (from === null) problem.from = "Enter the earnings in rupees.";
      else if (values.findIndex((other) => other.from === from) < index) {
        problem.from = "Another slab starts at this amount.";
      }
      if (fee === null) problem.fee = "Enter the fee in rupees.";
      else if (fee > 0 && fee < 100) problem.fee = "A fee is ₹0 or at least ₹1.";
      return problem;
    });
    setProblems(found);
    if (found.some((problem) => Object.keys(problem).length > 0)) return;
    const body = values.flatMap(({ from, fee }) =>
      from === null || fee === null ? [] : [{ from_paise: from, fee_paise: fee }],
    );
    save.mutate({ vehicleType: vehicle.code, slabs: body }, { onSuccess: onClose });
  }

  return (
    <Dialog
      open
      closeButtonOnly
      onOpenChange={(next) => {
        if (!next && !save.isPending) onClose();
      }}
      title={`Daily fee for ${vehicle.label}`}
      description="Applies from today's earnings. Fees already worked out don't change."
      footer={
        <Button loading={save.isPending} loadingLabel="Saving" onClick={submit}>
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {rows.length === 0 ? (
          <p className="text-sm text-text-secondary">No slabs. Captains with this vehicle will pay no fee.</p>
        ) : (
          <div aria-hidden className={`${ROW_GRID} text-xs font-semibold text-text-secondary`}>
            <span>Earned at least (₹)</span>
            <span>Fee (₹)</span>
          </div>
        )}
        {rows.map((row, index) => (
          <div key={index} className={ROW_GRID}>
            <AmountInput
              label={`Earned at least (₹), slab ${index + 1}`}
              value={row.from}
              error={problems[index]?.from}
              onChange={(from) => edit(index, { from })}
            />
            <AmountInput
              label={`Fee (₹), slab ${index + 1}`}
              value={row.fee}
              error={problems[index]?.fee}
              onChange={(fee) => edit(index, { fee })}
            />
            <Button
              size="sm"
              variant="ghost"
              className="min-h-11"
              aria-label={`Remove slab ${index + 1}`}
              title="Remove"
              onClick={() => change(rows.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          icon={<Plus className="size-4" aria-hidden />}
          disabled={rows.length >= MAX_SLABS}
          onClick={() => change([...rows, { from: "", fee: "" }])}
        >
          Add slab
        </Button>
        {save.error ? (
          <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text">
            {friendlyErrorMessage(save.error)}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

/** "₹100 to ₹200", or "₹200 and above" for the last slab: each one runs until the next starts. */
function rangeText(slab: FeeSlab, next: FeeSlab | undefined): string {
  const from = formatMoney(slab.from_paise);
  return next ? `${from} to ${formatMoney(next.from_paise)}` : `${from} and above`;
}

/** What captains pay for each day they earn, by vehicle. A vehicle with no slabs pays nothing. */
export function DailyFee() {
  const slabs = useFeeSlabs();
  const [editing, setEditing] = useState<(typeof VEHICLE_TYPES)[number] | null>(null);

  if (slabs.isPending) return <Spinner />;
  if (slabs.isError) {
    return (
      <ErrorState
        title="We couldn't load the daily fee"
        message={friendlyErrorMessage(slabs.error)}
        actionLabel="Try again"
        onAction={() => void slabs.refetch()}
      />
    );
  }

  const slabsOf = (code: VehicleType) => slabs.data.filter((slab) => slab.vehicle_type === code);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-secondary">
        Captains pay this the next day, before they can go on duty. Where two ranges meet, the higher one applies.
      </p>
      <Table
        head={
          <>
            <Th>Vehicle</Th>
            <Th>Fee by the day&apos;s earnings</Th>
            <Th>
              <span className="sr-only">Actions</span>
            </Th>
          </>
        }
      >
        {VEHICLE_TYPES.map((vehicle) => {
          const own = slabsOf(vehicle.code);
          return (
            <tr key={vehicle.code} className="hover:bg-surface-sunken">
              <Td className="w-48 font-medium text-text">
                <div className="flex min-h-9 items-center">{vehicle.label}</div>
              </Td>
              <Td>
                {own.length === 0 ? (
                  <div className="flex min-h-9 items-center text-text-secondary">No fee</div>
                ) : (
                  <ul className="flex min-h-9 flex-wrap items-center gap-2">
                    {own.map((slab, index) => (
                      <li
                        key={slab.from_paise}
                        className="whitespace-nowrap rounded-full border border-line px-3 py-1 text-text-secondary"
                      >
                        {rangeText(slab, own[index + 1])}:{" "}
                        <span className="font-semibold text-text">
                          {slab.fee_paise === 0 ? "no fee" : formatMoney(slab.fee_paise)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Td>
              <Td>
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Edit ${vehicle.label}`}
                    title="Edit"
                    onClick={() => setEditing(vehicle)}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                </div>
              </Td>
            </tr>
          );
        })}
      </Table>
      {editing ? (
        <SlabsDialog vehicle={editing} slabs={slabsOf(editing.code)} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}
