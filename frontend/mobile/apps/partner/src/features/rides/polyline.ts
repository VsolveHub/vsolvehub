// Copied from apps/customer/src/features/rides/polyline.ts: the same route decoding for the captain's maps.
export interface LatLng {
  latitude: number;
  longitude: number;
}

/** Decode Google's encoded polyline (the server's `route_polyline`) into map points. */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  const next = (): number => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };

  while (index < encoded.length) {
    lat += next();
    lng += next();
    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return points;
}

/** A map region that frames a route with some room around it. Null for a route with no points. */
export function routeRegion(route: LatLng[]): {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
} | null {
  if (route.length === 0) return null;
  const lats = route.map((point) => point.latitude);
  const lngs = route.map((point) => point.longitude);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.5, 0.01),
    longitudeDelta: Math.max((maxLng - minLng) * 1.5, 0.01),
  };
}

/**
 * A route drawn into a `width` x `height` box, as points in that box: a list row's picture of the
 * trip with no map under it. East-west distances shrink by the latitude, as on a map, the route
 * keeps its shape and sits in the middle with `pad` around it, and a route with no length is a dot.
 */
export function sketchRoute(
  route: LatLng[],
  width: number,
  height: number,
  pad: number,
): { x: number; y: number }[] {
  if (route.length === 0 || width <= 2 * pad || height <= 2 * pad) return [];
  const midLat = (Math.min(...route.map((p) => p.latitude)) + Math.max(...route.map((p) => p.latitude))) / 2;
  const squeeze = Math.cos((midLat * Math.PI) / 180);
  const flat = route.map((p) => ({ x: p.longitude * squeeze, y: -p.latitude }));
  const xs = flat.map((p) => p.x);
  const ys = flat.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const room = Math.min(
    spanX > 0 ? (width - 2 * pad) / spanX : Infinity,
    spanY > 0 ? (height - 2 * pad) / spanY : Infinity,
  );
  const scale = Number.isFinite(room) ? room : 0;
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  return flat.map((p) => ({ x: offsetX + (p.x - minX) * scale, y: offsetY + (p.y - minY) * scale }));
}
