import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

import { ConfirmAction } from "./confirm-action";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button, for cancelling, deleting or giving something up. */
  destructive?: boolean;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

/**
 * Asks a yes/no question in the app's own dialog, in place of a grey system popup (`Alert.alert`).
 * `await confirm({...})` is true when the person confirms and false when they go back.
 */
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm must be used inside a ConfirmProvider.");
  return confirm;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    resolver.current?.(confirmed);
    resolver.current = null;
    setRequest(null);
  }, []);

  const confirm = useCallback<Confirm>(
    (options) =>
      new Promise<boolean>((resolve) => {
        // A second question replaces the first, which counts as going back.
        resolver.current?.(false);
        resolver.current = resolve;
        setRequest(options);
      }),
    [],
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmAction
        open={request !== null}
        onOpenChange={(open) => {
          if (!open) settle(false);
        }}
        title={request?.title ?? ""}
        consequence={request?.message ?? ""}
        confirmLabel={request?.confirmLabel ?? ""}
        cancelLabel={request?.cancelLabel}
        destructive={request?.destructive}
        onConfirm={() => settle(true)}
      />
    </ConfirmContext.Provider>
  );
}
