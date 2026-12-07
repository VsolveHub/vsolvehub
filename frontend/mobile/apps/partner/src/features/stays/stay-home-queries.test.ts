import { readHomePages, fetchStayHomeEnquiries, fetchStayHomeVisits, fetchStayHomeReservations } from "./stay-home-queries";

const mockGet = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ GET: mockGet }) }));
jest.mock("@vsolve/api-client", () => ({ request: (read: () => unknown) => read() }));
beforeEach(() => jest.clearAllMocks());

it("collects all actionable pages without losing callback rows", async () => {
  const read = jest.fn().mockResolvedValueOnce({ results: [1, 2], next: "http://localhost/api/v1/partner/stays/enquiries?cursor=next" }).mockResolvedValueOnce({ results: [3], next: null });
  expect(await readHomePages(read)).toEqual([1, 2, 3]);
  expect(read).toHaveBeenNthCalledWith(2, "next");
});
it("rejects repeated cursors rather than looping indefinitely", async () => {
  await expect(readHomePages(async () => ({ results: [], next: "http://localhost/api/v1/partner/stays/enquiries?cursor=same" }))).rejects.toThrow("next page repeated");
});
it("uses the website's actionable statuses for each Home section", async () => {
  mockGet.mockResolvedValue({ results: [], next: null });
  await fetchStayHomeEnquiries(); await fetchStayHomeVisits(); await fetchStayHomeReservations();
  expect(mockGet.mock.calls.map(([, options]) => options.params.query.status)).toEqual(["SUBMITTED,CONFIRMED", "REQUESTED,ACCEPTED", "CONFIRMED,CHECKED_IN"]);
});
