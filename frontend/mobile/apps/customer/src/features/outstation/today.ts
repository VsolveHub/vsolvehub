import { useState } from "react";

import { dayOf } from "./model";

/** India's day when the screen opened. */
export function useToday(): string {
  return useState(() => dayOf(Date.now()))[0];
}
