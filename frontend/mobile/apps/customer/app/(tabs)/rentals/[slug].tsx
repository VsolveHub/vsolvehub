import { FontScaleCap } from "@vsolve/mobile-ui";
import { useLocalSearchParams } from "expo-router";

import { RentalDetailScreen } from "@/features/rentals/view/rental-detail-screen";

// Rentals and Stays look exactly like the website on the same phone, so the text stays at the
// website's size whatever the phone's own text-size setting (Chrome does the same).
export default function RentalPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <FontScaleCap max={1}>
      <RentalDetailScreen slug={slug || ""} />
    </FontScaleCap>
  );
}
