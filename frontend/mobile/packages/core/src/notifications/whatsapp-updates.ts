import { request, type Schemas } from "@vsolve/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getApiClient } from "../api/client";
import { useAuthStore } from "../auth/auth-store";

/** The one WhatsApp opt-in purpose, Customer and Partner alike (`identity.services`). */
export const WHATSAPP_UPDATES_PURPOSE = "whatsapp-updates";

/** Where a WhatsApp choice is made; kept on the consent receipt as proof of how it was given. */
export type WhatsAppChoiceSource = "settings" | "checkout" | "booking_page";

const QUERY_KEY = ["privacy", "preferences"] as const;

type Preference = Schemas["CommunicationPreference"];

/**
 * This person's WhatsApp choice: `true` (on), `false` (off), or `null` when they have never said.
 *
 * `null` is a real answer and the screens treat it so: checkout shows the switch on and asks for
 * an OK, it never pretends a choice was already made.
 */
export function useWhatsAppUpdates() {
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  return useQuery({
    queryKey: QUERY_KEY,
    enabled: signedIn,
    queryFn: () => request(() => getApiClient().GET("/api/v1/auth/privacy/preferences/")),
    select: (preferences: Preference[]): boolean | null => {
      const found = preferences.find(
        (item) => item.channel === "WHATSAPP" && item.purpose === WHATSAPP_UPDATES_PURPOSE,
      );
      return found ? found.is_enabled !== false : null;
    },
  });
}

/**
 * Save the WhatsApp choice. Not optimistic: it is a promise about what we will send to someone's
 * phone, so the switch moves when the server has stored it.
 */
export function useSetWhatsAppUpdates() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ enabled, source }: { enabled: boolean; source: WhatsAppChoiceSource }) =>
      request(() =>
        getApiClient().PUT("/api/v1/auth/privacy/preferences/", {
          body: {
            channel: "WHATSAPP",
            purpose: WHATSAPP_UPDATES_PURPOSE,
            is_enabled: enabled,
            consent_source: source,
          },
        }),
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData<Preference[]>(QUERY_KEY, (current = []) => {
        const rest = current.filter(
          (item) => !(item.channel === saved.channel && item.purpose === saved.purpose),
        );
        return [...rest, saved];
      });
    },
    retry: false,
  });
}
