import { Node } from "@/features/pickup-drop";

import type { Side } from "./model";

/** The pickup's green dot or the drop's orange square, as on the search and tracking screens. */
export function EndMark({ side }: { side: Side }) {
  return <Node kind={side === "pickup" ? "start" : "end"} />;
}
