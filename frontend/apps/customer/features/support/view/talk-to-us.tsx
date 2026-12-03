import { buttonStyles } from "@vsolve/ui";
import Link from "next/link";

import { talkToUsTarget } from "@/lib/support";

/**
 * "Talk to us" — a WhatsApp chat with the support line, `message` already typed.
 *
 * The one support button on request, quote and crew screens. Those screens used to link
 * "Talk to us about this" to `/account/messages`, which is the notification settings page and
 * reaches nobody (fixed 1 Dec 2026). `message` names the request, so the team can find it
 * without asking the Customer to read an id out. With no support line published it opens the
 * Contact page instead (`talkToUsTarget`).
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
  const target = talkToUsTarget(message);
  const className = buttonStyles({ variant, block });
  return target.external ? (
    <a href={target.href} target="_blank" rel="noopener noreferrer" className={className}>
      {label}
    </a>
  ) : (
    <Link href={target.href} className={className}>
      {label}
    </Link>
  );
}

/** The typed message for help with one request: its id is what the team looks it up by. */
export function requestSupportMessage(requirementId: string): string {
  return `Hi V Solve Hub, I need help with my request ${requirementId}.`;
}
