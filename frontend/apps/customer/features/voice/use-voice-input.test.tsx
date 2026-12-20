import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeRecognition } from "./fake-recognition";
import { joinSpoken, useVoiceInput, voicePlaceholder } from "./use-voice-input";
import { VoiceMessage, VoiceMicButton } from "./voice-mic-button";

/**
 * Voice input on the website, with a stand-in for the browser's recogniser. A browser listens with
 * one recogniser at a time, so these check that starting one mic quietly stops any other.
 */

function Mic({
  name,
  onFinal,
  placement,
}: {
  name: string;
  onFinal: (text: string) => void;
  placement?: "below" | "inline";
}) {
  const voice = useVoiceInput({ onPartial: () => undefined, onFinal });
  return (
    <section aria-label={name}>
      <input aria-label={`${name} box`} placeholder={voicePlaceholder(voice.listening, "Search services...", "AC repair")} />
      <VoiceMicButton voice={voice} />
      <VoiceMessage voice={voice} placement={placement} />
    </section>
  );
}

beforeEach(() => {
  FakeRecognition.install();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useVoiceInput (website)", () => {
  it("suggests something to say while listening", () => {
    render(<Mic name="Header" onFinal={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));

    expect(screen.getByRole("textbox", { name: "Header box" })).toHaveAttribute(
      "placeholder",
      "Listening… try “AC repair”",
    );
  });

  it("stops the first mic, without its words, when a second one starts", () => {
    const header = vi.fn();
    const bookings = vi.fn();
    render(
      <>
        <Mic name="Header" onFinal={header} />
        <Mic name="Bookings" onFinal={bookings} />
      </>,
    );
    const headerArea = within(screen.getByRole("region", { name: "Header" }));
    const bookingsArea = within(screen.getByRole("region", { name: "Bookings" }));

    fireEvent.click(headerArea.getByRole("button", { name: "Search by voice" }));
    const first = FakeRecognition.last!;
    act(() => first.hear("plumb", false));
    fireEvent.click(bookingsArea.getByRole("button", { name: "Search by voice" }));

    expect(first.abort).toHaveBeenCalled();
    expect(headerArea.getByRole("button", { name: "Search by voice" })).toBeInTheDocument();
    expect(bookingsArea.getByRole("button", { name: "Stop voice search" })).toBeInTheDocument();

    act(() => FakeRecognition.last!.hear("ac repair", true));
    expect(bookings).toHaveBeenCalledWith("ac repair");
    expect(header).not.toHaveBeenCalled();
  });

  it("says so when voice needs the internet, on its own line where asked", () => {
    render(<Mic name="Rentals" onFinal={vi.fn()} placement="inline" />);

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => {
      FakeRecognition.last!.onerror?.({ error: "network" });
      FakeRecognition.last!.onend?.();
    });

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Voice needs the internet. Check your connection and try again.");
    expect(status).not.toHaveClass("absolute");
  });

  it("clears its message after a few seconds", () => {
    vi.useFakeTimers();
    try {
      render(<Mic name="Header" onFinal={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
      act(() => {
        FakeRecognition.last!.onerror?.({ error: "audio-capture" });
        FakeRecognition.last!.onend?.();
      });
      expect(screen.getByRole("status")).toHaveTextContent("We couldn't hear that. Tap the mic and try again.");

      act(() => vi.advanceTimersByTime(6_000));
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("joinSpoken", () => {
  it("adds the spoken words after what was typed", () => {
    expect(joinSpoken("", "AC repair")).toBe("AC repair");
    expect(joinSpoken("Need help with  ", "AC repair")).toBe("Need help with AC repair");
  });
});
