import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";

import type { StayVisit } from "../model";
import { StayVisitCard } from "./stay-visit-card";
import { refusal } from "./stay-test-data";

const mockPush = jest.fn();
const mockCancel = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  cancelStayVisit: (id: string) => mockCancel(id),
}));

function visit(overrides: Partial<StayVisit> = {}): StayVisit {
  return {
    id: "visit-1",
    property: "prop-1",
    property_title: "Green Villa PG",
    property_slug: "green-villa",
    unit_name: "Double sharing",
    visit_date: "2026-12-14",
    start_time: "10:00:00",
    end_time: "12:00:00",
    message: "",
    status: "REQUESTED",
    reason_text: "",
    booked_at: null,
    host_name: "Ramesh Rao",
    host_phone: "+919876500003",
    created_at: "2026-12-10T08:00:00Z",
    ...overrides,
  } as StayVisit;
}

let client: QueryClient;

async function renderCard(overrides: Partial<StayVisit> = {}) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, "invalidateQueries");
  await render(
    <QueryClientProvider client={client}>
      <StayVisitCard visit={visit(overrides)} />
    </QueryClientProvider>,
  );
  return invalidate;
}

beforeEach(() => {
  mockPush.mockReset();
  mockCancel.mockReset();
});
afterEach(() => client.clear());

describe("StayVisitCard", () => {
  it("shows the property, room, day and time window", async () => {
    await renderCard();
    expect(screen.getByText("Green Villa PG")).toBeTruthy();
    expect(screen.getByText("Room: Double sharing")).toBeTruthy();
    expect(screen.getByText(/Mon, 14 Dec · 10 AM – 12 PM/)).toBeTruthy();
  });

  it("REQUESTED: waits for the owner, hides the number, and can be cancelled", async () => {
    await renderCard({ status: "REQUESTED" });
    expect(screen.getByText("Waiting for the owner")).toBeTruthy();
    expect(screen.getByText("Waiting for the owner to accept. You'll be notified.")).toBeTruthy();
    expect(screen.queryByText("Owner")).toBeNull();
    expect(screen.getByText("Cancel visit")).toBeTruthy();
  });

  it("ACCEPTED: shows the owner's contact and can still be cancelled", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue();
    await renderCard({ status: "ACCEPTED" });
    expect(screen.getByText("Your visit has been successfully accepted. See you there!")).toBeTruthy();
    expect(screen.getByText("Ramesh Rao")).toBeTruthy();
    expect(screen.getByText("Cancel visit")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Call"));
    expect(open).toHaveBeenCalledWith("tel:+919876500003");
    await fireEvent.press(screen.getByLabelText("View Property"));
    expect(mockPush).toHaveBeenCalledWith("/stays/green-villa");
  });

  it("ACCEPTED without a number shows no contact box", async () => {
    await renderCard({ status: "ACCEPTED", host_phone: "" });
    expect(screen.queryByText("Owner")).toBeNull();
  });

  it("DECLINED: says so, gives the reason, and cannot be cancelled", async () => {
    await renderCard({ status: "DECLINED", reason_text: "Owner is travelling" });
    expect(screen.getByText("The owner has not accepted your visit.")).toBeTruthy();
    expect(screen.getByText("Owner is travelling")).toBeTruthy();
    expect(screen.queryByText("Cancel visit")).toBeNull();
    expect(screen.queryByText("Owner")).toBeNull();
  });

  it.each([
    ["CANCELLED", "Cancelled"],
    ["EXPIRED", "Expired"],
  ])("%s: shows %s with no actions", async (status, label) => {
    await renderCard({ status: status as StayVisit["status"] });
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText("Cancel visit")).toBeNull();
    expect(screen.queryByText("Review your stay")).toBeNull();
  });

  it("booked: says Booked and offers a review instead of cancelling", async () => {
    await renderCard({ status: "ACCEPTED", booked_at: "2026-12-12T09:00:00Z" });
    expect(screen.getByText("Booked")).toBeTruthy();
    expect(screen.queryByText("Cancel visit")).toBeNull();
    await fireEvent.press(screen.getByText("Review your stay"));
    expect(mockPush).toHaveBeenCalledWith("/stays/green-villa?review=1");
  });

  it("opens the property from its title", async () => {
    await renderCard();
    await fireEvent.press(screen.getByLabelText("View Green Villa PG"));
    expect(mockPush).toHaveBeenCalledWith("/stays/green-villa");
  });

  it("asks before cancelling, and Keep visit changes nothing", async () => {
    await renderCard();
    await fireEvent.press(screen.getByText("Cancel visit"));
    expect(screen.getByText("Cancel this visit?")).toBeTruthy();
    await fireEvent.press(screen.getByText("Keep visit"));
    expect(mockCancel).not.toHaveBeenCalled();
    expect(screen.queryByText("Cancel this visit?")).toBeNull();
  });

  it.each(["REQUESTED", "ACCEPTED"] as const)("%s: cancelling calls the API and refreshes the visits list", async (status) => {
    mockCancel.mockResolvedValue({});
    const invalidate = await renderCard({ status });
    await fireEvent.press(screen.getByText("Cancel visit"));
    await fireEvent.press(screen.getAllByText("Cancel visit").at(-1)!);
    await waitFor(() => expect(mockCancel).toHaveBeenCalledWith("visit-1"));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["my-stay-visits"] }));
    await waitFor(() => expect(screen.queryByText("Cancel this visit?")).toBeNull());
  });

  it("keeps the card and shows the server's reason when cancelling fails", async () => {
    mockCancel.mockRejectedValue(refusal("visit_not_cancellable", 409, "This visit can no longer be cancelled."));
    await renderCard();
    await fireEvent.press(screen.getByText("Cancel visit"));
    await fireEvent.press(screen.getAllByText("Cancel visit").at(-1)!);
    await waitFor(() => expect(screen.getByText("This visit can no longer be cancelled.")).toBeTruthy());
    expect(screen.getByText("Cancel this visit?")).toBeTruthy();
  });
});
