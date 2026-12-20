import { bookVisitRoom, fetchVisitsPage, updateVisit } from "./stay-visits-queries";

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ GET: mockGet, POST: mockPost }) }));
jest.mock("@vsolve/api-client", () => ({ request: (read: () => unknown) => read() }));
beforeEach(() => jest.clearAllMocks());
it("passes server status filters and cursor to the paged endpoint", async () => {
  await fetchVisitsPage("DECLINED,CANCELLED,EXPIRED", "page2");
  expect(mockGet).toHaveBeenCalledWith("/api/v1/partner/stays/visits", { params: { query: { status: "DECLINED,CANCELLED,EXPIRED", cursor: "page2" } } });
});
it("submits the website's accept and decline bodies", async () => {
  await updateVisit("visit-1", "accept");
  expect(mockPost).toHaveBeenLastCalledWith("/api/v1/partner/stays/visits/{visit_id}/{action}", { params: { path: { visit_id: "visit-1", action: "accept" } }, body: { reason: "", note: "" } });
  await updateVisit("visit-1", "decline", "OTHER", "Choose another date");
  expect(mockPost).toHaveBeenLastCalledWith("/api/v1/partner/stays/visits/{visit_id}/{action}", { params: { path: { visit_id: "visit-1", action: "decline" } }, body: { reason: "OTHER", note: "Choose another date" } });
});
it("links a room booking to the visit so the guest and inventory are updated", async () => {
  const dates = {room_id:"room-1",bed:2,check_in:"2027-01-02",check_out:"2027-01-05"};
  await bookVisitRoom("room-1", "visit-1",dates);
  expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/stays/rooms/{room_id}/{action}", { params: { path: { room_id: "room-1", action: "book" } }, body: { ...dates, visit_id: "visit-1" } });
});
