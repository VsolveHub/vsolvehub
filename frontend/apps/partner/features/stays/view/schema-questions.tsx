"use client";

import { ChoiceChips, Field, Input, Select, useT } from "@vsolve/ui";

import { labelFor, schemaPropertyMap, schemaRequiredKeys } from "./stay-form-helpers";

/**
 * Every list the stay categories publish today is five answers or fewer, all short, so all of
 * them are chips. A dropdown is kept only for a future list long enough to fill a phone screen.
 */
const MAX_CHIP_OPTIONS = 8;
const FURNISHING_LABELS: Record<string, string> = {
  "Fully furnished": "stays.schema.furnished",
  Furnished: "stays.schema.furnished",
  "Semi furnished": "stays.schema.semiFurnished",
  "Semi-furnished": "stays.schema.semiFurnished",
  Unfurnished: "stays.schema.unfurnished",
};

/**
 * Renders the server's questions for a property or a room.
 *
 * The list is whatever the category schema publishes; nothing here knows which
 * category it is, so a new category needs no client change. A question with a
 * short list of answers is one tap each (parking, furnishing, layout); only a
 * very long list is a dropdown.
 */
export function SchemaQuestions({
  idPrefix,
  schema,
  answers,
  onChange,
  columns = 2,
}: {
  idPrefix: string;
  schema: Record<string, unknown> | undefined;
  answers: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  columns?: 1 | 2 | 3;
}) {
  const t = useT();
  const props = schemaPropertyMap(schema);
  const required = schemaRequiredKeys(schema);
  const keys = Object.keys(props);
  if (keys.length === 0) return null;

  return (
    <section className={`grid min-w-0 items-start gap-x-6 gap-y-6 ${columns === 3 ? "sm:grid-cols-3" : columns === 1 ? "" : "sm:grid-cols-2"}`}>
      {keys.map((key) => {
        const spec = props[key] ?? {};
        const enums = Array.isArray(spec.enum) ? spec.enum.map(String) : null;
        const id = `${idPrefix}-${key}`;
        const set = (value: string) => onChange({ ...answers, [key]: value });
        if (enums || spec.type === "boolean") {
          const options = (enums ?? ["true", "false"]).map((option) => ({
            value: option,
            label: spec.type === "boolean"
              ? (option === "true" ? t("common.yes") : t("common.no"))
              : key === "furnishing" && FURNISHING_LABELS[option]
                ? t(FURNISHING_LABELS[option])
                : option,
          }));
          // Short lists are one tap each. Only a very long list goes behind a dropdown, so it
          // never turns into a wall of buttons on a phone.
          return (
            <Field key={key} label={labelFor(key, t)} required={required.has(key)} showOptional={false}>
              {options.length <= MAX_CHIP_OPTIONS ? (
                <ChoiceChips
                  name={id}
                  appearance="pill"
                  label={labelFor(key, t)}
                  options={options}
                  value={answers[key] ?? null}
                  onChange={set}
                />
              ) : (
                <Select value={answers[key] ?? ""} onChange={(e) => set(e.target.value)}>
                  <option value="">{t("stays.schema.select")}</option>
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          );
        }
        return (
          <Field key={key} label={labelFor(key, t)} required={required.has(key)} showOptional={false}>
            <Input
              inputMode={spec.type === "number" ? "numeric" : "text"}
              value={answers[key] ?? ""}
              onChange={(e) => set(e.target.value)}
            />
          </Field>
        );
      })}
    </section>
  );
}
