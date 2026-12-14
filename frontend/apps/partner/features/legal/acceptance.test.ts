import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ POST: vi.fn() }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { recordPartnerApplicationAcceptance } = await import("./acceptance");

beforeEach(() => {
  client.POST.mockReset();
});

describe("recordPartnerApplicationAcceptance", () => {
  it("records the Partner Policy, the Terms and the Privacy Policy as accepted at application", () => {
    client.POST.mockResolvedValue({ data: { accepted: [] }, error: undefined, response: new Response(null, { status: 201 }) });

    recordPartnerApplicationAcceptance();

    expect(client.POST).toHaveBeenCalledWith("/api/v1/legal/acceptances/", {
      body: { documents: ["partner-policy", "terms", "privacy-policy"], shown_at: "application" },
    });
  });

  it("never throws into the submission it follows", async () => {
    client.POST.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(() => recordPartnerApplicationAcceptance()).not.toThrow();
    await Promise.resolve();
  });
});
