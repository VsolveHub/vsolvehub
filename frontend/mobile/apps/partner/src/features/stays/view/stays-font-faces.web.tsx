// Use the same locally bundled brand fonts when the external CSS font import is unavailable.
import { PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold } from "@expo-google-fonts/plus-jakarta-sans";
import { Asset } from "expo-asset";
import { createElement } from "react";

const faces = [[400, PlusJakartaSans_400Regular], [500, PlusJakartaSans_500Medium], [600, PlusJakartaSans_600SemiBold], [700, PlusJakartaSans_700Bold], [800, PlusJakartaSans_800ExtraBold]] as const;
export function StaysFontFaces() {
  return createElement("style", { dangerouslySetInnerHTML: { __html: faces.map(([weight, asset]) => `@font-face{font-family:'Plus Jakarta Sans';font-weight:${weight};font-style:normal;font-display:swap;src:url('${Asset.fromModule(asset).uri}') format('truetype');}`).join("\n") } });
}
