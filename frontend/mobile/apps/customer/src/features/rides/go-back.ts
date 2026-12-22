import type { Href, ImperativeRouter } from "expo-router";

/**
 * Back, or, when there is no page to go back to, the page this one came from. That happens when a
 * Rides page is opened by its address or reloaded on the web: a bare `router.back()` then does
 * nothing, and expo-router warns "The action 'GO_BACK' was not handled by any navigator".
 */
export function goBackOr(router: Pick<ImperativeRouter, "back" | "canGoBack" | "replace">, fallback: Href): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
