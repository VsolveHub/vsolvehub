import { SoftType } from "@vsolve/mobile-ui";
import type { ComponentType } from "react";

/** A Pick up & Drop page outside the Rides stack, with the same lighter type as the rest. */
export function withSoftType<P extends object>(Page: ComponentType<P>) {
  return function SoftPage(props: P) {
    return (
      <SoftType>
        <Page {...props} />
      </SoftType>
    );
  };
}
