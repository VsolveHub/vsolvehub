/**
 * "The test alert just arrived", from the root push listener to the setup screen.
 *
 * The test alert is a real push. When it lands with the app open, the setup screen can ask "Did it
 * ring?" straight away instead of waiting for the Partner to come back to it.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function announceTestAlertArrived(): void {
  for (const listener of listeners) listener();
}

export function onTestAlertArrived(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
