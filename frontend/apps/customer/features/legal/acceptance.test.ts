import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ POST: vi.fn() }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { recordLegalAcceptance, SIGN_IN_DOCUMENTS } = await import("./acceptance");

beforeEach(() => {
  client.POST.mockReset();
  client.POST.mockResolvedValue({ data: { accepted: [] }, error: undefined, response: new Response(null, { status: 201 }) });
});

describe("recordLegalAcceptance", () => {
  it("records the documents the screen named, once each, with where they were shown", () => {
    recordLegalAcceptance(["terms", "privacy-policy", "terms"], "checkout");

    expect(client.POST).toHaveBeenCalledWith("/api/v1/legal/acceptances/", {
      body: { documents: ["terms", "privacy-policy"], shown_at: "checkout" },
    });
  });

  it("records the Terms and the Privacy Policy at sign-in", () => {
    recordLegalAcceptance(SIGN_IN_DOCUMENTS, "sign_in");

    expect(client.POST).toHaveBeenCalledWith("/api/v1/legal/acceptances/", {
      body: { documents: ["terms", "privacy-policy"], shown_at: "sign_in" },
    });
  });

  it("sends nothing when the screen named nothing", () => {
    recordLegalAcceptance([], "booking");
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("never throws into the sign-in or payment it belongs to", async () => {
    client.POST.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(() => recordLegalAcceptance(["terms"], "sign_in")).not.toThrow();
    await Promise.resolve();
  });
});
