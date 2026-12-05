"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** The five dashboards behind one sidebar entry. */
export const DASHBOARD_TABS: { href: string; label: string }[] = [
  { href: "/operations/dashboards/overview", label: "Overview" },
  { href: "/operations/dashboards/categories", label: "Categories" },
  { href: "/operations/dashboards/customer", label: "Customers" },
  { href: "/operations/dashboards/vendor", label: "Partners" },
  { href: "/operations/dashboards/booking", label: "Bookings" },
];

export function DashboardTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Dashboards" className="w-full border-b border-line">
      <ul className="flex min-w-0 list-none gap-1 overflow-x-auto p-0 [scrollbar-width:thin]">
        {DASHBOARD_TABS.map((tab) => {
          const active = pathname === tab.href;
          return (
            <li key={tab.href} className="shrink-0">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={[
                  "inline-flex min-h-11 shrink-0 whitespace-nowrap items-center border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "border-action text-text-link"
                    : "border-transparent text-text-secondary hover:border-line-strong hover:text-text",
                ].join(" ")}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
