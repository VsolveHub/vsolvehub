import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BookingArrivalUpdate } from "./booking-arrival-update";

afterEach(cleanup);

describe("booking arrival update", () => {
  it("shows the recorded arrival and today's next update", () => {
    render(<BookingArrivalUpdate arrivedAt="14 Dec, 5:13 pm" isToday />);
    expect(screen.getByRole("heading", { name: "Supervisor arrived" })).toBeInTheDocument();
    expect(screen.getByText("14 Dec, 5:13 pm")).toBeInTheDocument();
    expect(screen.getByText("Attendance update expected this evening")).toBeInTheDocument();
  });

  it("does not promise an evening update or invent a time for an older day", () => {
    render(<BookingArrivalUpdate arrivedAt={null} isToday={false} />);
    expect(screen.queryByText(/this evening/)).not.toBeInTheDocument();
    expect(screen.getByText(/Awaiting the supervisor/)).toBeInTheDocument();
    expect(screen.queryByText(/\d{1,2}:\d{2}/)).not.toBeInTheDocument();
  });
});
