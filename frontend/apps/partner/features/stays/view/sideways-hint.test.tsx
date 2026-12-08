import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { withI18n } from "@/i18n/test-utils";

import { SidewaysHint } from "./sideways-hint";

/** jsdom never loads a picture, so a stand-in reports each photo's size from its address. */
const sizes: Record<string, [number, number]> = {
  "https://media.example/wide.jpg": [1600, 1200],
  "https://media.example/square.jpg": [1000, 1050],
  "https://media.example/upright.jpg": [900, 1600],
};

class SizedImage {
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  set src(url: string) {
    [this.naturalWidth, this.naturalHeight] = sizes[url] ?? [0, 0];
    queueMicrotask(() => this.onload?.());
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the hold-it-sideways tip", () => {
  it("stays out of the way while every photo is wide, or near enough square", async () => {
    vi.stubGlobal("Image", SizedImage);
    render(withI18n(<SidewaysHint urls={["https://media.example/wide.jpg", "https://media.example/square.jpg"]} />));
    await Promise.resolve();
    expect(screen.queryByText(/hold your phone sideways/)).not.toBeInTheDocument();
  });

  it("appears once an upright photo is added", async () => {
    vi.stubGlobal("Image", SizedImage);
    render(withI18n(<SidewaysHint urls={["https://media.example/wide.jpg", "https://media.example/upright.jpg"]} />));
    expect(await screen.findByText(/hold your phone sideways/)).toBeInTheDocument();
  });

  it("goes again when the upright photo is removed", async () => {
    vi.stubGlobal("Image", SizedImage);
    const view = render(withI18n(<SidewaysHint urls={["https://media.example/upright.jpg"]} />));
    await screen.findByText(/hold your phone sideways/);
    view.rerender(withI18n(<SidewaysHint urls={["https://media.example/wide.jpg"]} />));
    expect(screen.queryByText(/hold your phone sideways/)).not.toBeInTheDocument();
  });
});
