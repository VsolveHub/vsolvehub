import { FontScaleCap } from "@vsolve/mobile-ui";

import { StayMineScreen } from "@/features/stays/view/stay-mine-screen";

// Same as the Stays list: the text stays at the website's size on the same phone.
export default function MyStaysPage() {
  return (
    <FontScaleCap max={1}>
      <StayMineScreen />
    </FontScaleCap>
  );
}
