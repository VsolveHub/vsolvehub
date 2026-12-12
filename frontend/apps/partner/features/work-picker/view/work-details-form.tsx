"use client";

import { Card, Field, Input, Select, useT } from "@vsolve/ui";
import type { OfferableService, WorkQuestion } from "@vsolve/query/partner-work";
import {
  applyDetailValues,
  detailValuesFor,
  isDetailComplete,
  workDetailGroups,
  type WorkDetailGroup,
  type WorkDetailValues,
  type WorkRequestDraft,
} from "@vsolve/query/partner-work-picker";
import Link from "next/link";

import { WorkKindTag } from "./work-kind-tag";

const PAISE_PER_RUPEE = 100;

/**
 * The few details team and project work needs, asked once per group.
 *
 * "Biggest team you can send" for team work, "Biggest job you take" for visit-then-quote, and any
 * extra question the service publishes. One answer is copied to every job in the group.
 */
export function WorkDetailsForm({
  workRequests,
  services,
  onChange,
  disabled = false,
  insuranceHref,
}: {
  workRequests: readonly WorkRequestDraft[];
  services: readonly OfferableService[];
  onChange: (next: WorkRequestDraft[]) => void;
  disabled?: boolean;
  /** Where "Add it now" goes for worker insurance. Omitted: the line is not shown. */
  insuranceHref?: string;
}) {
  const t = useT();
  const cards = workDetailGroups(workRequests, services);

  if (cards.length === 0) {
    return (
      <p className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
        {t("work.details.none")}
      </p>
    );
  }

  return (
    <ul className="flex list-none flex-col gap-3 p-0">
      {cards.map((card) => (
        <li key={card.key}>
          <DetailCard
            card={card}
            values={detailValuesFor(card, workRequests)}
            disabled={disabled}
            insuranceHref={insuranceHref}
            onChange={(values) => onChange(applyDetailValues(workRequests, card, values, services))}
          />
        </li>
      ))}
    </ul>
  );
}

function DetailCard({
  card,
  values,
  disabled,
  insuranceHref,
  onChange,
}: {
  card: WorkDetailGroup;
  values: WorkDetailValues;
  disabled: boolean;
  insuranceHref?: string;
  onChange: (values: WorkDetailValues) => void;
}) {
  const t = useT();
  const complete = isDetailComplete(card, values);

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-bold text-navy-900">{card.name}</h3>
          <WorkKindTag kind={card.kind} />
        </div>
        <p className="text-xs leading-5 text-text-muted">
          {t("work.details.services", { names: card.serviceNames.join(", ") })}
        </p>
      </div>

      {card.asks.includes("max_crew_size") ? (
        <Field
          label={t("work.details.crewSize.label")}
          description={t("work.details.crewSize.help")}
          required
        >
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            disabled={disabled}
            value={values.maxCrewSize ?? ""}
            onChange={(event) =>
              onChange({ ...values, maxCrewSize: positiveOrNull(event.target.value) })
            }
          />
        </Field>
      ) : null}

      {card.asks.includes("max_project_value_paise") ? (
        <Field
          label={t("work.details.projectValue.label")}
          description={t("work.details.projectValue.help")}
          required
        >
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            disabled={disabled}
            // Rupees on screen, paise on the wire.
            value={
              values.maxProjectValuePaise === null
                ? ""
                : Math.round(values.maxProjectValuePaise / PAISE_PER_RUPEE)
            }
            onChange={(event) => {
              const rupees = positiveOrNull(event.target.value);
              onChange({
                ...values,
                maxProjectValuePaise: rupees === null ? null : rupees * PAISE_PER_RUPEE,
              });
            }}
          />
        </Field>
      ) : null}

      {card.questions.map((question) => (
        <QuestionField
          key={question.code}
          question={question}
          value={values.answers[question.code]}
          disabled={disabled}
          onChange={(answer) => {
            const answers = { ...values.answers };
            if (answer === undefined) delete answers[question.code];
            else answers[question.code] = answer;
            onChange({ ...values, answers });
          }}
        />
      ))}

      {card.requiresInsurance && insuranceHref ? (
        <p className="rounded-control bg-surface-sunken px-3 py-2 text-xs leading-5 text-text-secondary">
          {t("work.details.insurance")}{" "}
          <Link href={insuranceHref} className="font-bold text-navy-700 underline">
            {t("work.details.insuranceLink")}
          </Link>
        </p>
      ) : null}

      {complete ? null : (
        <p className="text-xs font-semibold text-danger-text">{t("work.details.incomplete")}</p>
      )}
    </Card>
  );
}

function positiveOrNull(raw: string): number | null {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function QuestionField({
  question,
  value,
  disabled,
  onChange,
}: {
  question: WorkQuestion;
  value: string | number | boolean | undefined;
  disabled: boolean;
  onChange: (value: string | number | boolean | undefined) => void;
}) {
  const t = useT();
  if (question.kind === "BOOLEAN") {
    return (
      <Field label={question.label} required={question.required}>
        <Select
          disabled={disabled}
          value={value === undefined ? "" : String(value)}
          onChange={(event) =>
            onChange(event.target.value === "" ? undefined : event.target.value === "true")
          }
        >
          <option value="">{t("work.details.chooseOne")}</option>
          <option value="true">{t("common.yes")}</option>
          <option value="false">{t("common.no")}</option>
        </Select>
      </Field>
    );
  }
  if (question.kind === "INTEGER") {
    return (
      <Field label={question.label} required={question.required}>
        <Input
          type="number"
          inputMode="numeric"
          min={question.minimum ?? undefined}
          disabled={disabled}
          value={typeof value === "number" ? value : ""}
          onChange={(event) => {
            const parsed = Number.parseInt(event.target.value, 10);
            onChange(Number.isFinite(parsed) ? parsed : undefined);
          }}
        />
      </Field>
    );
  }
  return (
    <Field label={question.label} required={question.required}>
      <Input
        disabled={disabled}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value === "" ? undefined : event.target.value)}
      />
    </Field>
  );
}
