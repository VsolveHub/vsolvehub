import { isApiRequestError } from "@vsolve/api-client";
import type { Translator } from "@vsolve/ui";

import {
  CONSENT_REQUIRED,
  PROPERTY_LIMIT_REACHED,
  ROOM_LIMIT_REACHED,
} from "../plan-queries";

/** The plain words for a refusal caused by the owner's plan or consent, or null for any other. */
export function planErrorText(error: unknown, t: Translator["t"]): string | null {
  if (!isApiRequestError(error)) return null;
  if (error.code === PROPERTY_LIMIT_REACHED) return t("stays.plans.limitReached");
  if (error.code === ROOM_LIMIT_REACHED) return t("stays.plans.roomLimitReached");
  if (error.code === CONSENT_REQUIRED) return t("stays.consent.required");
  return null;
}
