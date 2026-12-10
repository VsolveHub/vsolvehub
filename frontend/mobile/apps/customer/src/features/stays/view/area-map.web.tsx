import type { AreaMapProps } from "./area-map.native";

export type { AreaMapProps };

/**
 * The browser preview of the app has no native map, so it draws nothing: the page's text
 * address still stands, as on the website when it has no map key.
 */
export function AreaMap(_props: AreaMapProps) {
  return null;
}
