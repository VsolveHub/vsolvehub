/**
 * Colours the customer website writes directly in its pages (not part of its token set), under the
 * names the app uses them by. Screens that must look exactly like the website use these as
 * `bg-site-page`, `text-site-accent` and so on (tailwind.config.js reads this file), or as
 * `SITE_COLORS` where a prop needs a string.
 *
 * A .js file so tailwind.config.js can require it; the types are in site-colors.d.ts.
 */
const SITE_COLORS = {
  /** Page background. */
  page: "#FAF9F7",
  /** "Hub" in the logo, the phone "Log in" outline, count badges. */
  accent: "#EA580C",
  /** The pale orange pill behind "Popular" and "5 Steps". */
  tint: "#FFF0E5",
  /** Border of the "How it works" card. */
  edge: "#ECE7E1",
  /** The flat grey of assurance tiles and offer banners, and the text on it. */
  flat: "#F5F5F5",
  ink: "#0F0F0F",
  "ink-soft": "#545454",
  /** The "vsolve assurance" wordmark. */
  teal: "#0E7C86",
  /** The green tick on "2 added • Change". */
  check: "#34D399",
  /** Process step badge, line and picture frame. */
  step: "#F8FAFC",
  rule: "#E2E8F0",
  night: "#0F172A",
  /** V Coins offer card. */
  offer: "#F1F9F4",
  "offer-line": "#CFE8D8",
  "offer-text": "#137333",
  /** Account pages: grey icons (menu dots, empty states), the close cross, debit rows. */
  icon: "#64748B",
  "icon-faint": "#94A3B8",
  "icon-strong": "#475569",
  /** Account pages: the bin icon on an address. */
  delete: "#DC2626",
  /** V Coins and wallet: the coin, lock and sparkle icons. */
  coin: "#D97706",
  "coin-deep": "#B45309",
  "coin-bright": "#F59E0B",
  /** Featured Stays badge and card, matching the website's amber palette. */
  "featured-bg": "#FFFBEB",
  "featured-line": "#FCD34D",
  "featured-ring": "#FDE68A",
  "featured-ink": "#92400E",
  /** The amber-400 stars in the stay review section and dialog. */
  "review-star": "#FBBF24",
  /** Unlocked owner card, matching the website's emerald palette. */
  "unlocked-bg": "#ECFDF5",
  "unlocked-line": "#A7F3D0",
  "unlocked-ink": "#047857",
};

module.exports = { SITE_COLORS };
