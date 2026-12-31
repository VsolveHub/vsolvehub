import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CarOwnerPanel } from "./car-owner-panel";
import { SharedRules } from "./shared-rules";

const api = vi.hoisted(() => {
  const posts: { path: string; body: unknown }[] = [];
  const answers: Record<string, unknown> = {};
  const ok = (data: unknown) => Promise.resolve({ data, response: new Response(null, { status: 200 }) });
  return {
    posts,
    answers,
    client: {
      GET: (path: string) => ok(answers[path]),
      POST: (path: string, init?: { body?: unknown }) => {
        posts.push({ path, body: init?.body });
        return ok(answers[path] ?? {});
      },
    },
  };
});

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => api.client }));

const show = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {node}
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.posts.length = 0;
});

describe("shared trip rules", () => {
  it("saves every value the first time, money in paise", async () => {
    api.answers["/api/v1/operations/shared-trips/rules/"] = { current: null, history: [] };
    show(<SharedRules />);

    fireEvent.click(await screen.findByRole("button", { name: /save the first rules/i }));

    await waitFor(() => expect(api.posts).toHaveLength(1));
    expect(api.posts[0]!.body).toMatchObject({
      base_version: 0,
      platform_fee_paise: 4900,
      fare_per_km_paise: 153,
      wait_minutes: 5,
      book_ahead_days: 30,
    });
  });

  it("will not save a value outside its limits", async () => {
    api.answers["/api/v1/operations/shared-trips/rules/"] = { current: null, history: [] };
    show(<SharedRules />);

    fireEvent.change(await screen.findByLabelText(/wrong pin tries/i), { target: { value: "1" } });

    expect(screen.getByRole("button", { name: /save the first rules/i })).toBeDisabled();
  });
});

describe("women-only verification", () => {
  it("verifies a driver who asked to offer women-only rides", async () => {
    const car = {
      make_model: "Maruti Swift",
      colour: "White",
      registration_number: "TS09AB1234",
      passenger_seats: 4,
      has_ac: true,
      terms_accepted_at: "2026-12-29T10:00:00Z",
      wants_women_only: true,
      woman_verified_at: null,
    };
    api.answers["/api/v1/operations/shared-trips/car-owners/{partner_id}/"] = car;
    api.answers["/api/v1/operations/shared-trips/car-owners/{partner_id}/woman-check/"] = {
      ...car,
      woman_verified_at: "2026-12-29T11:00:00Z",
    };
    show(<CarOwnerPanel partnerId="p1" />);

    fireEvent.click(await screen.findByRole("button", { name: /verify as a woman driver/i }));

    expect(await screen.findByText("Verified woman driver")).toBeInTheDocument();
    expect(api.posts[0]!.body).toEqual({ verified: true });
  });
});
