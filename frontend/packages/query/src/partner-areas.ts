/** Shared PIN validation and explicit requests for places outside service coverage.
 * The server derives nearby areas. Older drafts may still carry explicit area IDs.
 */

export const MAX_REQUESTED_PINS = 5;

const PIN_REGEX = /^[1-9][0-9]{5}$/;

export function normalisePin(pin: string): string {
  return pin.trim();
}

export function isValidPin(pin: string): boolean {
  return PIN_REGEX.test(normalisePin(pin));
}

export interface AreaWithPostalCodes {
  id: string;
  name: string;
  postal_codes?: readonly string[];
  postalCodes?: readonly string[];
}

export type MatchPinResult =
  | {
      kind: "open";
      areas: readonly { id: string; name: string }[];
    }
  | {
      kind: "unknown";
    };

export function matchPin(
  areas: readonly AreaWithPostalCodes[],
  pin: string,
): MatchPinResult {
  const normalised = normalisePin(pin);
  if (!isValidPin(normalised)) {
    return { kind: "unknown" };
  }

  const matching = areas.filter((area) => {
    const codes = area.postal_codes ?? area.postalCodes ?? [];
    return codes.includes(normalised);
  });

  if (matching.length > 0) {
    return {
      kind: "open",
      areas: matching.map((a) => ({ id: a.id, name: a.name })),
    };
  }

  return { kind: "unknown" };
}

/** The step's search box: areas whose name contains the text, or with a PIN starting with it. */
export function searchAreas<T extends AreaWithPostalCodes>(areas: readonly T[], query: string): readonly T[] {
  const text = query.trim().toLowerCase();
  if (text === "") return areas;
  return areas.filter((area) => {
    const codes = area.postal_codes ?? area.postalCodes ?? [];
    return area.name.toLowerCase().includes(text) || codes.some((code) => code.startsWith(text));
  });
}

export function canContinueStep3(
  tickedAreaIds: readonly string[],
  requestedPins: readonly string[],
): boolean {
  return tickedAreaIds.length > 0 || requestedPins.length > 0;
}
