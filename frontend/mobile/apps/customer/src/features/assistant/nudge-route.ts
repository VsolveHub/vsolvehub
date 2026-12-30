// Ported from frontend/apps/customer/features/assistant/nudge-route.ts
/**
 * Where the "Need help booking?" bubble may appear. It floats over the page, so it stays off
 * listings (it covers the cards) and account pages (it covered the account deletion text, and
 * nobody there is booking). The app only: it also stays off Rides, where it sat on the button at
 * the foot of the page (Continue, Book, SOS); the website has no Rides pages
 * (docs/rides-v3/DECISIONS.md V24).
 */
export function nudgeAllowedOn(pathname: string): boolean {
  return !/^\/(listings|account|rides)(\/|$)/.test(pathname);
}
