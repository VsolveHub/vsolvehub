"use client";

import { ApiRequestError } from "@vsolve/api-client";
import {
  daysEffective,
  describeError,
  publishRefusalFor,
  rateCardAddOns,
  rateCardComponents,
  rateCardInclusions,
  rateCardHistories,
  rateCardTotals,
  type OperationsRateCard,
  type PublishRefusal,
  type RateCardHistory,
  type RateCardPublish,
} from "@vsolve/query";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Select,
  Sheet,
  Spinner,
  formatMoney,
} from "@vsolve/ui";
import { useMemo, useState } from "react";

// `isUuid` is gone from this screen with the pasted skill id it guarded: both
// halves of a card's key are picked from published option lists now, so there is
// no hand-typed identifier left here to shape-check.
import { maskId } from "@/features/shared/identifiers";

import { usePublishRateCard, useRateCards, useServiceAreas, useSkillOptions } from "../queries";
import { DeclineAlarmPanel } from "./decline-alarm";

/**
 * `M2-FE-712`: publishing and revising the A3 day rate, per city and per skill.
 *
 * **This is the screen that decides what every A3 customer is charged.** A
 * mistake here is priced into every booking made against the card until somebody
 * notices, and the card is immutable once published — so the only correction is
 * a second card at a later date, and the wrong number stays true of every
 * booking made in between. Everything below follows from that.
 *
 * ## The three components are shown separately and are never blended
 *
 * The worker's day wage, the lead's supervision margin and the platform booking
 * fee are published as three fields and rendered as three rows. They are not
 * added together anywhere in this file. The two totals a customer and a lead
 * actually see — `customer_day_rate_paise` and `lead_day_receipt_paise` — are
 * **published**, computed server-side and frozen onto every booking; recomputing
 * them here would produce a second answer that agrees today and cannot be relied
 * on to agree tomorrow, on the one screen where being quietly wrong is most
 * expensive.
 *
 * The split is published on this surface and nowhere else, and the reason is
 * this screen: reviewing a rate against the statutory wage floor means seeing
 * the wage part of it. A single blended number would make the monthly review a
 * screen you cannot review from.
 *
 * ## Effective dating, and why the date field starts empty
 *
 * A card is loaded, never edited. `effective_from` is required and has no
 * default here for the reason the contract gives it none: "today" is the one
 * value a publisher should never get by omission, because it is the value that
 * lands under live bookings. A card cannot be backdated under a live booking and
 * the server refuses it — named, below, rather than shown as a generic 409.
 *
 * ## The floor check, and naming the refusal
 *
 * A card whose wage component sits below the statutory floor **cannot publish**,
 * and the refusal says which component, against which rule, and that raising the
 * other two will not help. A platform that refuses a vendor's rate for being
 * below the floor and publishes its own below it has no rule at all. The check
 * also fails **closed**: when no floor is loaded for the area's state and skill,
 * or the area carries no state code, publishing is refused rather than skipped.
 */

const REFUSAL_COPY: Record<PublishRefusal, { title: string; message: string }> = {
  below_wage_floor: {
    title: "The worker day wage is below the statutory floor",
    message:
      "This card was not published and nothing has changed. The wage component is under the " +
      "statutory minimum for this city's state and this skill. Raising the supervision margin or " +
      "the booking fee will not fix it — the floor applies to the wage component alone, which is " +
      "the whole point of publishing the three separately. It is the same refusal a vendor gets " +
      "for quoting under the floor.",
  },
  no_floor_loaded: {
    title: "No wage floor is loaded for this city and skill",
    message:
      "This card was not published and nothing has changed. Either no floor exists for this " +
      "state and skill, or the service area carries no state code. The check fails closed rather " +
      "than being skipped: a rate published with no floor to measure it against is a rate nobody " +
      "checked. Load the floor first.",
  },
  backdated_under_live_booking: {
    title: "That effective date would land under a live booking",
    message:
      "This card was not published and nothing has changed. A booking has already been made at " +
      "the current rate on or after that date, and changing the number it was priced at " +
      "retroactively is not something a card can do. Publish it from a later date.",
  },
  other: {
    title: "We could not publish this card",
    message: "Nothing has changed.",
  },
};

function PublishRefusalState({ error }: { error: unknown }) {
  if (error instanceof ApiRequestError) {
    const refusal = publishRefusalFor(error.code, error.status);
    const copy = REFUSAL_COPY[refusal];
    return (
      <ErrorState
        inline
        className="mt-4"
        title={copy.title}
        // The server's own sentence is kept beside ours: ours names the rule,
        // theirs names the instance.
        message={refusal === "other" ? `${copy.message} ${error.message}` : copy.message}
        reference={error.requestId}
      />
    );
  }
  const presentation = describeError(error, "mutation");
  return (
    <ErrorState
      inline
      className="mt-4"
      severity={presentation.severity}
      title={presentation.title}
      message={presentation.message}
      reference={presentation.reference}
    />
  );
}

/* ---------------------------------------------------------------------------
   Reading a card
   --------------------------------------------------------------------------- */

function CardDetail({
  card,
  serverNow,
  live,
}: {
  card: OperationsRateCard;
  serverNow: string;
  live: boolean;
}) {
  const components = rateCardComponents(card);
  const totals = rateCardTotals(card);
  const inclusions = rateCardInclusions(card);
  const addOns = rateCardAddOns(card);
  const age = daysEffective(card, serverNow);

  return (
    <li className="rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        {live ? (
          <Badge tone="success">Pricing bookings now</Badge>
        ) : age < 0 ? (
          <Badge tone="info">Scheduled</Badge>
        ) : (
          <Badge tone="neutral">Superseded</Badge>
        )}
        <span className="text-sm text-text-secondary">
          Effective from <time dateTime={card.effective_from}>{card.effective_from}</time>
          {age >= 0 ? ` · ${age} day${age === 1 ? "" : "s"} ago` : ` · in ${-age} day${age === -1 ? "" : "s"}`}
        </span>
      </div>

      {/*
        Three rows, never one number. The wage row carries its own explanation
        because it is the one the floor applies to.
      */}
      <dl className="mt-3 m-0 space-y-2">
        {components.map((component) => (
          <div key={component.key} className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="min-w-0">
              <span className="text-sm font-semibold text-text">{component.label}</span>
              <span className="block max-w-prose text-xs leading-5 text-text-secondary">
                {component.explanation}
              </span>
            </dt>
            <dd className="m-0 text-base font-bold text-text" data-numeric>
              {formatMoney(component.paise)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 grid gap-2 rounded-control bg-surface-sunken p-3 sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-text-muted">Customer pays per day</p>
          <p className="text-lg font-bold text-text" data-numeric>
            {formatMoney(totals.customerPaysPaise)}
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-text-muted">Lead receives per day</p>
          <p className="text-lg font-bold text-text" data-numeric>
            {formatMoney(totals.leadReceivesPaise)}
          </p>
        </div>
        <p className="text-xs leading-5 text-text-secondary sm:col-span-2">
          Both figures are published by the server and frozen onto every booking made against this
          card. They are shown, not added up from the three components above.
        </p>
      </div>

      <dl className="mt-3 m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        <dt className="text-text-secondary">Standard day</dt>
        <dd className="m-0 text-right font-medium text-text">{card.standard_day_hours} hours</dd>
        <dt className="text-text-secondary">Overtime, per hour</dt>
        <dd className="m-0 text-right font-medium text-text" data-numeric>
          {formatMoney(card.overtime_hourly_paise)}
        </dd>
        {card.source_reference ? (
          <>
            <dt className="text-text-secondary">Source</dt>
            <dd className="m-0 text-right font-medium text-text">{card.source_reference}</dd>
          </>
        ) : null}
      </dl>

      {inclusions.length > 0 ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-text">Printed on the customer&rsquo;s booking</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-text-secondary">
            {inclusions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {addOns.length > 0 ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-text">Published add-ons</p>
          <ul className="mt-1 list-none space-y-0.5 p-0 text-sm text-text-secondary">
            {addOns.map((row) => (
              <li key={row.name}>
                {row.name.replaceAll("_", " ")} — <span data-numeric>{formatMoney(row.paise)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

function HistoryCard({
  history,
  serverNow,
  cityName,
  skillName,
}: {
  history: RateCardHistory;
  serverNow: string;
  cityName: string | null;
  skillName: string | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? history.cards : [history.live ?? history.cards[0]].filter((card): card is OperationsRateCard => card !== undefined);

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-text">
            {skillName ?? `Skill ${maskId(history.skill)}`}
          </h3>
          {/*
            Named since 1.33.0: `PartnerSkillOption` gained `id`, so the uuid a
            card is keyed on resolves to a trade. A skill missing from the
            options list still falls back to its masked id and says so, rather
            than rendering a uuid as if it were a name.
          */}
          <p className="mt-0.5 text-sm text-text-secondary">
            {cityName ?? (
              <>
                Skill <span className="font-mono">{maskId(history.skill)}</span> — not in the
                published skill list
              </>
            )}
          </p>
        </div>
        <div className="text-right text-sm text-text-secondary">
          {history.cards.length} card{history.cards.length === 1 ? "" : "s"}
          {history.scheduled.length > 0 ? (
            <span className="block text-info-text">
              {history.scheduled.length} scheduled ahead
            </span>
          ) : null}
        </div>
      </div>

      {history.live === null ? (
        <ErrorState
          inline
          className="mt-3"
          severity="warning"
          title="Nothing is pricing bookings for this pair"
          message="Every card here is dated in the future. Until one takes effect, an A3 booking for this city and skill is refused with m2_rate_card_unavailable and the customer is routed to the quote flow — never given a guessed price."
        />
      ) : null}

      <ul className="mt-4 list-none space-y-3 p-0">
        {visible.map((card) => (
          <CardDetail
            key={card.id}
            card={card}
            serverNow={serverNow}
            live={history.live?.id === card.id}
          />
        ))}
      </ul>

      {history.cards.length > 1 ? (
        <Button className="mt-3" size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show only the current card" : `Show all ${history.cards.length} revisions`}
        </Button>
      ) : null}
    </Card>
  );
}

/* ---------------------------------------------------------------------------
   Publishing
   --------------------------------------------------------------------------- */

interface KeyedRow {
  readonly id: number;
  key: string;
  value: string;
}

function rupeesToPaise(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "" || !/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const paise = Math.round(Number.parseFloat(trimmed) * 100);
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

function PublishForm({
  areas,
  skills,
}: {
  areas: readonly { id: string; name: string }[];
  skills: readonly { id: string; name: string; code: string }[];
}) {
  const publish = usePublishRateCard();

  const [serviceAreaId, setServiceAreaId] = useState("");
  const [skillId, setSkillId] = useState("");
  const [wage, setWage] = useState("");
  const [margin, setMargin] = useState("");
  const [fee, setFee] = useState("");
  const [dayHours, setDayHours] = useState("");
  const [overtime, setOvertime] = useState("");
  // No default. "Today" is the one value a publisher should never get by
  // omission, because it is the value that lands under live bookings.
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [sourceReference, setSourceReference] = useState("");
  const [inclusions, setInclusions] = useState<KeyedRow[]>([{ id: 1, key: "", value: "" }]);
  const [addOns, setAddOns] = useState<KeyedRow[]>([]);

  const wagePaise = rupeesToPaise(wage);
  const marginPaise = rupeesToPaise(margin);
  const feePaise = rupeesToPaise(fee);
  const overtimePaise = rupeesToPaise(overtime);
  const hours = Number.parseInt(dayHours, 10);
  const hoursValid = Number.isSafeInteger(hours) && hours >= 1 && hours <= 24;
  const inclusionLines = inclusions.map((row) => row.key.trim()).filter((line) => line !== "");
  const addOnRows = addOns
    .map((row) => ({ name: row.key.trim(), paise: rupeesToPaise(row.value) }))
    .filter((row) => row.name !== "" && row.paise !== null);
  const addOnsWellFormed = addOns.every(
    (row) => (row.key.trim() === "" && row.value.trim() === "") ||
      (row.key.trim() !== "" && rupeesToPaise(row.value) !== null),
  );

  const ready =
    serviceAreaId !== "" &&
    skillId !== "" &&
    wagePaise !== null &&
    marginPaise !== null &&
    feePaise !== null &&
    overtimePaise !== null &&
    hoursValid &&
    effectiveFrom !== "" &&
    inclusionLines.length > 0 &&
    addOnsWellFormed;

  function submit() {
    if (
      wagePaise === null ||
      marginPaise === null ||
      feePaise === null ||
      overtimePaise === null ||
      !hoursValid
    ) {
      return;
    }
    const body: RateCardPublish = {
      service_area_id: serviceAreaId,
      skill_id: skillId.trim(),
      worker_day_wage_paise: wagePaise,
      supervision_margin_paise: marginPaise,
      booking_fee_paise: feePaise,
      standard_day_hours: hours,
      overtime_hourly_paise: overtimePaise,
      inclusions: inclusionLines,
      add_on_rates: Object.fromEntries(addOnRows.map((row) => [row.name, row.paise as number])),
      effective_from: effectiveFrom,
      source_reference: sourceReference.trim(),
    };
    publish.mutate(body);
  }

  return (
    <div className="space-y-6 px-1 py-5 sm:px-3">
      <h3 className="text-base font-bold text-text">Location and skill</h3>
      <p className="mt-1 max-w-prose text-sm leading-6 text-text-secondary">
        One city, one skill, one effective date. A card is never edited — this creates a new row,
        and every booking already made keeps the number it was made at.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City" required>
          <Select
            value={serviceAreaId}
            onChange={(event) => setServiceAreaId(event.target.value)}
          >
            <option value="">Choose a city…</option>
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
        </Field>

        {/*
          A picker since 1.33.0. This field used to take a pasted uuid, because
          `PartnerSkillOption` published `code` and `name` and withheld `id` —
          so the form that sets what every A3 customer in a city is charged asked
          an operator to type an identifier they had no way to look up, and the
          wrong paste priced a trade against another trade's card.
        */}
        <Field
          label="Skill"

          required
        >
          <Select value={skillId} onChange={(event) => setSkillId(event.target.value)}>
            <option value="">Choose a skill…</option>
            {skills.map((skill) => (
              <option key={skill.id} value={skill.id}>
                {skill.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <fieldset className="rounded-control border border-line bg-surface-sunken/30 p-4 sm:p-5">
        <legend className="px-1 text-sm font-semibold text-text">
          The three components — published separately
        </legend>
        <p className="max-w-prose text-sm leading-6 text-text-secondary">
          Enter each component separately. The worker wage must meet the statutory minimum.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field
            label="Worker day wage (₹)"

            required
          >
            <Input
              value={wage}
              inputMode="decimal"
              data-numeric
              onChange={(event) => setWage(event.target.value)}
            />
          </Field>
          <Field label="Lead supervision margin (₹)" required>
            <Input
              value={margin}
              inputMode="decimal"
              data-numeric
              onChange={(event) => setMargin(event.target.value)}
            />
          </Field>
          <Field label="Platform booking fee (₹)" required>
            <Input
              value={fee}
              inputMode="decimal"
              data-numeric
              onChange={(event) => setFee(event.target.value)}
            />
          </Field>
        </div>
        {/*
          Deliberately no "total" preview. The customer's day rate and the lead's
          receipt are the server's arithmetic and are frozen onto every booking;
          a preview computed here would be a second answer shown at the moment of
          the decision, and the first time it disagreed it would be the one
          somebody trusted.
        */}
        <p className="mt-3 text-sm text-text-secondary">
          Final customer and lead totals are calculated when the card is published.
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Standard day (hours)"
          description="1 to 24. Anything beyond it is overtime."
          required
          error={dayHours !== "" && !hoursValid ? "Between 1 and 24 whole hours." : undefined}
        >
          <Input
            value={dayHours}
            inputMode="numeric"
            data-numeric
            onChange={(event) => setDayHours(event.target.value.replace(/[^\d]/g, ""))}
          />
        </Field>
        <Field label="Overtime, per hour (₹)" required>
          <Input
            value={overtime}
            inputMode="decimal"
            data-numeric
            onChange={(event) => setOvertime(event.target.value)}
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Effective from"

          required
        >
          <Input
            type="date"
            value={effectiveFrom}
            onChange={(event) => setEffectiveFrom(event.target.value)}
          />
        </Field>
        <Field label="Source reference" >
          <Input
            value={sourceReference}
            maxLength={200}
            onChange={(event) => setSourceReference(event.target.value)}
          />
        </Field>
      </div>

      <fieldset className="rounded-control border border-line bg-surface-sunken/30 p-4 sm:p-5">
        <legend className="px-1 text-sm font-semibold text-text">
          Printed inclusion list — at least one line
        </legend>
        <p className="text-sm text-text-secondary">
          What the day rate covers, in the customer&rsquo;s words. Printed on their booking.
        </p>
        <ul className="mt-3 list-none space-y-2 p-0">
          {inclusions.map((row) => (
            <li key={row.id}>
              <Input
                value={row.key}
                maxLength={200}
                placeholder="Eight hours on site, tools included"
                onChange={(event) =>
                  setInclusions((rows) =>
                    rows.map((entry) =>
                      entry.id === row.id ? { ...entry, key: event.target.value } : entry,
                    ),
                  )
                }
              />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setInclusions((rows) => [
                ...rows,
                { id: (rows.at(-1)?.id ?? 0) + 1, key: "", value: "" },
              ])
            }
          >
            Add a line
          </Button>
          {inclusions.length > 1 ? (
            <Button size="sm" variant="ghost" onClick={() => setInclusions((r) => r.slice(0, -1))}>
              Remove the last line
            </Button>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="rounded-control border border-line bg-surface-sunken/30 p-4 sm:p-5">
        <legend className="px-1 text-sm font-semibold text-text">Add-ons (optional)</legend>
        <p className="text-sm text-text-secondary">
          Optional. Each is a name and a price the customer can be charged on top of the day rate.
        </p>
        <ul className="mt-3 list-none space-y-2 p-0">
          {addOns.map((row) => (
            <li key={row.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
              <Input
                value={row.key}
                placeholder="night_shift"
                onChange={(event) =>
                  setAddOns((rows) =>
                    rows.map((entry) =>
                      entry.id === row.id ? { ...entry, key: event.target.value } : entry,
                    ),
                  )
                }
              />
              <Input
                value={row.value}
                inputMode="decimal"
                data-numeric
                placeholder="₹"
                onChange={(event) =>
                  setAddOns((rows) =>
                    rows.map((entry) =>
                      entry.id === row.id ? { ...entry, value: event.target.value } : entry,
                    ),
                  )
                }
              />
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setAddOns((rows) => [...rows, { id: (rows.at(-1)?.id ?? 0) + 1, key: "", value: "" }])
            }
          >
            Add an add-on
          </Button>
          {addOns.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setAddOns((r) => r.slice(0, -1))}>
              Remove the last one
            </Button>
          ) : null}
        </div>
        {!addOnsWellFormed ? (
          <p className="mt-2 text-sm text-danger-text">
            Every add-on needs both a name and a price. Leave a row completely empty to skip it.
          </p>
        ) : null}
      </fieldset>

      {publish.isError ? <PublishRefusalState error={publish.error} /> : null}

      {publish.isSuccess && publish.data ? (
        <div className="mt-4 rounded-control bg-surface-sunken p-3 text-sm">
          <Badge tone="success">Published</Badge>
          <p className="mt-2 text-text-secondary">
            Effective from {publish.data.effective_from}. It is now in the list below and cannot be
            edited — correct it by publishing another card from a later date.
          </p>
        </div>
      ) : null}

      <Button
        className="w-full sm:w-auto"
        disabled={!ready || publish.isPending}
        loading={publish.isPending}
        loadingLabel="Publishing"
        onClick={submit}
      >
        Publish this card
      </Button>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   The screen
   --------------------------------------------------------------------------- */

export function RateCardBoard() {
  const [city, setCity] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("skill");
  const [publishing, setPublishing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const cards = useRateCards(city === "" ? null : city);
  const areas = useServiceAreas();
  const skills = useSkillOptions();

  const areaNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const area of areas.data ?? []) map.set(area.id, area.name);
    return map;
  }, [areas.data]);

  // Closes the 1.32.0 gap: `PartnerSkillOption` carries `id` since 1.33.0, so
  // the uuid a card is keyed on resolves to a trade rather than being masked.
  const skillNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const skill of skills.data ?? []) map.set(skill.id, skill.name);
    return map;
  }, [skills.data]);

  const histories = useMemo(
    () => (cards.data ? rateCardHistories(cards.data) : []),
    [cards.data],
  );

  const filtered = histories.filter((history) =>
    (skillNames.get(history.skill) ?? history.skill).toLowerCase().includes(search.trim().toLowerCase()) &&
    (status === "" || (status === "live" ? history.live !== null : history.live === null))
  ).sort((a, b) => {
    const first = a.live ?? a.cards[0];
    const second = b.live ?? b.cards[0];
    if (sort === "price" && first && second) return rateCardTotals(first).customerPaysPaise - rateCardTotals(second).customerPaysPaise;
    if (sort === "date" && first && second) return second.effective_from.localeCompare(first.effective_from);
    return (skillNames.get(a.skill) ?? a.skill).localeCompare(skillNames.get(b.skill) ?? b.skill);
  });

  return (
    <div className="space-y-6">
      {/*
        Reads its own endpoint since 1.33.0 and takes no props: it covers every
        live card in every city, so narrowing it by this screen's city filter
        would hide the one thing it exists to say.
      */}
      <DeclineAlarmPanel />

      <div className="rounded-card border border-line bg-surface p-4 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-bold text-navy-900">Published rates</h2><p className="text-sm text-text-secondary">Compare daily rates and open a card for its full breakdown.</p></div>
          <Button onClick={() => setPublishing(true)}>Publish rate card</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Search skills" showOptional={false}><Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a skill?" /></Field>
          <Field label="City" showOptional={false}><Select value={city} onChange={(event) => setCity(event.target.value)}><option value="">Every city</option>{(areas.data ?? []).map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</Select></Field>
          <Field label="Status" showOptional={false}><Select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="live">Live</option><option value="scheduled">Scheduled only</option></Select></Field>
          <Field label="Sort by" showOptional={false}><Select value={sort} onChange={(event) => setSort(event.target.value)}><option value="skill">Skill name</option><option value="price">Customer rate: low to high</option><option value="date">Effective date: newest</option></Select></Field>
        </div>
      </div>

      {cards.isPending ? (
        <p className="flex items-center gap-2 text-sm text-text-secondary">
          <Spinner size="sm" />
          Loading the published cards…
        </p>
      ) : null}

      {cards.isError ? (
        <ErrorState
          title="We could not load the rate cards"
          message="Nothing has changed. Try again."
          actionLabel="Try again"
          onAction={() => void cards.refetch()}
        />
      ) : null}

      {!cards.isPending && !cards.isError && histories.length === 0 ? (
        <EmptyState
          title="No card is published"
          description="Until one is, every A3 instant booking for this city and skill is refused with m2_rate_card_unavailable and the customer collects quotes instead. That is the fail-closed path working — it is never a guessed price."
        />
      ) : null}

      <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:hidden">
        <p className="text-sm text-text-secondary md:col-span-2">{filtered.length} rate groups</p>
        {!cards.isPending && !cards.isError && filtered.length === 0 && histories.length > 0 ? <p className="text-sm text-text-secondary md:col-span-2">No rates match these filters. Try another skill or status.</p> : null}
        {filtered.map((history) => {
          const card = history.live ?? history.cards[0];
          if (!card) return null;
          const totals = rateCardTotals(card);
          return <Card key={history.groupKey} padding="md" className="min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><h3 className="break-words font-semibold text-navy-900">{skillNames.get(history.skill) ?? `Skill ${maskId(history.skill)}`}</h3><p className="mt-1 text-sm text-text-secondary">{areaNames.get(history.serviceArea) ?? maskId(history.serviceArea)}</p></div>
              <Badge tone={history.live ? "success" : "info"}>{history.live ? "Live" : "Scheduled"}</Badge>
            </div>
            <dl className="my-4 grid grid-cols-2 gap-3 rounded-control bg-surface-sunken p-3">
              <div><dt className="text-xs text-text-secondary">Customer / day</dt><dd className="mt-1 font-bold tabular-nums">{formatMoney(totals.customerPaysPaise)}</dd></div>
              <div><dt className="text-xs text-text-secondary">Lead / day</dt><dd className="mt-1 font-bold tabular-nums">{formatMoney(totals.leadReceivesPaise)}</dd></div>
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-text-secondary">Effective {card.effective_from}</p><Button size="sm" variant="outline" onClick={() => setSelected(history.groupKey)}>View details</Button></div>
          </Card>;
        })}
      </div>
      <div className="hidden xl:block overflow-hidden rounded-card border border-line bg-surface">
        <div className="hidden overflow-x-auto xl:block">
          <table className="w-full text-left text-sm">
            <caption className="border-b border-line px-5 py-3 text-left text-sm text-text-secondary">{filtered.length} rate group{filtered.length === 1 ? "" : "s"}</caption>
            <thead className="bg-surface-sunken text-xs text-text-secondary"><tr>{["Skill / city", "Customer / day", "Lead / day", "Effective from", "Status", ""].map((label, index) => <th key={index} scope="col" className="whitespace-nowrap px-5 py-3 font-semibold">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{filtered.map((history) => {
              const card = history.live ?? history.cards[0];
              if (!card) return null;
              const totals = rateCardTotals(card);
              return <tr key={history.groupKey} className="hover:bg-surface-sunken/50">
                <td className="px-5 py-4"><p className="font-semibold text-navy-900">{skillNames.get(history.skill) ?? `Skill ${maskId(history.skill)}`}</p><p className="mt-1 text-xs text-text-secondary">{areaNames.get(history.serviceArea) ?? maskId(history.serviceArea)}</p></td>
                <td className="whitespace-nowrap px-5 py-4 font-semibold tabular-nums">{formatMoney(totals.customerPaysPaise)}</td>
                <td className="whitespace-nowrap px-5 py-4 tabular-nums">{formatMoney(totals.leadReceivesPaise)}</td>
                <td className="whitespace-nowrap px-5 py-4 text-text-secondary">{card.effective_from}</td>
                <td className="px-5 py-4"><Badge tone={history.live ? "success" : "info"}>{history.live ? "Live" : "Scheduled"}</Badge></td>
                <td className="px-5 py-4"><Button size="sm" variant="outline" onClick={() => setSelected(history.groupKey)} aria-label={`View ${skillNames.get(history.skill) ?? "rate"} details`}>View details</Button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {!cards.isPending && !cards.isError && filtered.length === 0 && histories.length > 0 ? <p className="p-6 text-sm text-text-secondary">No rates match these filters. Try another skill or status.</p> : null}
      </div>
      <Sheet side="end" open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }} title="Rate card details">
        {histories.filter((history) => history.groupKey === selected).map((history) => <HistoryCard key={history.groupKey} history={history} serverNow={cards.data?.server_now ?? ""} cityName={areaNames.get(history.serviceArea) ?? null} skillName={skillNames.get(history.skill) ?? null} />)}
      </Sheet>
      <Sheet side="end" className="!h-dvh !max-h-none !max-w-none !rounded-none lg:!max-w-3xl [&>div]:!h-dvh [&>div]:!max-h-none" open={publishing} onOpenChange={setPublishing} title="Publish rate card">
        <PublishForm areas={areas.data ?? []} skills={skills.data ?? []} />
      </Sheet>
    </div>
  );
}
