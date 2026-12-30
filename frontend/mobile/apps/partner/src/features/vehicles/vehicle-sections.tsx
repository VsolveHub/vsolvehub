import { PARTNER_BOOKINGS_PATH } from "@vsolve/query/partner-vehicle-booking";
import { PARTNER_REVIEWS_PATH } from "@vsolve/query/vehicle-after";
import { VEHICLES_PATH } from "@vsolve/query/vehicle-listing";
import { useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";

import { Segments } from "@/features/shared-rides/kit";

const PAGES = [
  { value: VEHICLES_PATH, label: "vehicles.section" },
  { value: PARTNER_BOOKINGS_PATH, label: "vehicles.booking.list" },
  { value: PARTNER_REVIEWS_PATH, label: "vehicles.after.reviews.title" },
] as const;

type PagePath = (typeof PAGES)[number]["value"];

/** The three lists of the partner's vehicles: P12, P21 and P39. */
export function VehicleSections({ current }: { current: PagePath }) {
  const t = useT();
  const router = useRouter();
  return (
    <Segments<PagePath>
      label={t("vehicles.booking.sections")}
      options={PAGES.map(({ value, label }) => ({ value, label: t(label) }))}
      chosen={current}
      onChoose={(href) => {
        if (href !== current) router.replace(href as never);
      }}
    />
  );
}
