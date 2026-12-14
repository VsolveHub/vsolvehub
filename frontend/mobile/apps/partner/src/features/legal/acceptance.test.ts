import { recordPartnerApplicationAcceptance } from "./acceptance";

const mockPost = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({ POST: mockPost }),
}));

beforeEach(() => {
  mockPost.mockReset();
});

describe("recordPartnerApplicationAcceptance", () => {
  it("records the Partner Policy, the Terms and the Privacy Policy as accepted at application", () => {
    mockPost.mockResolvedValue({ data: { accepted: [] } });

    recordPartnerApplicationAcceptance();

    expect(mockPost).toHaveBeenCalledWith("/api/v1/legal/acceptances/", {
      body: { documents: ["partner-policy", "terms", "privacy-policy"], shown_at: "application" },
    });
  });

  it("never throws into the submission it follows", async () => {
    mockPost.mockRejectedValue(new TypeError("Network request failed"));

    expect(() => recordPartnerApplicationAcceptance()).not.toThrow();
    await Promise.resolve();
  });
});
