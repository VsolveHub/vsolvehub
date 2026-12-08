import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StayImageGallery } from "./stay-image-gallery";

const photo = { id: "1", url: "https://media.example.com/a.jpg", caption: "Drill", display_order: 0 };
const rooms = [
  { id: "1", url: "https://media.example.com/front.jpg", caption: "Front", display_order: 0 },
  { id: "2", url: "https://media.example.com/bedroom.jpg", caption: "Bedroom", display_order: 1 },
  { id: "3", url: "https://media.example.com/kitchen.jpg", caption: "Kitchen", display_order: 2 },
];

describe("StayImageGallery", () => {
  it("draws nothing without photos, never a stand-in", () => {
    const { container } = render(<StayImageGallery media={[]} title="Empty" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a room photo whole, never cropped to the frame", () => {
    render(<StayImageGallery media={[photo as never]} title="Room" />);
    const shown = screen.getByAltText("Drill");
    expect(shown).toHaveClass("object-contain");
    expect(shown).not.toHaveClass("object-cover");
  });

  it("shows the whole photo on white when asked, for products", () => {
    render(<StayImageGallery media={[photo as never]} title="Drill" fit="contain" />);
    expect(screen.getByAltText("Drill").className).toContain("object-contain");
  });

  it("moves to the next photo on a sideways swipe, without opening the full-screen view", () => {
    render(<StayImageGallery media={rooms as never} title="Lake view" />);
    const frame = screen.getByRole("region", { name: "Lake view photos" });
    fireEvent.pointerDown(frame, { pointerType: "touch", pointerId: 1, clientX: 300, clientY: 100 });
    fireEvent.pointerUp(frame, { pointerType: "touch", pointerId: 1, clientX: 180, clientY: 110 });
    // A real finger's click arrives after the swipe ends; it must not open the viewer.
    fireEvent.click(screen.getByRole("button", { name: /full screen/ }));

    expect(screen.getByAltText("Bedroom")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("still opens on the next tap when the browser sent no click after a swipe", () => {
    render(<StayImageGallery media={rooms as never} title="Lake view" />);
    const frame = screen.getByRole("region", { name: "Lake view photos" });
    fireEvent.pointerDown(frame, { pointerType: "touch", pointerId: 1, clientX: 300, clientY: 100 });
    fireEvent.pointerUp(frame, { pointerType: "touch", pointerId: 1, clientX: 180, clientY: 110 });

    fireEvent.pointerDown(frame, { pointerType: "touch", pointerId: 2, clientX: 200, clientY: 100 });
    fireEvent.pointerUp(frame, { pointerType: "touch", pointerId: 2, clientX: 202, clientY: 101 });
    fireEvent.click(screen.getByRole("button", { name: "Open photo 2 of 3 full screen" }));

    expect(screen.getByRole("dialog", { name: "Photos of Lake view" })).toBeInTheDocument();
  });

  it("opens the tapped photo full screen, where the arrow keys and Close work", () => {
    render(<StayImageGallery media={rooms as never} title="Lake view" />);
    fireEvent.click(screen.getByRole("button", { name: "Open photo 1 of 3 full screen" }));

    const viewer = screen.getByRole("dialog", { name: "Photos of Lake view" });
    expect(within(viewer).getByText("1 / 3")).toBeInTheDocument();
    expect(within(viewer).getByAltText("Front")).toHaveClass("object-contain");

    fireEvent.keyDown(viewer, { key: "ArrowRight" });
    expect(within(viewer).getByText("2 / 3")).toBeInTheDocument();
    expect(within(viewer).getByAltText("Bedroom")).toBeInTheDocument();

    fireEvent.keyDown(viewer, { key: "ArrowLeft" });
    fireEvent.keyDown(viewer, { key: "ArrowLeft" });
    expect(within(viewer).getByText("3 / 3")).toBeInTheDocument();

    fireEvent.click(within(viewer).getByRole("button", { name: "Close photos" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // The page behind follows the viewer, so closing it leaves the same photo on screen.
    expect(screen.getByRole("button", { name: "Open photo 3 of 3 full screen" })).toBeInTheDocument();
  });
});
