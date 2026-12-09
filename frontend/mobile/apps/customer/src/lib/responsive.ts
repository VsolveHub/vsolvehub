import { useWindowDimensions } from "react-native";

export const DESKTOP_BREAKPOINT = 1024;
export const LARGE_DESKTOP_BREAKPOINT = 1024;

/**
 * Returns true if the viewport width is desktop width (>= 1024px, the website's `lg`).
 * On phones/tablets with width < 1024px, returns false.
 */
export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  return width >= DESKTOP_BREAKPOINT;
}

/**
 * Returns true if the viewport width matches web `lg` (>= 1024px).
 * Used for the 280px sidebar split layout (iPad Pro 1032px+, Desktop).
 */
export function useIsLargeDesktop(): boolean {
  const { width } = useWindowDimensions();
  return width >= LARGE_DESKTOP_BREAKPOINT;
}
