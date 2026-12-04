import { FontScaleCap } from "@vsolve/mobile-ui";

import { RentalsBrowseScreen } from "@/features/rentals/view/rentals-browse-screen";

// Rentals and Stays look exactly like the website on the same phone, so the text stays at the
// website's size whatever the phone's own text-size setting (Chrome does the same).
export default function RentalsScreen() {
  return (
    <FontScaleCap max={1}>
      <RentalsBrowseScreen />
    </FontScaleCap>
  );
}
