// Ported from frontend/apps/customer/features/support/view/talk-to-us.tsx
import { Button } from "@vsolve/mobile-ui";
import { Linking } from "react-native";

import { talkToUsUrl } from "@/lib/support";

/**
 * "Talk to us" — a WhatsApp chat with the support line, `message` already typed.
 *
 * The one support button on request, quote and crew screens. Those screens used to link
 * "Talk to us about this" to `/account/messages`, which is the notification settings page and
 * reaches nobody (fixed 1 Dec 2026). `message` names the request, so the team can find it
 * without asking the Customer to read an id out. With no support line published it writes an
 * email to support instead (`talkToUsUrl`).
 */
export function TalkToUs({
  message,
  label = "Talk to us",
  variant = "secondary",
  block = false,
}: {
  message: string;
  label?: string;
  variant?: "primary" | "secondary" | "outline" | "ghost";
  block?: boolean;
}) {
  return (
    <Button
      block={block}
      variant={variant}
      accessibilityRole="link"
      onPress={() => void Linking.openURL(talkToUsUrl(message)).catch(() => undefined)}
    >
      {label}
    </Button>
  );
}

/** The typed message for help with one request: its id is what the team looks it up by. */
export function requestSupportMessage(requirementId: string): string {
  return `Hi V Solve Hub, I need help with my request ${requirementId}.`;
}
