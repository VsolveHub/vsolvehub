import { act, render } from "@testing-library/react-native";

import { DrawnRoute } from "./DrawnRoute";

let mockDrawn = 0;
jest.mock("react-native-maps", () => ({
  Polyline: (props: { coordinates: unknown[] }) => {
    mockDrawn = props.coordinates.length;
    return null;
  },
}));

const ROUTE = Array.from({ length: 40 }, (_, i) => ({ latitude: 17 + i / 1000, longitude: 78 }));

beforeEach(() => {
  mockDrawn = 0;
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

describe("the route drawing in", () => {
  it("grows from the pickup until the whole route is there", async () => {
    await render(<DrawnRoute coordinates={ROUTE} color="#2563EB" reduceMotion={false} />);
    expect(mockDrawn).toBe(2);

    await act(async () => jest.advanceTimersByTime(45 * 3));
    expect(mockDrawn).toBeGreaterThan(2);
    expect(mockDrawn).toBeLessThan(ROUTE.length);

    await act(async () => jest.advanceTimersByTime(2000));
    expect(mockDrawn).toBe(ROUTE.length);
  });

  it("is there at once when the phone has animations removed", async () => {
    await render(<DrawnRoute coordinates={ROUTE} color="#2563EB" reduceMotion />);
    expect(mockDrawn).toBe(ROUTE.length);
  });
});
