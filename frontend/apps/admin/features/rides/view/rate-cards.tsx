"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Dialog, EmptyState, ErrorState, Field, Input, Select, Spinner } from "@vsolve/ui";
import { Copy, Pencil, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  KIND_FILTERS,
  KIND_VEHICLES,
  PARCEL_DEFAULTS,
  RATE_KINDS,
  SIZE_LABEL_MAX,
  VEHICLE_TYPES,
  areasOf,
  changedParcelLimits,
  changedRates,
  fareText,
  fromInput,
  gramsToKg,
  kgToGrams,
  kindLabel,
  limitsText,
  rateFields,
  rateForm,
  readParcelLimits,
  readRates,
  type KindFilterKey,
  type RateForm,
} from "../model";
import { useRateCards, useSaveRateCard, type RideRateCard } from "../queries";
import { CopyRateCardsDialog } from "./copy-rate-cards";
import { FilterGroup, Table, Td, Th, Toolbar, vehicleLabel } from "./layout";

const SHOW_OPTIONS = [
  { key: "active", label: "Active" },
  { key: "all", label: "All versions" },
] as const;

type ShowKey = (typeof SHOW_OPTIONS)[number]["key"];

type Editing = { card: RideRateCard } | { card: null };

/** What is wrong with each box, worked out with the same rules the save uses, to show under that box. */
type Problems = Partial<Record<string, string>>;

const UNIT_HINT = {
  rupees: "Enter an amount in rupees, 0 or more.",
  metres: "Enter whole metres, 0 or more.",
  minutes: "Enter whole minutes, 0 or more.",
  km: "Enter whole km, 0 or more.",
} as const;

function boxProblems(
  form: RateForm,
  kind: string,
  card: RideRateCard | null,
  weightKg: string,
  size: string,
): Problems {
  const problems: Problems = {};
  const parcel = kind === "PARCEL";
  for (const { key, unit, optional } of rateFields(kind)) {
    if (optional && !form[key].trim()) {
      // An edit keeps the packages the card has: a package stops only with a new card.
      if (card?.[key] != null) problems[key] = "To stop offering a package, switch the card off and add a new one.";
      continue;
    }
    if (fromInput(form[key], unit) === null) problems[key] = UNIT_HINT[unit];
  }
  if (parcel) {
    if (kgToGrams(weightKg) === null) problems.weight = "Enter a weight above 0 kg.";
    if (!size.trim()) problems.size = "Say what size fits, for example 40 x 30 x 20 cm.";
    else if (size.trim().length > SIZE_LABEL_MAX) problems.size = `Keep it to ${SIZE_LABEL_MAX} characters.`;
  }
  return problems;
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <legend className="sr-only">{title}</legend>
      <div>
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        {hint ? <p className="text-xs text-text-secondary">{hint}</p> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function RateCardDialog({
  editing,
  areas,
  onClose,
}: {
  editing: Editing;
  areas: { id: string; name: string }[];
  onClose: () => void;
}) {
  const save = useSaveRateCard();
  const card = editing.card;
  const [form, setForm] = useState<RateForm>(() => rateForm(card));
  const [areaId, setAreaId] = useState("");
  const [vehicle, setVehicle] = useState("");
  // What the card is for: fixed for an existing card, chosen for a new one.
  const [kind, setKind] = useState<RideRateCard["kind"]>(card?.kind ?? "RIDE");
  const parcel = kind === "PARCEL";
  const [weightKg, setWeightKg] = useState(card?.max_parcel_weight_grams ? gramsToKg(card.max_parcel_weight_grams) : "");
  const [size, setSize] = useState(card?.parcel_size_label ?? "");
  const [problems, setProblems] = useState<Problems>({});
  const [problem, setProblem] = useState<string | null>(null);

  /** A box's message goes as soon as it is changed again. */
  function clear(key: string) {
    setProblems((old) => (old[key] ? { ...old, [key]: undefined } : old));
  }

  // A new parcel card starts from the defaults for the vehicle (D5), which Operations may change.
  function chooseVehicle(next: string) {
    setVehicle(next);
    clear("vehicle");
    const defaults = PARCEL_DEFAULTS[next];
    if (parcel && defaults) {
      setWeightKg(defaults.weightKg);
      setSize(defaults.size);
      clear("weight");
      clear("size");
    }
  }

  function chooseKind(next: RideRateCard["kind"]) {
    setKind(next);
    setProblems({});
    // Each kind has its own vehicles (D3): one the new kind does not take is cleared.
    if (!(KIND_VEHICLES[next] ?? []).includes(vehicle)) setVehicle("");
  }

  function submit() {
    const found = boxProblems(form, kind, card, weightKg, size);
    if (!card && !areaId) found.area = "Choose an area.";
    if (!card && !vehicle) found.vehicle = "Choose a vehicle.";
    setProblems(found);
    if (Object.values(found).some(Boolean)) return setProblem(null);

    const read = readRates(form, kind);
    if ("error" in read) return setProblem(read.error);
    const limits = parcel ? readParcelLimits(weightKg, size) : null;
    if (limits && "error" in limits) return setProblem(limits.error);
    if (card) {
      const changed: Record<string, number | string> = { ...changedRates(card, read.rates) };
      if (limits) Object.assign(changed, changedParcelLimits(card, limits.limits));
      if (Object.keys(changed).length === 0) return setProblem("Nothing changed.");
      setProblem(null);
      save.mutate({ cardId: card.id, body: changed }, { onSuccess: onClose });
      return;
    }
    setProblem(null);
    save.mutate(
      {
        body: {
          service_area_id: areaId,
          vehicle_type: vehicle as RideRateCard["vehicle_type"],
          kind,
          ...read.rates,
          ...(limits ? limits.limits : {}),
        },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog
      open
      closeButtonOnly
      onOpenChange={(next) => {
        if (!next && !save.isPending) onClose();
      }}
      title={
        card
          ? `Edit ${card.service_area_name} · ${vehicleLabel(card.vehicle_type)}${kind === "RIDE" ? "" : ` · ${kindLabel(kind)}`}`
          : "Add a rate card"
      }
      description={
        card
          ? "Saving makes a new version. New quotes use it at once; quotes already given keep their price."
          : parcel
            ? "Customers here can send parcels with this vehicle as soon as it is saved."
            : "Riders here can book this vehicle as soon as it is saved."
      }
      footer={
        <Button loading={save.isPending} loadingLabel="Saving" onClick={submit}>
          {card ? "Save new version" : "Add card"}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {card ? null : (
          <Section title="Card" hint="Where and for what this fare applies.">
            <Field label="For" required className="sm:col-span-2">
              <Select value={kind} onChange={(e) => chooseKind(e.target.value as RideRateCard["kind"])}>
                {RATE_KINDS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Area" required error={problems.area}>
              <Select
                value={areaId}
                placeholder="Choose an area"
                onChange={(e) => {
                  setAreaId(e.target.value);
                  clear("area");
                }}
              >
                {areas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Vehicle" required error={problems.vehicle}>
              <Select value={vehicle} placeholder="Choose a vehicle" onChange={(e) => chooseVehicle(e.target.value)}>
                {VEHICLE_TYPES.filter((type) => (KIND_VEHICLES[kind] ?? []).includes(type.code)).map((type) => (
                  <option key={type.code} value={type.code}>
                    {type.label}
                  </option>
                ))}
              </Select>
            </Field>
          </Section>
        )}

        <Section
          title="Fare"
          hint={
            kind === "RENTAL"
              ? "Amounts in rupees, time in minutes. Leave a package empty if this vehicle doesn't offer it."
              : kind === "OUTSTATION"
                ? "Amounts in rupees, time in minutes."
                : "Amounts in rupees, distance in metres, time in minutes."
          }
        >
          {rateFields(kind).map(({ key, label, optional }) => (
            <Field key={key} label={label} required={!optional} error={problems[key]}>
              <Input
                inputMode="decimal"
                value={form[key]}
                onChange={(e) => {
                  setForm((old) => ({ ...old, [key]: e.target.value }));
                  clear(key);
                }}
              />
            </Field>
          ))}
        </Section>

        {parcel ? (
          <Section title="Parcel limits" hint="Shown to customers before they confirm.">
            <Field label="Max weight (kg)" required description="The heaviest item this vehicle takes." error={problems.weight}>
              <Input
                inputMode="decimal"
                value={weightKg}
                onChange={(e) => {
                  setWeightKg(e.target.value);
                  clear("weight");
                }}
              />
            </Field>
            <Field label="Size" required description="For example 40 x 30 x 20 cm." error={problems.size}>
              <Input
                value={size}
                maxLength={SIZE_LABEL_MAX}
                onChange={(e) => {
                  setSize(e.target.value);
                  clear("size");
                }}
              />
            </Field>
          </Section>
        ) : null}

        {problem || save.error ? (
          <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text">
            {problem ?? friendlyErrorMessage(save.error)}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

function SwitchOff({ card, onClose }: { card: RideRateCard; onClose: () => void }) {
  const save = useSaveRateCard();
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !save.isPending) onClose();
      }}
      title={`Switch off ${card.kind === "RIDE" ? "" : `${kindLabel(card.kind)} · `}${vehicleLabel(card.vehicle_type)} in ${card.service_area_name}?`}
      description={
        card.kind === "PARCEL"
          ? "Customers here stop seeing Pick up & Drop for this vehicle at once. Parcels already booked go ahead. Add a new card to switch it back on."
          : "Riders here stop seeing this vehicle at once. Rides already booked go ahead. Add a new card to switch it back on."
      }
      footer={
        <>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>
            Keep it on
          </Button>
          <Button
            variant="danger"
            loading={save.isPending}
            loadingLabel="Switching off"
            onClick={() => save.mutate({ cardId: card.id, body: { is_active: false } }, { onSuccess: onClose })}
          >
            Switch off
          </Button>
        </>
      }
    >
      {save.error ? (
        <p role="alert" className="text-sm text-danger-text">
          {friendlyErrorMessage(save.error)}
        </p>
      ) : null}
    </Dialog>
  );
}

/** On for the card in use. Switching off is one way: a fare comes back only as a new card. */
function ActiveSwitch({ label, on, onSwitchOff }: { label: string; on: boolean; onSwitchOff: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={on ? "Switch off" : "Switched off. Add a new card to bring it back."}
      disabled={!on}
      onClick={onSwitchOff}
      className="inline-flex h-9 w-11 shrink-0 items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed"
    >
      <span className={`flex h-6 w-11 rounded-full p-0.5 transition-colors ${on ? "justify-end bg-action" : "bg-line-strong"}`}>
        <span className="size-5 rounded-full bg-surface shadow" />
      </span>
    </button>
  );
}

/** Fares per area and vehicle. An edit is a new version, so past quotes and rides keep theirs. */
export function RateCards() {
  const cards = useRateCards();
  const [show, setShow] = useState<ShowKey>("active");
  const showAll = show === "all";
  const [kindKey, setKindKey] = useState<KindFilterKey>("all");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [switching, setSwitching] = useState<RideRateCard | null>(null);
  const [copying, setCopying] = useState(false);

  if (cards.isPending) return <Spinner />;
  if (cards.isError) {
    return (
      <ErrorState
        title="We couldn't load rate cards"
        message={friendlyErrorMessage(cards.error)}
        actionLabel="Try again"
        onAction={() => void cards.refetch()}
      />
    );
  }

  const kindFilter = KIND_FILTERS.find((k) => k.key === kindKey)?.kind ?? "";
  const vehicleOrder = (code: string) => VEHICLE_TYPES.findIndex((type) => type.code === code);
  const kindOrder = (code: string) => RATE_KINDS.findIndex((kind) => kind.code === code);
  // Grouped by vehicle, then kind (Taxi brief §7.1).
  const shown = cards.data
    .filter((card) => (showAll || card.is_active) && (kindFilter === "" || (card.kind ?? "RIDE") === kindFilter))
    .sort(
      (a, b) =>
        a.service_area_name.localeCompare(b.service_area_name) ||
        vehicleOrder(a.vehicle_type) - vehicleOrder(b.vehicle_type) ||
        kindOrder(a.kind) - kindOrder(b.kind) ||
        b.version - a.version,
    );
  const areas = areasOf(cards.data);

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        action={
          areas.length > 0 ? (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" icon={<Copy className="size-4" aria-hidden />} onClick={() => setCopying(true)}>
                Copy to areas
              </Button>
              <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing({ card: null })}>
                Add rate card
              </Button>
            </div>
          ) : null
        }
      >
        <FilterGroup label="Show" options={SHOW_OPTIONS} value={show} onChange={setShow} />
        <FilterGroup label="Type" options={KIND_FILTERS} value={kindKey} onChange={setKindKey} />
      </Toolbar>

      {shown.length === 0 ? (
        <EmptyState title="No rate cards" description="Run the rides seed command to create the first areas and cards." />
      ) : (
        <Table
          head={
            <>
              <Th>Area</Th>
              <Th>Vehicle</Th>
              <Th>Fare</Th>
              <Th>Active</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </>
          }
        >
          {shown.map((card) => {
            const name = `${vehicleLabel(card.vehicle_type)} ${kindLabel(card.kind)} in ${card.service_area_name}`;
            // The last part of every fare is the waiting charge: it goes on its own, quieter line.
            const fare = fareText(card).split(" · ");
            const waiting = fare.pop();
            return (
              <tr key={card.id} className="hover:bg-surface-sunken">
                <Td className="whitespace-nowrap font-medium text-text">
                  <div className="flex min-h-9 items-center">{card.service_area_name}</div>
                </Td>
                <Td className="whitespace-nowrap">
                  <div className="font-semibold text-text">{vehicleLabel(card.vehicle_type)}</div>
                  <div className="text-xs text-text-secondary">{kindLabel(card.kind)}</div>
                  {card.kind === "PARCEL" ? <div className="text-xs text-text-muted">{limitsText(card)}</div> : null}
                </Td>
                <Td className="w-full">
                  <div className="text-text">{fare.join(" · ")}</div>
                  <div className="mt-0.5 text-xs text-text-secondary">{waiting}</div>
                </Td>
                <Td>
                  <div className="flex min-h-9 items-center gap-2">
                    <ActiveSwitch label={`${name} active`} on={card.is_active} onSwitchOff={() => setSwitching(card)} />
                    <span className="text-xs tabular-nums text-text-muted" title={`Version ${card.version}`}>
                      v{card.version}
                    </span>
                  </div>
                </Td>
                <Td>
                  {card.is_active ? (
                    <div className="flex justify-end">
                      <Button size="sm" variant="ghost" aria-label="Edit" title="Edit" onClick={() => setEditing({ card })}>
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                    </div>
                  ) : null}
                </Td>
              </tr>
            );
          })}
        </Table>
      )}

      {editing ? <RateCardDialog editing={editing} areas={areas} onClose={() => setEditing(null)} /> : null}
      {copying ? <CopyRateCardsDialog onClose={() => setCopying(false)} /> : null}
      {switching ? <SwitchOff card={switching} onClose={() => setSwitching(null)} /> : null}
    </div>
  );
}
