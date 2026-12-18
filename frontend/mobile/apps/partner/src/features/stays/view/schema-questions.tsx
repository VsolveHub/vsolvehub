// Ported from frontend/apps/partner/features/stays/view/schema-questions.tsx
import { ChoiceChips, Field, useT, ErrorAnchor } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { labelFor, schemaPropertyMap, schemaRequiredKeys } from "./stay-form-helpers";
import { Input, Select } from "./stays-controls";

/** Longer lists than this go behind a dropdown, so they never fill a phone with buttons. */
const MAX_CHIP_OPTIONS = 8;
const FURNISHING_LABELS: Record<string, string> = {
  "Fully furnished": "stays.schema.furnished",
  Furnished: "stays.schema.furnished",
  "Semi furnished": "stays.schema.semiFurnished",
  "Semi-furnished": "stays.schema.semiFurnished",
  Unfurnished: "stays.schema.unfurnished",
};

/** Renders the server's questions for a property; nothing here knows which category it is. */
export function SchemaQuestions({
  idPrefix,
  schema,
  answers,
  onChange,
}: {
  idPrefix: string;
  schema: Record<string, unknown> | undefined;
  answers: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  const t = useT();
  const props = schemaPropertyMap(schema);
  const required = schemaRequiredKeys(schema);
  const keys = Object.keys(props);
  if (keys.length === 0) return null;

  return (
    <View className="gap-6">
      {keys.map((key) => {
        const spec = props[key] ?? {};
        const enums = Array.isArray(spec.enum) ? spec.enum.map(String) : null;
        const label = labelFor(key, t);
        const set = (value: string) => onChange({ ...answers, [key]: value });
        // Marked, so a failed Continue can go to the first question still to be answered.
        const unanswered = required.has(key) && !answers[key]?.trim();
        if (enums || spec.type === "boolean") {
          const options = (enums ?? ["true", "false"]).map((option) => ({
            value: option,
            label: spec.type === "boolean"
              ? (option === "true" ? t("common.yes") : t("common.no"))
              : key === "furnishing" && FURNISHING_LABELS[option]
                ? t(FURNISHING_LABELS[option])
                : option,
          }));
          return (
            <ErrorAnchor key={key} active={unanswered}>
            <Field label={label} required={required.has(key)} showOptional={false}>
              {options.length <= MAX_CHIP_OPTIONS ? (
                <ChoiceChips appearance="pill" name={`${idPrefix}-${key}`} label={label} options={options} value={answers[key] ?? null} onChange={set} />
              ) : (
                <Select placeholder={label} value={answers[key] ?? ""} options={[{ value: "", label: t("stays.schema.select") }, ...options]} onChange={(e) => set(e.target.value)} />
              )}
            </Field>
            </ErrorAnchor>
          );
        }
        return (
          <ErrorAnchor key={key} active={unanswered}>
          <Field label={label} required={required.has(key)} showOptional={false}>
            <Input accessibilityLabel={label} keyboardType={spec.type === "number" ? "number-pad" : "default"} value={answers[key] ?? ""} onChangeText={set} />
          </Field>
          </ErrorAnchor>
        );
      })}
    </View>
  );
}
