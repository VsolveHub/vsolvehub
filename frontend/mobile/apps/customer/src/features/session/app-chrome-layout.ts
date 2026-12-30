// Ported from frontend/apps/customer/features/session/view/app-chrome-layout.ts
export interface AppChromeLayout {
  contentMinHeightClass: string;
  hideMobileFooter: boolean;
  hideMobileChrome?: boolean;
  mobileBackHref?: string;
  mobileBackLabel?: string;
}

export const CUSTOMER_VIEWPORT_WIDTH_CLASS = "w-dvw max-w-none overflow-x-clip";

const DEFAULT_CHROME_LAYOUT: AppChromeLayout = {
  contentMinHeightClass: "min-h-screen",
  hideMobileFooter: false,
};

const CART_CHROME_LAYOUT: AppChromeLayout = {
  contentMinHeightClass:
    "min-h-[calc(100dvh-7.5rem-env(safe-area-inset-bottom))] lg:min-h-[calc(100dvh-4rem)]",
  hideMobileFooter: true,
  hideMobileChrome: true,
  mobileBackHref: "/catalog",
  mobileBackLabel: "Back to services",
};

const CHECKOUT_CHROME_LAYOUT: AppChromeLayout = {
  contentMinHeightClass:
    "min-h-[calc(100dvh-7.5rem-env(safe-area-inset-bottom))] lg:min-h-[calc(100dvh-4rem)]",
  hideMobileFooter: true,
  hideMobileChrome: true,
  mobileBackHref: "/cart",
  mobileBackLabel: "Back to cart",
};

const REQUEST_CHROME_LAYOUT: AppChromeLayout = {
  contentMinHeightClass: "flex-1",
  hideMobileFooter: true,
  hideMobileChrome: true,
};

export function appChromeLayout(pathname: string): AppChromeLayout {
  const normalized = pathname.replace(/\/\([^)]+\)/g, "");
  // The property action bar takes the bottom safe area on detail routes only.
  if (/^\/stays\/(?!mine\/?$)[^/]+\/?$/.test(normalized)) {
    return { ...DEFAULT_CHROME_LAYOUT, hideMobileFooter: true };
  }
  // Pick up & Drop's home and Rides history keep the bottom bar, as its preview shows (no web
  // original: docs/rides-v3/DECISIONS.md V9). They draw their own header.
  if (isRidesHubPath(normalized)) return DEFAULT_CHROME_LAYOUT;
  if (normalized === "/cart") return CART_CHROME_LAYOUT;
  if (normalized === "/checkout") return CHECKOUT_CHROME_LAYOUT;
  if (normalized === "/notifications") return REQUEST_CHROME_LAYOUT;
  if (
    normalized.startsWith("/requests") ||
    normalized.startsWith("/bookings/") ||
    normalized.startsWith("/book/") ||
    normalized.startsWith("/rides") ||
    // Self-drive draws its own header and its own action bar.
    normalized.startsWith("/rentals/self-drive")
  ) {
    return REQUEST_CHROME_LAYOUT;
  }
  return DEFAULT_CHROME_LAYOUT;
}

/** The Pick up & Drop home and Rides history: the app's bottom bar, their own header. */
export function isRidesHubPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/\([^)]+\)/g, "").replace(/\/$/, "");
  return normalized === "/rides/start" || normalized === "/rides/history";
}

export function showFixedBackButton(pathname: string, claimed: boolean): boolean {
  if (pathname.startsWith("/design/")) return true;
  return !claimed;
}
