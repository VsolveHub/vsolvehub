import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HomeSearchField } from "./home-search-field";

/**
 * Voice search on the website, with a stand-in for the browser's recogniser: the mic shows only
 * where the browser can listen, speech fills the search box, and the finished words run the search.
 */

type Handler<T> = ((event: T) => void) | null;

class FakeRecognition {
  static last: FakeRecognition | null = null;
  lang = "";
  interimResults = false;
  continuous = true;
  maxAlternatives = 0;
  onresult: Handler<{ results: { isFinal: boolean; length: number; 0: { transcript: string } }[] }> =
    null;
  onerror: Handler<{ error: string }> = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn();

  constructor() {
    FakeRecognition.last = this;
  }

  hear(text: string, isFinal: boolean) {
    this.onresult?.({ results: [{ isFinal, length: 1, 0: { transcript: text } }] });
  }
}

function renderField() {
  const submitted = vi.fn();
  render(
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        submitted(data.get("q"), data.get("input"));
      }}
    >
      <HomeSearchField />
    </form>,
  );
  return submitted;
}

describe("HomeSearchField voice search", () => {
  beforeEach(() => {
    FakeRecognition.last = null;
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows no microphone where the browser cannot listen", () => {
    vi.unstubAllGlobals();
    renderField();

    expect(screen.queryByRole("button", { name: "Search by voice" })).toBeNull();
    expect(screen.getByRole("searchbox", { name: "Search for a service" })).toBeInTheDocument();
  });

  it("listens in Indian English and shows the words as they are heard", () => {
    renderField();

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => FakeRecognition.last?.hear("ac rep", false));

    expect(FakeRecognition.last?.lang).toBe("en-IN");
    expect(FakeRecognition.last?.interimResults).toBe(true);
    expect(screen.getByRole("searchbox")).toHaveValue("ac rep");
    expect(screen.getByRole("searchbox")).toHaveAttribute(
      "placeholder",
      "Listening… try “AC repair”",
    );
    expect(screen.getByRole("button", { name: "Stop voice search" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("runs the search with the finished words", () => {
    const submitted = renderField();

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => FakeRecognition.last?.hear("ac repair", true));

    // A spoken search says so, for the server's search log.
    expect(submitted).toHaveBeenCalledWith("ac repair", "voice");
  });

  it("searches with the last words heard when listening ends without a final result", () => {
    const submitted = renderField();

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => FakeRecognition.last?.hear("plumber", false));
    act(() => FakeRecognition.last?.onend?.());

    expect(submitted).toHaveBeenCalledWith("plumber", "voice");
    expect(screen.getByRole("button", { name: "Search by voice" })).toBeInTheDocument();
  });

  it("sends a typed search without the voice flag", () => {
    const submitted = renderField();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ac repair" } });
    fireEvent.submit(screen.getByRole("search"));

    expect(submitted).toHaveBeenCalledWith("ac repair", null);
  });

  it("drops the voice flag when the customer types after speaking", () => {
    const submitted = renderField();

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => FakeRecognition.last?.hear("ac repair", true));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "tap leak" } });
    fireEvent.submit(screen.getByRole("search"));

    expect(submitted).toHaveBeenLastCalledWith("tap leak", null);
  });

  it("says so when the microphone is blocked", () => {
    renderField();

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => {
      FakeRecognition.last?.onerror?.({ error: "not-allowed" });
      FakeRecognition.last?.onend?.();
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "The microphone is off for this site. Turn it on from the lock icon in the address bar to search by voice.",
    );
  });

  it("treats silence as no answer, not as a failure", () => {
    renderField();

    fireEvent.click(screen.getByRole("button", { name: "Search by voice" }));
    act(() => {
      FakeRecognition.last?.onerror?.({ error: "no-speech" });
      FakeRecognition.last?.onend?.();
    });

    expect(screen.queryByRole("status")).toBeNull();
  });
});
