// Ported from frontend/apps/partner/features/work-picker/view/work-details-form.tsx
import { Card, Field, Input, Select, Text, useT } from "@vsolve/mobile-ui";
import {
  applyDetailValues,
  detailValuesFor,
  isDetailComplete,
  workDetailGroups,
  type OfferableService,
  type WorkDetailGroup,
  type WorkDetailValues,
  type WorkQuestion,
  type WorkRequestDraft,
} from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { WorkKindTag } from "./work-kind-tag";

const PAISE_PER_RUPEE = 100;

/**
 * The few details team and project work needs, asked once per group, as on the website.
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
  insuranceHref?: string;
}) {
  const t = useT();
  const cards = workDetailGroups(workRequests, services);

  if (cards.length === 0) {
    return (
      <Text className="rounded-control border border-line bg-surface p-4 text-sm text-text-secondary">
        {t("work.details.none")}
      </Text>
    );
  }

  return (
    <View className="gap-3">
      {cards.map((card) => (
        <DetailCard
          key={card.key}
          card={card}
          values={detailValuesFor(card, workRequests)}
          disabled={disabled}
          insuranceHref={insuranceHref}
          onChange={(values) => onChange(applyDetailValues(workRequests, card, values, services))}
        />
      ))}
    </View>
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
  const router = useRouter();
  const complete = isDetailComplete(card, values);

  return (
    <Card className="gap-3 p-4">
      <View className="gap-1">
        <Text className="text-base font-bold text-navy-900">{card.name}</Text>
        <WorkKindTag kind={card.kind} />
        <Text className="text-xs leading-5 text-text-muted">
          {t("work.details.services", { names: card.serviceNames.join(", ") })}
        </Text>
      </View>

      {card.asks.includes("max_crew_size") ? (
        <Field
          label={t("work.details.crewSize.label")}
          description={t("work.details.crewSize.help")}
          required
        >
          <Input
            keyboardType="number-pad"
            editable={!disabled}
            value={values.maxCrewSize === null ? "" : String(values.maxCrewSize)}
            onChangeText={(text) => onChange({ ...values, maxCrewSize: positiveOrNull(text) })}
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
            keyboardType="number-pad"
            editable={!disabled}
            value={
              values.maxProjectValuePaise === null
                ? ""
                : String(Math.round(values.maxProjectValuePaise / PAISE_PER_RUPEE))
            }
            onChangeText={(text) => {
              const rupees = positiveOrNull(text);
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
        <View className="gap-1 rounded-control bg-surface-sunken px-3 py-2">
          <Text className="text-xs leading-5 text-text-secondary">{t("work.details.insurance")}</Text>
          <Pressable accessibilityRole="link" onPress={() => router.push(insuranceHref as never)}>
            <Text className="text-xs font-bold text-navy-700 underline">{t("work.details.insuranceLink")}</Text>
          </Pressable>
        </View>
      ) : null}

      {complete ? null : (
        <Text className="text-xs font-semibold text-danger-text">{t("work.details.incomplete")}</Text>
      )}
    </Card>
  );
}

function positiveOrNull(raw: string): number | null {
  const value = Number.parseInt(raw.replace(/[^0-9]/g, ""), 10);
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
          placeholder={t("work.details.chooseOne")}
          options={[
            { value: "true", label: t("common.yes") },
            { value: "false", label: t("common.no") },
          ]}
          onChange={(event) =>
            onChange(event.target.value === "" ? undefined : event.target.value === "true")
          }
        />
      </Field>
    );
  }
  if (question.kind === "INTEGER") {
    return (
      <Field label={question.label} required={question.required}>
        <Input
          keyboardType="number-pad"
          editable={!disabled}
          value={typeof value === "number" ? String(value) : ""}
          onChangeText={(text) => {
            const parsed = Number.parseInt(text.replace(/[^0-9]/g, ""), 10);
            onChange(Number.isFinite(parsed) ? parsed : undefined);
          }}
        />
      </Field>
    );
  }
  return (
    <Field label={question.label} required={question.required}>
      <Input
        editable={!disabled}
        value={typeof value === "string" ? value : ""}
        onChangeText={(text) => onChange(text === "" ? undefined : text)}
      />
    </Field>
  );
}
