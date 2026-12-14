import { recordLegalAcceptance, SIGN_IN_DOCUMENTS } from "./acceptance";

const mockPost = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({ POST: mockPost }),
}));

beforeEach(() => {
  mockPost.mockReset();
  mockPost.mockResolvedValue({ data: { accepted: [] } });
});

describe("recordLegalAcceptance", () => {
  it("records the documents the screen named, once each, with where they were shown", () => {
    recordLegalAcceptance(["terms", "privacy-policy", "terms"], "checkout");

    expect(mockPost).toHaveBeenCalledWith("/api/v1/legal/acceptances/", {
      body: { documents: ["terms", "privacy-policy"], shown_at: "checkout" },
    });
  });

  it("records the Terms and the Privacy Policy at sign-in", () => {
    recordLegalAcceptance(SIGN_IN_DOCUMENTS, "sign_in");

    expect(mockPost).toHaveBeenCalledWith("/api/v1/legal/acceptances/", {
      body: { documents: ["terms", "privacy-policy"], shown_at: "sign_in" },
    });
  });

  it("sends nothing when the screen named nothing", () => {
    recordLegalAcceptance([], "booking");
    expect(mockPost).not.toHaveBeenCalled();
  });
});
