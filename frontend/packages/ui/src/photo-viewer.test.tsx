import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { PhotoViewer, WholePhoto, useSwipe } from "./photo-viewer";

const photos = [
  { url: "https://media.example/front.jpg", alt: "Front" },
  { url: "https://media.example/bedroom.jpg", alt: "Bedroom" },
  { url: "https://media.example/kitchen.jpg", alt: "Kitchen" },
];

function Viewer({ start = 0, onClose = () => {} }: { start?: number; onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  const [index, setIndex] = useState(start);
  return (
    <PhotoViewer
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onClose();
      }}
      photos={photos}
      index={index}
      onIndexChange={setIndex}
      title="Lake view"
    />
  );
}

describe("WholePhoto", () => {
  it("fits the photo inside the frame, over a blurred copy screen readers skip", () => {
    const { container } = render(<WholePhoto src="https://media.example/a.jpg" alt="Hall" className="size-24" />);
    const shown = screen.getByRole("img", { name: "Hall" });
    expect(shown).toHaveClass("object-contain");
    expect(shown).not.toHaveClass("object-cover");

    const fill = container.querySelector("img[aria-hidden]");
    expect(fill).toHaveAttribute("src", "https://media.example/a.jpg");
    expect(fill).toHaveClass("object-cover", "blur-xl");
    expect(container.firstElementChild).toHaveClass("size-24");
  });
});

describe("PhotoViewer", () => {
  it("names itself after the place and counts the photos", () => {
    render(<Viewer />);
    const viewer = screen.getByRole("dialog", { name: "Photos of Lake view" });
    expect(within(viewer).getByText("1 / 3")).toBeInTheDocument();
    expect(within(viewer).getByRole("img", { name: "Front" })).toHaveClass("object-contain");
  });

  it("goes round the photos with the arrow keys", () => {
    render(<Viewer />);
    const viewer = screen.getByRole("dialog");
    fireEvent.keyDown(viewer, { key: "ArrowLeft" });
    expect(within(viewer).getByText("3 / 3")).toBeInTheDocument();
    fireEvent.keyDown(viewer, { key: "ArrowRight" });
    fireEvent.keyDown(viewer, { key: "ArrowRight" });
    expect(within(viewer).getByText("2 / 3")).toBeInTheDocument();
    expect(within(viewer).getByRole("img", { name: "Bedroom" })).toBeInTheDocument();
  });

  it("jumps to a photo from the strip and marks it as the one on screen", () => {
    render(<Viewer />);
    fireEvent.click(screen.getByRole("button", { name: "Show photo 3" }));
    expect(screen.getByRole("button", { name: "Show photo 3" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("img", { name: "Kitchen" })).toBeInTheDocument();
  });

  it("moves on a finger swipe and closes on a drag down", () => {
    const onClose = vi.fn();
    render(<Viewer onClose={onClose} />);
    const stage = screen.getByRole("img", { name: "Front" }).parentElement!;

    fireEvent.pointerDown(stage, { pointerType: "touch", pointerId: 1, clientX: 300, clientY: 300 });
    fireEvent.pointerUp(stage, { pointerType: "touch", pointerId: 1, clientX: 150, clientY: 310 });
    expect(screen.getByText("2 / 3")).toBeInTheDocument();

    fireEvent.pointerDown(stage, { pointerType: "touch", pointerId: 2, clientX: 200, clientY: 200 });
    fireEvent.pointerUp(stage, { pointerType: "touch", pointerId: 2, clientX: 205, clientY: 360 });
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("zooms in on a double tap and back out on the next", () => {
    render(<Viewer />);
    const image = screen.getByRole("img", { name: "Front" });
    const stage = image.parentElement!;
    const tap = (id: number) => {
      fireEvent.pointerDown(stage, { pointerType: "touch", pointerId: id, clientX: 100, clientY: 100 });
      fireEvent.pointerUp(stage, { pointerType: "touch", pointerId: id, clientX: 100, clientY: 100 });
    };
    tap(1);
    tap(2);
    expect(image.style.transform).toContain("scale(2.5)");
    tap(3);
    tap(4);
    expect(image.style.transform).toContain("scale(1)");
  });

  it("hides the strip and the arrows when there is one photo", () => {
    render(
      <PhotoViewer open onOpenChange={() => {}} photos={[photos[0]!]} index={0} onIndexChange={() => {}} title="Lake view" />,
    );
    expect(screen.getByText("1 / 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next photo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show photo 1" })).not.toBeInTheDocument();
  });
});

describe("useSwipe", () => {
  function Frame({ onPrevious, onNext }: { onPrevious: () => void; onNext: () => void }) {
    const swipe = useSwipe({ onPrevious, onNext });
    return <div data-testid="frame" {...swipe.handlers} />;
  }

  it("reads a sideways finger swipe, and leaves a mouse drag and a mostly-vertical scroll alone", () => {
    const onPrevious = vi.fn();
    const onNext = vi.fn();
    render(<Frame onPrevious={onPrevious} onNext={onNext} />);
    const frame = screen.getByTestId("frame");
    const drag = (pointerType: string, dx: number, dy: number) => {
      fireEvent.pointerDown(frame, { pointerType, pointerId: 7, clientX: 200, clientY: 200 });
      fireEvent.pointerUp(frame, { pointerType, pointerId: 7, clientX: 200 + dx, clientY: 200 + dy });
    };

    drag("touch", 80, 5);
    expect(onPrevious).toHaveBeenCalledTimes(1);
    drag("touch", -80, 5);
    expect(onNext).toHaveBeenCalledTimes(1);
    drag("mouse", -120, 0);
    drag("touch", -60, 90);
    drag("touch", -20, 0);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrevious).toHaveBeenCalledTimes(1);
  });
});
