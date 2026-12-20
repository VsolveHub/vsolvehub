import { confirmPartnerStayEnquiry } from "./queries";
import { canConfirmBooking, draftBody, emptyBookingDraft } from "./view/booking-fields";

const mockPost = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ POST: mockPost }) }));
jest.mock("@vsolve/api-client", () => ({ request: (call: () => unknown) => call() }));

it.each([true, false])("sends explicit open_ended=%s when converting a dated enquiry", async (openEnded) => {
  const draft = { ...emptyBookingDraft("2026-12-01", "2027-01-01"), roomId: "r1", openEnded };
  const body = draftBody(draft);
  await confirmPartnerStayEnquiry("e1", body);
  expect(mockPost).toHaveBeenLastCalledWith("/api/v1/partner/stays/enquiries/{enquiry_id}/confirm", {
    params: { path: { enquiry_id: "e1" } },
    body: { ...body, check_out: openEnded ? null : "2027-01-01", open_ended: openEnded },
  });
});

it("requires check-in and a room when rooms are available", () => {
  const draft = emptyBookingDraft("2026-12-01");
  const rooms = [{ id: "r1", label: "101" }];
  expect(canConfirmBooking(emptyBookingDraft(), [], true, true)).toBe(false);
  expect(canConfirmBooking(draft, [], true, true)).toBe(true);
  expect(canConfirmBooking(draft, rooms, true)).toBe(false);
  expect(canConfirmBooking({ ...draft, roomId: "r1" }, rooms, true)).toBe(true);
});
