import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";

import type { Ride } from "../queries";
import { GLIDE_MS } from "./CaptainMarker";
import { RideMap } from "./RideMap";

const mockFit = jest.fn();
const mockCamera = jest.fn();
const mockTiming = jest.fn();
const mockSetValue = jest.fn();
let mockMapProps: Record<string, unknown> = {};
const mockCircles: Record<string, unknown>[] = [];
let mockMarker: Record<string, unknown> | null = null;

jest.mock("react-native-maps", () => {
  const React = jest.requireActual("react");
  const { View } = jest.requireActual("react-native");
  const MockMap = React.forwardRef(function MockMap(props: Record<string, unknown>, ref: unknown) {
    mockMapProps = props;
    React.useImperativeHandle(ref, () => ({
      fitToCoordinates: (...args: unknown[]) => mockFit(...args),
      animateCamera: (...args: unknown[]) => mockCamera(...args),
    }));
    return React.createElement(View, null, props.children);
  });
  const Marker = function MockMarker() {
    return null;
  };
  Marker.Animated = function MockAnimatedMarker(props: Record<string, unknown>) {
    mockMarker = props;
    return null;
  };
  const Circle = function MockCircle(props: Record<string, unknown>) {
    mockCircles.push(props);
    return null;
  };
  class AnimatedRegion {
    timing(config: unknown) {
      mockTiming(config);
      return { start: jest.fn() };
    }
    setValue(value: unknown) {
      mockSetValue(value);
    }
  }
  return { __esModule: true, default: MockMap, Marker, Polyline: () => null, Circle, AnimatedRegion };
});

type Position = { latitude: number; longitude: number; heading: number | null; captured_at: string };

function ride(state: string, position: Position | null, vehicleType = "BIKE"): Ride {
  return {
    id: "ride-1",
    state,
    vehicle_type: vehicleType,
    pickup: { latitude: "17.44", longitude: "78.35", address: "A" },
    drop: { latitude: "17.46", longitude: "78.38", address: "B" },
    route_polyline: "",
    captain: position ? { name: "Ravi", position } : null,
  } as unknown as Ride;
}

const at = (latitude: number, longitude: number, heading: number | null = 90): Position => ({
  latitude,
  longitude,
  heading,
  captured_at: "2026-12-11T10:00:00Z",
});

async function ready(view: Awaited<ReturnType<typeof render>>) {
  await act(async () => (mockMapProps.onMapReady as () => void)());
  return view;
}

beforeEach(() => {
  [mockFit, mockCamera, mockTiming, mockSetValue].forEach((fn) => fn.mockClear());
  mockMarker = null;
  mockCircles.length = 0;
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
});

describe("the captain on the map", () => {
  it("is a vehicle marker, not a pin, and is not drawn before a captain has a position", async () => {
    const view = await render(<RideMap ride={ride("SEARCHING", null)} />);
    expect(mockMarker).toBeNull();

    await view.rerender(<RideMap ride={ride("CAPTAIN_ASSIGNED", at(17.4, 78.3))} />);
    expect(mockMarker?.flat).toBe(true);
  });

  it("glides to each new position instead of jumping", async () => {
    const view = await render(<RideMap ride={ride("IN_TRIP", at(17.4, 78.3))} />);
    mockTiming.mockClear();

    await view.rerender(<RideMap ride={ride("IN_TRIP", at(17.401, 78.302))} />);

    expect(mockTiming).toHaveBeenCalledWith(
      expect.objectContaining({ latitude: 17.401, longitude: 78.302, duration: GLIDE_MS, useNativeDriver: false }),
    );
    expect(mockSetValue).not.toHaveBeenCalled();
  });

  it("turns to the heading, and keeps the last one when a ping has none", async () => {
    const view = await render(<RideMap ride={ride("IN_TRIP", at(17.4, 78.3, 135))} />);
    expect(mockMarker?.rotation).toBe(135);

    await view.rerender(<RideMap ride={ride("IN_TRIP", at(17.401, 78.3, null))} />);
    expect(mockMarker?.rotation).toBe(135);
  });

  it("jumps without gliding when the phone has animations removed", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const view = await render(<RideMap ride={ride("IN_TRIP", at(17.4, 78.3))} />);
    await waitFor(() => expect(mockSetValue).toHaveBeenCalled());
    mockTiming.mockClear();

    await view.rerender(<RideMap ride={ride("IN_TRIP", at(17.401, 78.302))} />);

    expect(mockSetValue).toHaveBeenLastCalledWith(expect.objectContaining({ latitude: 17.401, longitude: 78.302 }));
    expect(mockTiming).not.toHaveBeenCalled();
  });
});

describe("the camera", () => {
  it("frames pickup and drop while searching", async () => {
    await ready(await render(<RideMap ride={ride("SEARCHING", null)} />));

    expect(mockFit).toHaveBeenCalledWith(
      [
        { latitude: 17.44, longitude: 78.35 },
        { latitude: 17.46, longitude: 78.38 },
      ],
      expect.anything(),
    );
  });

  it("keeps the captain and the pickup in view on the way to the pickup", async () => {
    await ready(await render(<RideMap ride={ride("CAPTAIN_ASSIGNED", at(17.4, 78.3))} />));

    expect(mockFit).toHaveBeenLastCalledWith(
      [
        { latitude: 17.44, longitude: 78.35 },
        { latitude: 17.4, longitude: 78.3 },
      ],
      expect.anything(),
    );
  });

  it("follows the captain in the trip, smoothly", async () => {
    const view = await ready(await render(<RideMap ride={ride("IN_TRIP", at(17.4, 78.3))} />));

    await view.rerender(<RideMap ride={ride("IN_TRIP", at(17.401, 78.302))} />);

    expect(mockCamera).toHaveBeenLastCalledWith({ center: { latitude: 17.401, longitude: 78.302 } }, { duration: 1000 });
  });

  it("stops following when the rider pinches or rotates, but not when the app moves the camera", async () => {
    const view = await ready(await render(<RideMap ride={ride("IN_TRIP", at(17.4, 78.3))} />));
    const changed = mockMapProps.onRegionChangeComplete as (r: unknown, d: { isGesture: boolean }) => void;

    await act(async () => changed({}, { isGesture: false }));
    expect(view.queryByLabelText("Follow your captain")).toBeNull();

    await act(async () => changed({}, { isGesture: true }));
    expect(view.getByLabelText("Follow your captain")).toBeTruthy();
  });

  it("stops following when the rider pans, and a button starts it again", async () => {
    const view = await ready(await render(<RideMap ride={ride("IN_TRIP", at(17.4, 78.3))} />));
    expect(view.queryByLabelText("Follow your captain")).toBeNull();

    await act(async () => (mockMapProps.onPanDrag as () => void)());
    mockCamera.mockClear();
    await view.rerender(<RideMap ride={ride("IN_TRIP", at(17.401, 78.302))} />);
    expect(mockCamera).not.toHaveBeenCalled(); // the rider's own view stays

    await fireEvent.press(view.getByLabelText("Follow your captain"));
    expect(mockCamera).toHaveBeenCalledWith({ center: { latitude: 17.401, longitude: 78.302 } }, { duration: 1000 });
    expect(view.queryByLabelText("Follow your captain")).toBeNull();
  });
});

describe("the pulse while searching", () => {
  it("spreads rings from the pickup while no captain is found, and stops once one is", async () => {
    const view = await render(<RideMap ride={ride("SEARCHING", null)} />);
    expect(mockCircles.length).toBeGreaterThanOrEqual(2);
    expect(mockCircles[0]?.center).toEqual({ latitude: 17.44, longitude: 78.35 });

    mockCircles.length = 0;
    await view.rerender(<RideMap ride={ride("CAPTAIN_ASSIGNED", at(17.4, 78.3))} />);
    expect(mockCircles).toHaveLength(0);
  });

  it("stands still as one ring when the phone has animations removed", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    await render(<RideMap ride={ride("SEARCHING", null)} />);

    await waitFor(() => expect(mockCircles.at(-1)?.radius).toBe(200));
    expect(new Set(mockCircles.slice(-1).map((c) => c.radius)).size).toBe(1);
  });
});
