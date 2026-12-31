import { createStayEnquiry, fetchStayQuote, fetchVisitSlots } from "./queries";

const mockGet = jest.fn();
const mockPost = jest.fn();

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => ({ GET: mockGet, POST: mockPost }),
}));

const ok = <T,>(data: T) => ({ data, error: undefined, response: new Response(null, { status: 200 }) });

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(ok({}));
  mockPost.mockResolvedValue(ok({}));
});

describe("stay requests, as the server expects them", () => {
  it("asks for a quote with the price period and guest count the guest chose", async () => {
    await fetchStayQuote({
      property_id: "p1",
      unit_id: "u1",
      check_in: "2026-12-20",
      length: 3,
      price_period: "NIGHT",
      guest_count: 2,
    });
    expect(mockGet).toHaveBeenCalledWith("/api/v1/stays/quote", {
      params: {
        query: {
          property_id: "p1",
          unit_id: "u1",
          check_in: "2026-12-20",
          length: 3,
          price_period: "NIGHT",
          guest_count: 2,
        },
      },
    });
  });

  it("sends an enquiry's length, price period and adults and children as given", async () => {
    const payload = {
      property_id: "p1",
      unit_id: "u1",
      look_id: null,
      check_in: "2026-12-20",
      stay_length: 2,
      price_period: "MONTH" as const,
      guest_count: 3,
      adults: 2,
      children: 1,
      message: "Hi",
    };
    await createStayEnquiry(payload);
    expect(mockPost).toHaveBeenCalledWith("/api/v1/stays/enquire", { body: payload });
  });

  it("reads visiting times for the property, one entry per day", async () => {
    const days = [{ date: "2026-12-12", slots: [{ id: "s1", start_time: "10:00:00", end_time: "12:00:00" }] }];
    mockGet.mockResolvedValue(ok(days));
    await expect(fetchVisitSlots("p1")).resolves.toEqual(days);
    expect(mockGet).toHaveBeenCalledWith("/api/v1/stays/{property_id}/visit-slots", { params: { path: { property_id: "p1" } } });
  });
});
