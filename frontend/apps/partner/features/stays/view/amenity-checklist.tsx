"use client";

import { Button, Input, useT } from "@vsolve/ui";
import { Plus, X } from "lucide-react";
import { useState } from "react";

import type { AmenityOption } from "./stay-form-helpers";

/** Longest custom entry the server keeps (proposal 0032). */
const MAX_CUSTOM_LENGTH = 30;

/**
 * The facilities a host can tick for any stay type (WiFi, power backup, parking…), plus the
 * ones they type themselves.
 *
 * The fixed list comes from the server so guests see exactly these labels, saved as
 * true/false in the property's answers. The host's own words are saved as written and shown
 * to guests the same way.
 */
export function AmenityChecklist({
  idPrefix,
  options,
  value,
  onChange,
  custom,
  onCustomChange,
}: {
  idPrefix: string;
  options: readonly AmenityOption[] | undefined;
  value: Record<string, boolean>;
  onChange: (next: Record<string, boolean>) => void;
  /** The host's own amenities. Omit both to hide "Add your own". */
  custom?: readonly string[];
  onCustomChange?: (next: string[]) => void;
}) {
  const t = useT();
  if (!options?.length && !onCustomChange) return null;
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="text-sm font-semibold text-text">{t("stays.amenities.legend")}</legend>
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 md:grid-cols-3">
        {(options ?? []).map(({ key, label }) => {
          const id = `${idPrefix}-${key}`;
          return (
            <label
              key={key}
              htmlFor={id}
              className="flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-sm text-text has-checked:border-selected has-checked:bg-selected-surface has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus-ring"
            >
              <input
                id={id}
                type="checkbox"
                className="size-4 shrink-0 accent-current"
                checked={value[key] === true}
                onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
              />
              <span className="min-w-0 break-words leading-snug">{label}</span>
            </label>
          );
        })}
      </div>
      {onCustomChange ? (
        <CustomChips
          label={t("stays.custom.addYourOwn")}
          placeholder={t("stays.custom.amenityPlaceholder")}
          values={custom ?? []}
          onChange={onCustomChange}
          max={15}
        />
      ) : null}
    </fieldset>
  );
}

/**
 * A host's own short labels as removable chips with one "Add" box.
 *
 * Used for property amenities and room features alike, so both read and behave the same.
 * Duplicates are dropped ignoring case; the server applies the same rule.
 */
export function CustomChips({
  label,
  placeholder,
  values,
  onChange,
  max,
}: {
  label: string;
  placeholder: string;
  values: readonly string[];
  onChange: (next: string[]) => void;
  max: number;
}) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  function add() {
    const text = draft.trim().replace(/\s+/g, " ");
    if (text.length < 2) return setError(t("stays.custom.tooShort"));
    if (values.some((item) => item.toLowerCase() === text.toLowerCase())) {
      return setError(t("stays.custom.duplicate"));
    }
    if (values.length >= max) return setError(t("stays.custom.tooMany", { n: max }));
    setError(null);
    setDraft("");
    onChange([...values, text]);
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-xs font-semibold text-text-secondary">{label}</p>
      {values.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {values.map((item) => (
            <li
              key={item}
              className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border border-selected bg-selected-surface pl-3 pr-1 text-sm font-semibold text-navy-700"
            >
              <span className="min-w-0 break-words">{item}</span>
              <button
                type="button"
                aria-label={t("stays.custom.remove", { item })}
                onClick={() => onChange(values.filter((other) => other !== item))}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-surface"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex min-w-0 gap-2">
        <Input
          aria-label={label}
          value={draft}
          maxLength={MAX_CUSTOM_LENGTH}
          placeholder={placeholder}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" className="shrink-0" onClick={add} icon={<Plus className="size-4" />}>
          {t("stays.custom.add")}
        </Button>
      </div>
      {error ? <p className="text-xs text-danger-text">{error}</p> : null}
    </div>
  );
}
