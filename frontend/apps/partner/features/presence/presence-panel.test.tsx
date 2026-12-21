import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { withI18n } from "@/i18n/test-utils";

/**
 * Going online, and what the Partner is told when it does not work.
 *
 * The test this file exists for: a refusal must reach the screen. Django
 * answers `presence/online` with a specific, actionable sentence — "Your
 * required identity documents are not approved" — and the panel used to fold
 * every failure into the badge, where it became "Not sure. We could not confirm
 * whether you are online." That is the copy for *doubt*, and the server was not
 * doubtful; it had refused and said why.
 */

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

/**
 * The Partner's own profile, supplied directly: the panel reads only the areas they work in
 * (`service_areas`) off it, and controlling that is what the area tests below are about.
 */
const profile = {
  data: { service_areas: [] as string[] } as { service_areas: string[] } | undefined,
  isError: false,
  refetch: vi.fn(),
};

/** The agreement after an added PIN ("Get scheduled jobs too?") saves through the profile. */
const agree = { mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false };

vi.mock("@/features/profile/queries", () => ({
  usePartnerProfile: () => profile,
  useUpdatePartnerProfile: () => agree,
}));

const { PresencePanel } = await import("./view/presence-panel");
const { STORAGE_KEY } = await import("./model/stored-session");

const AREA = {
  id: "area-1",
  slug: "hyderabad-500032",
  name: "Hyderabad 500032",
  timezone: "Asia/Kolkata",
  is_accepting_partners: true,
};

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

/** A refusal shaped the way the transport delivers one: resolved, not rejected. */
function refusal(code: string, message: string, status = 403) {
  return {
    data: undefined,
    error: { error: { code, message, details: null, retryable: false, request_id: "req_1" } },
    response: new Response(null, { status }),
  };
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return withI18n(<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>);
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  window.localStorage.clear();
  for (const method of Object.values(client)) method.mockReset();

  profile.data = { service_areas: [AREA.name] };
  profile.isError = false;
  agree.mutate.mockReset();

  // jsdom has no geolocation, and the panel asks for a position before it calls
  // Django at all — without this every test would stop at "Location needed".
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (onSuccess: PositionCallback) =>
        onSuccess({
          coords: { latitude: 17.44, longitude: 78.38, accuracy: 20 },
          timestamp: Date.now(),
        } as GeolocationPosition),
    },
  });
});

afterEach(() => {
  queryClient.clear();
});

async function goOnline() {
  // One tap: there is no area to choose, the server records the session in one of the Partner's own.
  fireEvent.click(await screen.findByRole("button", { name: /go online/i }));
}

describe("after a reload", () => {
  /**
   * Presence lives on the server, but the only record of *which* session was
   * this browser's lived in React state — so a refresh reported "Offline. You
   * will not be offered any jobs" to a Partner whose session was live and who
   * was, in fact, being offered jobs. That is the exact false claim the whole
   * status model exists to prevent, just in the other direction.
   */
  it("restores a session Django still has", async () => {
    window.localStorage.setItem(STORAGE_KEY, "sess-1");
    client.POST.mockResolvedValue(
      ok({
        id: "sess-1",
        service_area_id: AREA.id,
        started_at: new Date().toISOString(),
        last_persisted_heartbeat_at: new Date().toISOString(),
        server_now: new Date().toISOString(),
      }),
    );

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /go offline/i })).toBeInTheDocument(),
    );
    // Confirmed by Django, so the badge may say so.
    expect(screen.getByText("Online")).toBeInTheDocument();
    // Restoring must not re-place the Partner: a heartbeat, never a second
    // `online` call, which would move their recorded location on every refresh.
    expect(client.POST).toHaveBeenCalledTimes(1);
    expect(client.POST.mock.calls[0]![0]).toBe("/api/v1/partner/presence/heartbeat/");
  });

  it("treats the answer as a fresh beat, not the timestamp inside it", async () => {
    /**
     * Django persists `last_persisted_heartbeat_at` at most once every
     * `PARTNER_PRESENCE_DB_TOUCH_SECONDS` (300s) and serves presence from cache
     * in between, so a perfectly healthy session reports a timestamp minutes
     * old. Reading it as "when we last heard from the server" — against a 90s
     * staleness threshold — declared "Connection lost" on every restore of a
     * session that was never lost. What the response proves is that the server
     * answered *now*.
     */
    window.localStorage.setItem(STORAGE_KEY, "sess-1");
    const persistedLongAgo = new Date(Date.now() - 4 * 60 * 1000).toISOString();
    client.POST.mockResolvedValue(
      ok({
        id: "sess-1",
        service_area_id: AREA.id,
        started_at: persistedLongAgo,
        last_persisted_heartbeat_at: persistedLongAgo,
        server_now: new Date().toISOString(),
      }),
    );

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /go offline/i })).toBeInTheDocument(),
    );
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.queryByText(/connection lost/i)).not.toBeInTheDocument();
  });

  it("forgets a session Django no longer has", async () => {
    window.localStorage.setItem(STORAGE_KEY, "sess-expired");
    client.POST.mockResolvedValue(
      refusal("partner_presence_invalid", "This online session has expired. Go online again.", 409),
    );

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /go online/i })).toBeInTheDocument(),
    );
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("says nothing about a Partner who was never online", async () => {
    render(<PresencePanel consentVersion="2026-07" />, { wrapper });

    await screen.findByRole("button", { name: /go online/i });
    // No stored session means no probe: an idle Partner must not spend a
    // request on every page load.
    expect(client.POST).not.toHaveBeenCalled();
  });
});

describe("going online from a cold offline load", () => {
  /**
   * The panel loaded with nothing in storage, so the mount probe had nothing to
   * confirm — and never marked itself complete. The id written by a successful
   * "Go online" then re-read as an unconfirmed stored session, and the panel
   * froze on "Checking" until a reload. Going online must land on "Online" in
   * the same page load that requested it.
   */
  it("shows Online, not Checking, once Django confirms the session", async () => {
    client.POST.mockResolvedValue(
      ok({
        id: "sess-new",
        service_area_id: AREA.id,
        started_at: new Date().toISOString(),
        last_persisted_heartbeat_at: new Date().toISOString(),
        server_now: new Date().toISOString(),
      }),
    );

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });
    await goOnline();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /go offline/i })).toBeInTheDocument(),
    );
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.queryByText(/checking/i)).not.toBeInTheDocument();
  });
});

describe("when Django refuses to put the Partner online", () => {
  it("shows the reason the server gave", async () => {
    client.POST.mockResolvedValue(
      refusal(
        "partner_not_operationally_eligible",
        "Your required identity documents are not approved.",
      ),
    );

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });
    await goOnline();

    await waitFor(() =>
      expect(
        screen.getByText(/your required identity documents are not approved/i),
      ).toBeInTheDocument(),
    );
  });

  it("still refuses to claim the Partner is online", async () => {
    // The badge must not improve just because the failure is now legible.
    client.POST.mockResolvedValue(
      refusal("partner_not_operationally_eligible", "Your required identity documents are not approved."),
    );

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });
    await goOnline();

    await waitFor(() => expect(screen.getByText(/not sure/i)).toBeInTheDocument());
    expect(screen.queryByText(/^online$/i)).not.toBeInTheDocument();
  });
});


describe("recurring heartbeat while online", () => {
  it("sends consent_version alongside location during heartbeat", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      client.POST.mockImplementation(async (url: string) => {
        if (url === "/api/v1/partner/presence/online/") {
          return ok({
            id: "sess-new",
            service_area_id: AREA.id,
            started_at: new Date().toISOString(),
            last_persisted_heartbeat_at: new Date().toISOString(),
            server_now: new Date().toISOString(),
          });
        }
        if (url === "/api/v1/partner/presence/heartbeat/") {
          return ok({
            id: "sess-new",
            service_area_id: AREA.id,
            started_at: new Date().toISOString(),
            last_persisted_heartbeat_at: new Date().toISOString(),
            server_now: new Date().toISOString(),
          });
        }
        return ok({});
      });

      render(<PresencePanel consentVersion="2026-07" />, { wrapper });
      await goOnline();

      await waitFor(() =>
        expect(screen.getByRole("button", { name: /go offline/i })).toBeInTheDocument(),
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      await waitFor(() => {
        const heartbeatCalls = client.POST.mock.calls.filter(
          (call) => call[0] === "/api/v1/partner/presence/heartbeat/",
        );
        expect(heartbeatCalls.length).toBeGreaterThanOrEqual(1);
        expect(heartbeatCalls[0]![1]).toEqual({
          body: {
            session_id: "sess-new",
            latitude: "17.440000",
            longitude: "78.380000",
            accuracy_m: 20,
            consent_version: "2026-07",
          },
        });
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("where the Partner works", () => {
  /**
   * There used to be an area picker here that listed every open area on the platform, not the
   * Partner's own, so Going online failed for anyone who did not work in the area it pre-selected.
   */
  it("goes online with one tap and sends no area", async () => {
    client.POST.mockResolvedValue(
      ok({
        id: "sess-new",
        service_area_id: AREA.id,
        started_at: new Date().toISOString(),
        last_persisted_heartbeat_at: new Date().toISOString(),
        server_now: new Date().toISOString(),
      }),
    );

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });
    await goOnline();

    await waitFor(() => expect(client.POST).toHaveBeenCalledWith("/api/v1/partner/presence/online/", expect.anything()));
    const body = client.POST.mock.calls.find((call) => call[0] === "/api/v1/partner/presence/online/")![1].body;
    expect(body).not.toHaveProperty("service_area_id");
    expect(body).toMatchObject({ latitude: "17.440000", longitude: "78.380000", consent_version: "2026-07" });
  });

  it("shows the Partner's own areas, read-only, and lists them all on tap", async () => {
    profile.data = { service_areas: ["Hyderabad 500016 - Ameerpet", "Hyderabad 500072 - Kukatpally"] };

    render(<PresencePanel consentVersion="2026-07" />, { wrapper });

    expect(await screen.findByText("Hyderabad 500016 - Ameerpet +1 more")).toBeInTheDocument();
    expect(screen.queryByText(/high booking demand/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /working in/i }));
    expect(await screen.findByText("Where you work")).toBeInTheDocument();
    expect(screen.getByText("Hyderabad 500072 - Kukatpally")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /chat on whatsapp/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://wa.me/918790564634?text="),
    );
  });

  it("says before the tap that there is no working area yet, and cannot go online", async () => {
    profile.data = { service_areas: [] };
    client.GET.mockResolvedValue(ok(NO_PINS));

    render(<PresencePanel consentVersion="2026-07" canAddPins />, { wrapper });

    expect(await screen.findByText("No working area yet")).toBeInTheDocument();
    expect(screen.getByText("Add your PIN code to get jobs.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add PIN code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /go online/i })).toBeDisabled();
  });
});

const NO_PINS = { areas: [], requests: [], max_requests: 5 };

function pinAnswer(outcome: string, extra: Record<string, unknown> = {}) {
  return {
    outcome,
    postal_code: "500033",
    place: "Hyderabad",
    area_name: "East",
    distance_km: null,
    base_postal_code: "",
    leaving_area_names: [],
    ...extra,
  };
}

async function addPin(pin: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Add PIN code" }));
  fireEvent.change(await screen.findByLabelText("PIN code"), { target: { value: pin } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
}

function pinBodies() {
  return client.POST.mock.calls.filter((call) => call[0] === "/api/v1/partner/area-pins/").map((call) => call[1].body);
}

describe("adding a PIN code from Home", () => {
  beforeEach(() => {
    profile.data = { service_areas: [] };
    client.GET.mockResolvedValue(ok(NO_PINS));
  });

  it("adds an open area at once and then asks about scheduled jobs", async () => {
    client.POST.mockResolvedValue(ok(pinAnswer("ADDED")));

    render(<PresencePanel consentVersion="2026-07" variant="driver" canAddPins />, { wrapper });
    await addPin("500033");

    expect(await screen.findByText("500033 added")).toBeInTheDocument();
    expect(pinBodies()).toEqual([{ postal_code: "500033", move_base: false }]);
    expect(screen.getByText("Get scheduled jobs too?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, I agree" }));
    expect(agree.mutate).toHaveBeenCalledWith({ scheduled_consent: true }, expect.anything());
  });

  it("refuses a PIN that is not six digits without asking the server", async () => {
    render(<PresencePanel consentVersion="2026-07" variant="driver" canAddPins />, { wrapper });
    await addPin("5000");

    expect(await screen.findByText("Enter a 6-digit PIN code.")).toBeInTheDocument();
    expect(pinBodies()).toEqual([]);
  });

  it("asks before moving the starting point for a far PIN, then sends the same PIN again", async () => {
    client.POST.mockResolvedValueOnce(
      ok(pinAnswer("MOVE_NEEDED", { distance_km: 22, base_postal_code: "500032", leaving_area_names: ["West"] })),
    ).mockResolvedValueOnce(ok(pinAnswer("ADDED")));

    render(<PresencePanel consentVersion="2026-07" variant="driver" canAddPins />, { wrapper });
    await addPin("500033");

    expect(await screen.findByText("500033 is far away")).toBeInTheDocument();
    expect(screen.getByText(/22 km from 500032/)).toBeInTheDocument();
    expect(screen.getByText("You’ll stop getting jobs in: West")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, I work here now" }));

    expect(await screen.findByText("500033 added")).toBeInTheDocument();
    expect(pinBodies()).toEqual([
      { postal_code: "500033", move_base: false },
      { postal_code: "500033", move_base: true },
    ]);
  });

  it("says a saved PIN is waiting instead of asking again", async () => {
    client.GET.mockResolvedValue(
      ok({
        ...NO_PINS,
        requests: [
          {
            id: "req-1",
            postal_code: "500099",
            place: null,
            status: "WAITING",
            covering_area_id: null,
            covering_area_name: null,
            created_at: new Date().toISOString(),
            notified_at: null,
            dismissed_at: null,
          },
        ],
      }),
    );

    render(<PresencePanel consentVersion="2026-07" variant="driver" canAddPins />, { wrapper });

    expect(await screen.findByText("PIN code saved")).toBeInTheDocument();
    expect(screen.getByText("We’ll add 500099 when we start there.")).toBeInTheDocument();
  });

  /**
   * Home shows every Partner the "driver" layout, so the layout must not decide this: the first
   * release did, and service Partners on Home saw only WhatsApp.
   */
  it("offers Add PIN code on Home to a service Partner who already has an area", async () => {
    profile.data = { service_areas: [AREA.name] };
    client.POST.mockResolvedValue(ok(pinAnswer("ADDED")));

    render(<PresencePanel consentVersion="2026-07" variant="driver" canAddPins />, { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: /working in/i }));
    fireEvent.click(screen.getByRole("button", { name: "Add PIN code" }));
    fireEvent.change(await screen.findByLabelText("PIN code"), { target: { value: "500033" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("500033 added")).toBeInTheDocument();
    expect(screen.queryByText("Need another area? Talk to us and we will add it.")).not.toBeInTheDocument();
  });

  it("keeps WhatsApp for captains, who do not add PIN codes", async () => {
    render(<PresencePanel consentVersion="2026-07" variant="driver" />, { wrapper });

    expect(await screen.findByText("No working area yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add PIN code" })).not.toBeInTheDocument();
    expect(client.GET).not.toHaveBeenCalledWith("/api/v1/partner/area-pins/");
  });
});
