import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from "@expo-google-fonts/plus-jakarta-sans";
import { Asset } from "expo-asset";

const STYLE_ID = "vsolve-web-font";

const FACES = [
  [400, PlusJakartaSans_400Regular],
  [500, PlusJakartaSans_500Medium],
  [600, PlusJakartaSans_600SemiBold],
  [700, PlusJakartaSans_700Bold],
  [800, PlusJakartaSans_800ExtraBold],
] as const;

/**
 * Names the bundled fonts "Plus Jakarta Sans", with their weights, as the website does.
 *
 * In the browser the kit's Text asks for that family and a CSS weight, but expo-font only registers
 * "PlusJakartaSans_700Bold" and so on, so every page fell back to the computer's own font.
 */
export function registerWebFont(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = FACES.map(
    ([weight, source]) =>
      `@font-face{font-family:"Plus Jakarta Sans";font-style:normal;font-weight:${weight};font-display:swap;` +
      `src:url("${Asset.fromModule(source).uri}") format("truetype");}`,
  ).join("");
  document.head.appendChild(style);
}
