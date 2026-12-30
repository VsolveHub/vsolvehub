import { currentRental } from "./current-rental";

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({}), useAuthStore: () => "signedIn" }));
jest.mock("expo-router", () => ({ useRouter: () => ({}) }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("./place-sheet", () => ({ PlaceSheet: () => null }));

const rental = (id: string, status: string, starts_at: string) => ({ id, status, starts_at }) as never;

describe("the rental shown on the rental home", () => {
  it("is the vehicle that is out, before any that is coming up", () => {
    const out = rental("a", "HANDOVER", "2027-01-01T10:00:00Z");
    expect(currentRental([out], [rental("b", "CONFIRMED", "2027-01-02T10:00:00Z")])).toEqual({
      title: "Active rental",
      rental: out,
    });
  });

  it("else the next confirmed one, and never one still unpaid", () => {
    const soon = rental("b", "CONFIRMED", "2027-01-02T10:00:00Z");
    const upcoming = [
      rental("c", "PENDING_PAYMENT", "2027-01-01T10:00:00Z"),
      rental("d", "CONFIRMED", "2027-01-09T10:00:00Z"),
      soon,
    ];
    expect(currentRental([], upcoming)).toEqual({ title: "Upcoming rental", rental: soon });
    expect(currentRental([], [])).toBeNull();
  });
});
