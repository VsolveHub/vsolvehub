import { FontScaleCap } from "@vsolve/mobile-ui";

import { StaysBrowseScreen } from "@/features/stays/view/stays-browse-screen";

// Rentals and Stays look exactly like the website on the same phone, so the text stays at the
// website's size whatever the phone's own text-size setting (Chrome does the same).
export default function StaysScreen() {
  return (
    <FontScaleCap max={1}>
      <StaysBrowseScreen />
    </FontScaleCap>
  );
}
