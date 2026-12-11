// Ported from frontend/packages/ui/src/photo-viewer.test.tsx
import { fireEvent, render } from "@testing-library/react-native";

import { boundedView, PhotoViewer, swipeDirection, WholePhoto, ZOOM_RESET } from "./photo-viewer";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));

const photos = [
  { url: "https://img.test/1.jpg", alt: "Front" },
  { url: "https://img.test/2.jpg", alt: "Room" },
  { url: "https://img.test/3.jpg", alt: "Kitchen" },
];

describe("swipeDirection", () => {
  it("reads a long sideways movement as next (left) or previous (right)", () => {
    expect(swipeDirection(-80, 5)).toBe(1);
    expect(swipeDirection(80, -5)).toBe(-1);
  });

  it("ignores short movements and mostly vertical ones, which scroll the page", () => {
    expect(swipeDirection(-20, 0)).toBe(0);
    expect(swipeDirection(60, 60)).toBe(0);
    expect(swipeDirection(50, 200)).toBe(0);
  });
});

describe("boundedView", () => {
  const stage = { width: 300, height: 400 };

  it("resets an unzoomed photo to the centre", () => {
    expect(boundedView({ scale: 1, x: 40, y: 40 }, stage)).toEqual(ZOOM_RESET);
  });

  it("keeps a zoomed photo from being dragged out of its stage", () => {
    // At 2x the photo is 300 wider and 400 taller than the stage: half of each on a side.
    expect(boundedView({ scale: 2, x: 999, y: -999 }, stage)).toEqual({ scale: 2, x: 150, y: -200 });
    expect(boundedView({ scale: 2, x: 10, y: -20 }, stage)).toEqual({ scale: 2, x: 10, y: -20 });
  });
});

describe("WholePhoto", () => {
  it("shows the photo once with its description, over a blurred copy that screen readers skip", async () => {
    const view = await render(<WholePhoto src={photos[0]!.url} alt="Front" />);
    expect(view.getAllByLabelText("Front")).toHaveLength(1);
  });
});

describe("PhotoViewer", () => {
  it("opens on the chosen photo, counts them, and moves to a thumbnail the guest taps", async () => {
    const onIndexChange = jest.fn();
    const view = await render(
      <PhotoViewer
        open
        onOpenChange={jest.fn()}
        photos={photos}
        index={1}
        onIndexChange={onIndexChange}
        title="Sunrise PG"
      />,
    );
    expect(view.getByText("2 / 3")).toBeTruthy();
    expect(view.getByLabelText("Room")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Show photo 3"));
    expect(onIndexChange).toHaveBeenCalledWith(2);
  });

  it("closes from its close button", async () => {
    const onOpenChange = jest.fn();
    const view = await render(
      <PhotoViewer open onOpenChange={onOpenChange} photos={photos} index={0} onIndexChange={jest.fn()} title="Sunrise PG" />,
    );
    await fireEvent.press(view.getByLabelText("Close photos"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows nothing while closed, and no strip for a single photo", async () => {
    const closed = await render(
      <PhotoViewer open={false} onOpenChange={jest.fn()} photos={photos} index={0} onIndexChange={jest.fn()} title="x" />,
    );
    expect(closed.queryByText("1 / 3")).toBeNull();

    const single = await render(
      <PhotoViewer open onOpenChange={jest.fn()} photos={photos.slice(0, 1)} index={0} onIndexChange={jest.fn()} title="x" />,
    );
    expect(single.getByText("1 / 1")).toBeTruthy();
    expect(single.queryByLabelText("Show photo 1")).toBeNull();
  });
});
