// Copied from apps/customer/src/features/rides/polyline.test.ts.
import { decodePolyline, routeRegion, sketchRoute } from "./polyline";

describe("decodePolyline", () => {
  it("decodes Google's documented example", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      { latitude: 38.5, longitude: -120.2 },
      { latitude: 40.7, longitude: -120.95 },
      { latitude: 43.252, longitude: -126.453 },
    ]);
  });

  it("returns no points for an empty line", () => {
    expect(decodePolyline("")).toEqual([]);
  });
});

describe("routeRegion", () => {
  it("frames the route with room around it", () => {
    expect(
      routeRegion([
        { latitude: 17.0, longitude: 78.0 },
        { latitude: 17.2, longitude: 78.4 },
      ]),
    ).toEqual({ latitude: 17.1, longitude: 78.2, latitudeDelta: expect.closeTo(0.3), longitudeDelta: expect.closeTo(0.6) });
  });

  it("never zooms in closer than a street, and has nothing for no route", () => {
    expect(routeRegion([{ latitude: 17, longitude: 78 }])?.latitudeDelta).toBe(0.01);
    expect(routeRegion([])).toBeNull();
  });
});

describe("sketchRoute", () => {
  it("fits the route inside the box, centred, with its north at the top", () => {
    const points = sketchRoute(
      [
        { latitude: 17.44, longitude: 78.35 },
        { latitude: 17.42, longitude: 78.38 },
      ],
      100,
      60,
      8,
    );
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(8 - 1e-9);
      expect(point.x).toBeLessThanOrEqual(92 + 1e-9);
      expect(point.y).toBeGreaterThanOrEqual(8 - 1e-9);
      expect(point.y).toBeLessThanOrEqual(52 + 1e-9);
    }
    // The start is further north (higher up) and further west (to the left) than the end.
    expect(points[0].y).toBeLessThan(points[1].y);
    expect(points[0].x).toBeLessThan(points[1].x);
    // Centred: the space left and right is the same, and so is the space above and below.
    expect(points[0].x + points[1].x).toBeCloseTo(100);
    expect(points[0].y + points[1].y).toBeCloseTo(60);
  });

  it("puts a route with no length in the middle, and draws nothing for no route or no room", () => {
    expect(sketchRoute([{ latitude: 17.4, longitude: 78.4 }, { latitude: 17.4, longitude: 78.4 }], 100, 60, 8)).toEqual([
      { x: 50, y: 30 },
      { x: 50, y: 30 },
    ]);
    expect(sketchRoute([], 100, 60, 8)).toEqual([]);
    expect(sketchRoute([{ latitude: 17.4, longitude: 78.4 }], 10, 60, 8)).toEqual([]);
  });
});
