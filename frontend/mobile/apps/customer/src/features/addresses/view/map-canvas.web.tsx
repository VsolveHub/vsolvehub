import { Text } from "@vsolve/mobile-ui";

import type { LatLng, MapCanvasProps } from "./map-canvas.native";

/**
 * The browser preview of the app has no native map. The picker still offers search and the
 * device's location, and says plainly that the map is missing — the website's own wording for a
 * map that could not load.
 */

export type { LatLng, MapCanvasProps };
export const CITY_VIEW: LatLng = { lat: 17.385, lng: 78.4867 };

export function MapCanvas(_props: MapCanvasProps) {
  return (
    <Text className="rounded-control border border-line bg-surface-sunken px-3 py-2.5 text-sm text-text-secondary">
      The map could not load. Use your current location instead.
    </Text>
  );
}
