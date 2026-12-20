// Ported from frontend/apps/customer/features/catalog/service-prep.ts
import type { ServiceDetail } from "./client-queries";

/**
 * What a visit needs, read only from the service payload (contract 1.153.0).
 *
 * "The professional brings" is every option's `equipment` (the tools Operations listed on the
 * option's active configuration). "Please keep ready" is the service's `CUSTOMER_PROVIDES` lines.
 * Both return an empty list when the server published nothing, and the screen then hides the
 * section: no sample tools, no generic checklist.
 */

type Policy = ServiceDetail["policies"][number];

/** The kinds the included / not included card shows. "Please note" sits on its own below. */
export const COVER_KINDS = ["INCLUDED", "EXCLUDED"] as const;

/** Each label once, ignoring case and surrounding spaces, in first-seen order. */
function uniqueLabels(labels: Iterable<string>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of labels) {
    const label = raw.trim();
    const key = label.toLocaleLowerCase();
    if (label === "" || seen.has(key)) continue;
    seen.add(key);
    result.push(label);
  }
  return result;
}

/**
 * Every option's tools combined, in option order, each once.
 *
 * Typed loosely because `variants` can also carry an A10 hiring row, which has no `equipment`.
 */
export function serviceEquipment(
  variants: readonly { equipment?: readonly string[] }[] | undefined,
): string[] {
  return uniqueLabels((variants ?? []).flatMap((variant) => variant.equipment ?? []));
}

/** The `CUSTOMER_PROVIDES` lines, in their published `display_order`. */
export function keepReadyItems(policies: readonly Policy[] | undefined): string[] {
  return uniqueLabels(
    (policies ?? [])
      .filter((policy) => policy.kind === "CUSTOMER_PROVIDES")
      .sort((a, b) => a.display_order - b.display_order)
      .map((policy) => policy.text),
  );
}

/** Included / not included lines, without the warranty wording removed platform-wide. */
export function coverPolicies(policies: readonly Policy[] | undefined): Policy[] {
  return (policies ?? []).filter(
    (policy) =>
      (COVER_KINDS as readonly string[]).includes(policy.kind) &&
      !/(?:warranty|guarantee|workmanship)/i.test(policy.text),
  );
}

/** True when the service publishes at least one "Please note" line. */
export function hasPleaseNote(policies: readonly Policy[] | undefined): boolean {
  return (policies ?? []).some((policy) => policy.kind === "GOOD_TO_KNOW" && policy.text.trim() !== "");
}
