import { FontScaleCap } from "@vsolve/mobile-ui";
import { useLocalSearchParams } from "expo-router";

import { ServiceScreen } from "@/features/catalog/view/service-screen";

export default function Screen() {
  const { service } = useLocalSearchParams<{ service: string }>();
  // The website's own text size, as Chrome shows it, so the page matches it on the same phone.
  return (
    <FontScaleCap max={1}>
      <ServiceScreen serviceSlug={service} />
    </FontScaleCap>
  );
}
