import type { RulesWrite, SharedRules } from "./queries";

export type RuleName = Exclude<keyof RulesWrite, "base_version">;

export interface RuleField {
  name: RuleName;
  label: string;
  /** Money is typed in rupees and sent in paise. */
  money?: boolean;
  min: number;
  max: number;
  /** Where the first version starts; the operator checks each before saving. */
  start: number;
}

/** The limits mirror the server's, which still has the last word. */
export const RULE_GROUPS: readonly { title: string; fields: readonly RuleField[] }[] = [
  {
    title: "Fees and fares",
    fields: [
      { name: "platform_fee_paise", label: "Platform fee for each booking (₹)", money: true, min: 0, max: 500, start: 49 },
      { name: "fare_per_km_paise", label: "Suggested fare per km, per seat (₹)", money: true, min: 0.5, max: 10, start: 1.53 },
      { name: "max_over_percent", label: "Highest fare above the suggested one (%)", min: 0, max: 100, start: 20 },
    ],
  },
  {
    title: "If the passenger cancels",
    fields: [
      { name: "full_refund_hours", label: "Full refund up to this many hours before", min: 1, max: 168, start: 24 },
      { name: "partial_refund_percent", label: "Refund after that (%)", min: 0, max: 100, start: 50 },
      { name: "no_refund_hours", label: "No refund within this many hours", min: 0, max: 167, start: 2 },
    ],
  },
  {
    title: "Times and limits",
    fields: [
      { name: "reply_minutes", label: "Driver replies to a request in (minutes)", min: 5, max: 120, start: 15 },
      { name: "payment_minutes", label: "Passenger pays after approval in (minutes)", min: 5, max: 60, start: 10 },
      { name: "wait_minutes", label: "Driver waits before a no-show (minutes)", min: 1, max: 60, start: 5 },
      { name: "pin_tries", label: "Wrong PIN tries before it locks", min: 3, max: 10, start: 5 },
      { name: "max_delay_minutes", label: "Most delay from a new stop (minutes)", min: 0, max: 60, start: 15 },
      { name: "book_ahead_days", label: "Book up to this many days ahead", min: 1, max: 90, start: 30 },
    ],
  },
];

export const RULE_FIELDS = RULE_GROUPS.flatMap((group) => group.fields);

export type RuleValues = Record<RuleName, string>;

const shown = (field: RuleField, stored: number) => String(field.money ? stored / 100 : stored);

export function valuesOf(rules: SharedRules | null): RuleValues {
  return Object.fromEntries(
    RULE_FIELDS.map((field) => [field.name, rules ? shown(field, rules[field.name]) : String(field.start)]),
  ) as RuleValues;
}

export function fieldProblem(field: RuleField, text: string): string | undefined {
  const value = Number(text);
  if (!text.trim() || !Number.isFinite(value) || (!field.money && !Number.isInteger(value))) {
    return "Enter a number.";
  }
  if (value < field.min || value > field.max) return `Between ${field.min} and ${field.max}.`;
  return undefined;
}

/** Everything for the first version, only what changed afterwards. Null when nothing did. */
export function changesOf(values: RuleValues, rules: SharedRules | null): RulesWrite | null {
  const body: RulesWrite = { base_version: rules?.version ?? 0 };
  let changed = false;
  for (const field of RULE_FIELDS) {
    const stored = field.money ? Math.round(Number(values[field.name]) * 100) : Number(values[field.name]);
    if (rules && rules[field.name] === stored) continue;
    body[field.name] = stored;
    changed = true;
  }
  return changed ? body : null;
}
