// Ported from frontend/apps/partner/features/session/partner-shell.tsx
export const PARTNER_ROLE = "partner";

export type PartnerChromeMode = "full" | "focused" | "onboarding";

/** Account pages ported exactly: their header is the website's (account shortcut and Sign out). */
const WEBSITE_ACCOUNT_PAGES = ["/me/profile", "/me/documents", "/me/language"];

export function usesWebsiteAccountHeader(pathname: string): boolean {
  return WEBSITE_ACCOUNT_PAGES.includes(pathname);
}

/** The website shows no tab bar under the registration documents. */
export function showsTabBar(pathname: string): boolean {
  return getPartnerChromeMode(pathname) === "full" && pathname !== "/me/documents";
}

export function getPartnerChromeMode(pathname: string): PartnerChromeMode {
  if (pathname.startsWith("/apply")) return "onboarding";
  if (pathname.startsWith("/stays/properties/")) return "full";
  if (
    pathname === "/home" ||
    pathname === "/work/all" ||
    pathname === "/money" ||
    pathname === "/me" ||
    // The website gives these pages the full shell and each carries its own back link, so there
    // is no second back arrow above them.
    usesWebsiteAccountHeader(pathname) ||
    pathname === "/rentals" ||
    pathname === "/rentals/bookings" ||
    pathname === "/rentals/vehicles" ||
    pathname === "/rentals/vehicles/bookings" ||
    pathname === "/rentals/vehicles/reviews" ||
    pathname === "/stays" ||
    pathname === "/stays/enquiries" ||
    pathname === "/stays/visits" ||
    pathname === "/stays/bookings" ||
    pathname === "/stays/new" ||
    pathname === "/listings" ||
    pathname === "/rides" ||
    pathname === "/rides/history" ||
    pathname === "/rides/wallet"
  ) {
    return "full";
  }
  return "focused";
}

/**
 * Pages any signed-in account may open, whatever the state of their application.
 *
 * They sit outside `(app)`, but the `(app)` layout stays mounted underneath them and reads the
 * global path, so without this list it judged them partner-only and sent an applicant back to
 * `/apply` about a second after Help & support or Delete account opened.
 */
// A captain saves the vehicle while the application is still a draft, before approval.
// Job alerts are set up during registration (step 6 and the status page), also before approval.
const OPEN_TO_ANY_ACCOUNT = ["/help", "/delete-account", "/rides/vehicle", "/job-alerts", "/notifications"];

/** Portal routes demand an approved Partner. Home, apply and the open pages do not. */
export function routeRequiresPartnerRole(pathname: string): boolean {
  if (pathname.startsWith("/apply")) return false;
  if (pathname === "/home" || pathname === "/work") return false;
  if (OPEN_TO_ANY_ACCOUNT.includes(pathname)) return false;
  return true;
}

/** The self-drive vehicle screens, by the last part of the path. */
const VEHICLE_TITLES: Readonly<Record<string, string>> = {
  reviews: "Reviews",
  new: "Add vehicle",
  details: "Photos and details",
  papers: "Vehicle papers",
  price: "Price and availability",
  preview: "Preview listing",
  status: "Listing status",
  calendar: "Vehicle calendar",
  hours: "Pickup hours",
};

export function focusedHeaderTitle(pathname: string, titleOverride: string | null): string {
  let title = "Details";
  if (pathname.startsWith("/dispatch")) title = "Instant Job Offer";
  else if (pathname.startsWith("/work/offers")) title = "Work Offer";
  else if (pathname.endsWith("/arrival")) title = "Arrival code";
  else if (pathname.startsWith("/work/enquiries")) title = "Enquiry";
  else if (pathname.startsWith("/work/jobs")) title = "Job Details";
  else if (pathname === "/me/profile") title = "Profile";
  else if (pathname === "/me/language") title = "App Language";
  else if (pathname === "/me/notifications") title = "Notifications";
  else if (pathname === "/me/push-diagnostics") title = "Push Notification Diagnostics";
  else if (pathname === "/notifications") title = "Notifications";
  else if (pathname === "/me/documents") title = "Registration Documents";
  else if (pathname === "/me/crew") title = "Contractor Crew";
  else if (pathname === "/me/rate-card") title = "Rate Card";
  else if (pathname === "/me/hours") title = "Working hours";
  else if (pathname === "/me/work") title = "My work";
  else if (pathname === "/me/work/add") title = "Add work";
  else if (pathname === "/me/delete-account") title = "Delete Account";
  else if (pathname === "/money/bank-account") title = "Bank account";
  else if (pathname.startsWith("/account") || pathname.startsWith("/me")) title = "Account";
  else if (pathname.startsWith("/rentals/vehicles/bookings/"))
    title = pathname.endsWith("/handover")
      ? "Start handover"
      : pathname.endsWith("/return")
        ? "Return inspection"
        : pathname.endsWith("/fine")
          ? "Charge after return"
          : pathname.endsWith("/late")
          ? "Late return"
          : pathname.endsWith("/help")
            ? "Roadside help"
            : "Booking details";
  else if (pathname.startsWith("/rentals/vehicles/"))
    title = VEHICLE_TITLES[pathname.split("/").at(-1) ?? ""] ?? "Edit vehicle";
  else if (pathname.startsWith("/rentals/bookings")) title = "Rental Bookings";
  else if (pathname.startsWith("/rentals")) title = "Rental Management";
  else if (pathname.startsWith("/stays/enquiries")) title = "Stay Enquiries";
  else if (pathname.startsWith("/stays/visits")) title = "Scheduled Visits";
  else if (pathname.startsWith("/stays")) title = "Stay Hosting";
  else if (pathname.startsWith("/listings/post")) title = "Post Job Opening";
  else if (pathname.startsWith("/listings")) title = "Details";
  else if (pathname.startsWith("/rides")) title = "Rides";
  if (titleOverride !== null) title = titleOverride;
  return title;
}
