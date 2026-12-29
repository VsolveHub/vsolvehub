import { kvGet, kvRemove, kvSet } from "@vsolve/mobile-core/storage";
import { useCallback, useEffect, useState } from "react";

/** The companies the customer agreed to, so a different company is asked about again. */
const CONSENT_STORAGE_KEY = "assistant.aiConsent";

const keyFor = (companies: readonly string[]) => [...companies].sort().join(",") || "ai";

/** Forgotten on sign-out: the next person on this phone decides for themselves. */
export const forgetAiConsent = () => kvRemove(CONSENT_STORAGE_KEY);

/**
 * Whether this customer allowed the chat to go to these AI companies. `null` while that is being
 * read, so nothing is sent before the answer is known.
 */
export function useAiConsent(companies: readonly string[]) {
  const wanted = keyFor(companies);
  const [agreedTo, setAgreedTo] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void kvGet(CONSENT_STORAGE_KEY)
      .catch(() => null)
      .then((stored) => {
        if (active) setAgreedTo(stored);
      });
    return () => {
      active = false;
    };
  }, []);

  const agree = useCallback(() => {
    setAgreedTo(wanted);
    // Storage unavailable: the answer lasts while this screen is open, then we ask again.
    void kvSet(CONSENT_STORAGE_KEY, wanted).catch(() => undefined);
  }, [wanted]);

  return { agreed: agreedTo === undefined ? null : agreedTo === wanted, agree };
}
