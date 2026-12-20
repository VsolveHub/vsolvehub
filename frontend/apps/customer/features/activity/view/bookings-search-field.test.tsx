import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeRecognition } from "@/features/voice/fake-recognition";

import { BookingsSearchField } from "./bookings-search-field";

function SearchHarness() {
  const [value, setValue] = useState("");
  return (
    <div>
      <BookingsSearchField value={value} onChange={setValue} />
      <p>Query: {value || "(empty)"}</p>
    </div>
  );
}

describe("BookingsSearchField", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("filters by spoken words, and keeps the mic beside Clear so listening can be stopped", () => {
    FakeRecognition.install();
    render(<SearchHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => FakeRecognition.last!.hear("AC repair", false));

    expect(screen.getByText("Query: AC repair")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /clear search/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop voice search" }));
    expect(FakeRecognition.last!.stop).toHaveBeenCalled();
    expect(screen.getByText("Query: AC repair")).toBeInTheDocument();
  });

  it("has an accessible name and the production placeholder", () => {
    render(<BookingsSearchField value="" onChange={() => undefined} />);

    expect(screen.getByRole("searchbox", { name: /search bookings/i })).toHaveAttribute(
      "placeholder",
      "Search by service name, booking ID or keyword…",
    );
  });

  it("clears the query without a page reload", () => {
    render(<SearchHarness />);
    const input = screen.getByRole("searchbox", { name: /search bookings/i });

    fireEvent.change(input, { target: { value: "Grooming" } });
    expect(screen.getByText("Query: Grooming")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /clear search/i }));
    expect(screen.getByText("Query: (empty)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /clear search/i })).not.toBeInTheDocument();
  });
});
