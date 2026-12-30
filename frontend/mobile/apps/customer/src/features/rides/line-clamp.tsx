// Text cut to one line, or two, with "…", as the approved preview's `.truncate` does
// (docs/rides-v3/DECISIONS.md V25: the owner's decision of 23 December 2026 that the Rides screens
// show a place on one line, so a long address never fills the screen). A screen reader still reads
// the whole text, and on Ride details and trip details a tap on a place shows it in full (V27). The
// only Rides file that may cut text short (`scripts/ui-guard.mjs`).
import { Text, type TextProps } from "@vsolve/mobile-ui";

// In a row it gives way to what sits beside it, so the "…" falls inside the row.
const GIVES_WAY = { flexShrink: 1, minWidth: 0 } as const;

export function LineClamp({
  lines = 1,
  style,
  ...props
}: Omit<TextProps, "numberOfLines" | "ellipsizeMode"> & { lines?: 1 | 2 }) {
  return <Text {...props} style={[GIVES_WAY, style]} numberOfLines={lines} ellipsizeMode="tail" />;
}
