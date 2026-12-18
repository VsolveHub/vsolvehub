import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Schemas } from "@vsolve/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { withI18n } from "@/i18n/test-utils";
import { AreasStep } from "./areas-step";

const post = vi.fn();
const getPlaces = vi.fn();
vi.mock("@/lib/api/browser", () => ({
  getApiClient: () => ({ POST: post, GET: getPlaces }),
}));

function ok(data: unknown) {
  return { data, response: { ok: true, headers: { get: () => null } } };
}

const mockAreas = [
  {
    id: "area-1",
    name: "Mahbubnagar Town",
    slug: "mahbubnagar-town",
    timezone: "Asia/Kolkata",
    is_accepting_partners: true,
    postal_codes: ["509001", "509002"],
  },
  {
    id: "area-2",
    name: "Jadcherla",
    slug: "jadcherla",
    timezone: "Asia/Kolkata",
    is_accepting_partners: true,
    postal_codes: ["509301"],
  },
];

let referenceServiceAreas = mockAreas;
let isReferencePending = false;
let isReferenceError = false;

vi.mock("../reference-queries", () => ({
  useApplicationReference: () => ({
    serviceAreas: referenceServiceAreas,
    isPending: isReferencePending,
    isError: isReferenceError,
    refetch: vi.fn(),
  }),
}));

let mockDraft = {
  serviceAreaIds: [] as string[],
  requestedPostalCodes: [] as string[],
};
let mockApplication: Partial<Schemas["PartnerApplication"]> | null = null;
let updateMock = vi.fn();
let isReadOnly = false;

vi.mock("./application-editor", () => ({
  useApplicationEditor: () => ({
    draft: mockDraft,
    update: updateMock,
    application: mockApplication,
    isReadOnly,
  }),
  useProceedDisabled: vi.fn(),
}));

function renderStep() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    withI18n(
      <QueryClientProvider client={queryClient}>
        <AreasStep />
      </QueryClientProvider>,
    ),
  );
}

describe("AreasStep", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    post.mockReset();
    getPlaces.mockReset().mockResolvedValue(ok({ results: [] }));
    referenceServiceAreas = mockAreas;
    isReferencePending = false;
    isReferenceError = false;
    mockDraft = {
      serviceAreaIds: [],
      requestedPostalCodes: [],
    };
    mockApplication = {
      area_requests: [],
    };
    updateMock = vi.fn((patch) => {
      Object.assign(mockDraft, patch);
    });
    isReadOnly = false;
  });

  it("requires a distance, then saves just the starting point and radius", async () => {
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: (done: (fix: unknown) => void) =>
        done({ coords: { latitude: 17.4, longitude: 78.3, accuracy: 20 } }) },
    });
    post.mockResolvedValueOnce(ok({ postal_code: "509001", locality: "Town" }))
      .mockResolvedValueOnce(ok({ areas: ["Town", "Jadcherla"], pending: false }));
    renderStep();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText("Jadcherla")).toBeNull();
    fireEvent.click(screen.getByText("Find my area"));
    const distance = await screen.findByText("10 km");
    expect(updateMock).not.toHaveBeenCalled();
    fireEvent.click(distance);
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith({
      requestedPostalCodes: [],
      workBase: { base_postal_code: "509001", base_latitude: "17.400000",
        base_longitude: "78.300000", travel_radius_km: 10 },
    }));
    expect(post.mock.calls[1]?.[0]).toBe("/api/v1/partner/coverage-preview/");
  });

  it("keeps search available after GPS denial and only requests an uncovered PIN", async () => {
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: (_ok: unknown, fail: (error: unknown) => void) => fail({ code: 1 }) },
    });
    renderStep();
    fireEvent.click(screen.getByText("Find my area"));
    await screen.findByText(/permission is off/);
    const input = screen.getByPlaceholderText("Search area or PIN code");
    fireEvent.change(input, { target: { value: "509001" } });
    expect(screen.queryByText("Request PIN 509001")).toBeNull();
    fireEvent.change(input, { target: { value: "500099" } });
    fireEvent.click(screen.getByText("Request PIN 500099"));
    expect(updateMock).toHaveBeenCalledWith({ requestedPostalCodes: ["500099"] });
  });

  it("resolves a typed place before showing distances and blocks an empty preview", async () => {
    const place = { label: "Jadcherla, Telangana", latitude: "16.760000", longitude: "78.140000" };
    getPlaces.mockResolvedValueOnce(ok({ results: [place] }));
    post.mockResolvedValueOnce(ok({ postal_code: "509301", locality: "Jadcherla" }))
      .mockResolvedValueOnce(ok({ areas: [], pending: false }));
    renderStep();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Jadcherla" } });
    fireEvent.click(await screen.findByText(place.label));
    fireEvent.click(await screen.findByText("5 km"));
    expect(await screen.findByText("No open areas nearby.")).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("keeps existing coverage until the partner confirms a change", () => {
    mockDraft.serviceAreaIds = ["area-1"];
    renderStep();
    expect(screen.getByText(/saved areas stay active/)).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("limits requests to five", () => {
    mockDraft.requestedPostalCodes = ["510001", "510002", "510003", "510004", "510005"];
    renderStep();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "510006" } });
    fireEvent.click(screen.getByText("Request PIN 510006"));
    expect(screen.getByText(/up to 5 PIN codes/)).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });
});
