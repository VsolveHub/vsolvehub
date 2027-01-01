import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dialog } from "./dialog";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Dialog", () => {
  it("opens with showModal(), in the top layer", () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");

    render(
      <Dialog open onOpenChange={() => {}} title="Remove item">
        body
      </Dialog>,
    );

    expect(showModal).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Remove item" })).not.toHaveAttribute("aria-modal");
  });

  it("closeButtonOnly ignores Escape and a click outside, and still closes from the button", () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange} title="Edit" closeButtonOnly>
        body
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog");

    const escape = createEvent("cancel", dialog, { cancelable: true });
    fireEvent(dialog, escape);
    fireEvent.click(dialog);
    expect(escape.defaultPrevented).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
