// Ported from frontend/apps/customer/features/assistant/nudge-route.ts
/**
 * Where the "Need help booking?" bubble may appear. It floats over the page, so it stays off
 * listings (it covers the cards) and account pages (it covered the account deletion text, and
 * nobody there is booking).
 */
export function nudgeAllowedOn(pathname: string): boolean {
  return !/^\/(listings|account)(\/|$)/.test(pathname);
}
