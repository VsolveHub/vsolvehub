// Text cut to one line, or two, with "…", as the approved captain preview's `.truncate` does (the
// owner's one-line places rule, docs/rides-v3/DECISIONS.md V25, which the captain screens follow
// too). A screen reader still reads the whole text. The only Partner Rides file that may cut text
// short (`scripts/ui-guard.mjs`). Same as apps/customer/src/features/rides/line-clamp.tsx.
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
