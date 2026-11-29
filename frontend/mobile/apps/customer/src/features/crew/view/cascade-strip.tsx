// Ported from frontend/apps/customer/features/crew/view/cascade-strip.tsx
import { Text } from "@vsolve/mobile-ui";

import type { CascadeView } from "../adapters";

/** "Wave n of N" — the server's own number, or nothing; a count invented here reads as progress. */
export function CascadeStrip({ cascade }: { cascade: CascadeView }) {
  const total = cascade.waves.length;
  if (total < 1) return null;
  const current = cascade.waves.find((wave) => wave.state === "current");
  if (current === undefined) return null;

  return <Text className="text-sm text-text-secondary">{`Wave ${current.number} of ${total}`}</Text>;
}
