import { decodePolyline, routeRegion } from "./polyline";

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
