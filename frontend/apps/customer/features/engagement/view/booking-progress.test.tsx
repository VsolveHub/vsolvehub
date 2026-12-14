import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BookingProgress } from "./booking-progress";

afterEach(cleanup);

describe("booking progress", () => {
  it.each([
    ["PENDING_START", "Booked"],
    ["ACTIVE", "In progress"],
    ["COMPLETING", "Review"],
    ["COMPLETED", "Completed"],
    ["WARRANTY", "Completed"],
    ["CLOSED", "Completed"],
  ] as const)("marks the current step for %s", (status, label) => {
    render(<BookingProgress status={status} />);
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent(label);
  });

  it.each(["DISPUTED", "CANCELLED"] as const)("omits normal progress for %s", (status) => {
    render(<BookingProgress status={status} />);
    expect(screen.queryByRole("list")).toBeNull();
  });
});
