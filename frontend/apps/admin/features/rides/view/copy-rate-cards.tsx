"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Dialog, Field, Select, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { useServiceAreas } from "@/features/areas/queries";

import { kindLabel } from "../model";
import { useCopyRateCards, type CopyRateCardsResult } from "../queries";
import { vehicleLabel } from "./layout";

const OUTCOME = {
  will_create: { label: "Will be created", tone: "success" },
  created: { label: "Created", tone: "success" },
  exists: { label: "Already there, kept", tone: "neutral" },
} as const;

/**
 * Copy one area's active rate cards to other areas (Rides v2 D9). Choose, preview, then confirm.
 * A card a target area already has is never overwritten. Changing the choice clears the preview,
 * so what is confirmed is always what was shown.
 */
export function CopyRateCardsDialog({ onClose }: { onClose: () => void }) {
  const areas = useServiceAreas();
  const copy = useCopyRateCards();
  const [sourceId, setSourceId] = useState("");
  const [targetIds, setTargetIds] = useState<string[]>([]);
  const [result, setResult] = useState<CopyRateCardsResult | null>(null);

  const choose = (change: () => void) => {
    change();
    setResult(null);
    copy.reset();
  };
  const toggle = (id: string, on: boolean) =>
    choose(() => setTargetIds((old) => (on ? [...old, id] : old.filter((other) => other !== id))));
  const run = (confirm: boolean) =>
    copy.mutate({ sourceAreaId: sourceId, targetAreaIds: targetIds, confirm }, { onSuccess: setResult });

  const ready = sourceId !== "" && targetIds.length > 0;
  const previewing = result !== null && !result.confirmed;
  const done = result?.confirmed === true;
  const others = (areas.data ?? []).filter((area) => area.id !== sourceId);

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !copy.isPending) onClose();
      }}
      title="Copy rate cards to other areas"
      description="Copies the active cards of one area. A card the other area already has is never changed."
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="outline" disabled={copy.isPending} onClick={onClose}>
              Cancel
            </Button>
            {previewing && result.created > 0 ? (
              <Button loading={copy.isPending} loadingLabel="Copying" onClick={() => run(true)}>
                {`Copy ${result.created} ${result.created === 1 ? "card" : "cards"}`}
              </Button>
            ) : (
              <Button disabled={!ready} loading={copy.isPending} loadingLabel="Checking" onClick={() => run(false)}>
                Preview
              </Button>
            )}
          </>
        )
      }
    >
      {areas.isPending ? (
        <Spinner />
      ) : areas.isError ? (
        <p role="alert" className="text-sm text-danger-text">
          {friendlyErrorMessage(areas.error)}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Copy from" required>
            <Select
              value={sourceId}
              placeholder="Choose an area"
              disabled={done}
              onChange={(e) =>
                choose(() => {
                  setSourceId(e.target.value);
                  setTargetIds((old) => old.filter((id) => id !== e.target.value));
                })
              }
            >
              {areas.data.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </Select>
          </Field>

          <fieldset className="flex flex-col gap-2" disabled={done}>
            <legend className="text-sm font-semibold text-text">Copy to</legend>
            {sourceId === "" ? <p className="text-sm text-text-muted">Choose the area to copy from first.</p> : null}
            {others.map((area) => (
              <label key={area.id} className="flex items-center gap-2 text-sm text-text">
                <input
                  type="checkbox"
                  checked={targetIds.includes(area.id)}
                  disabled={sourceId === ""}
                  onChange={(e) => toggle(area.id, e.target.checked)}
                />
                <span className="font-medium">{area.name}</span>
              </label>
            ))}
          </fieldset>

          {result ? (
            <div className="flex flex-col gap-2">
              <p role="status" className="text-sm font-semibold text-text">
                {done
                  ? `Done: ${result.created} created, ${result.skipped} already there.`
                  : result.created === 0
                    ? "Nothing to copy: every card is already there."
                    : `${result.created} to create, ${result.skipped} already there.`}
              </p>
              <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto text-sm">
                {result.cards.map((card) => (
                  <li
                    key={`${card.service_area_id}-${card.kind}-${card.vehicle_type}`}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="text-text">
                      {card.service_area_name} · {vehicleLabel(card.vehicle_type)} · {kindLabel(card.kind)}
                    </span>
                    <Badge tone={OUTCOME[card.outcome].tone}>{OUTCOME[card.outcome].label}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {copy.error ? (
            <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text">
              {friendlyErrorMessage(copy.error)}
            </p>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
