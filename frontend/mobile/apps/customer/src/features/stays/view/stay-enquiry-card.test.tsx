import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { usePagedList } from "@vsolve/query/native";
import { Linking, View } from "react-native";

import type { StayEnquiry } from "../model";
import { StayEnquiryCard } from "./stay-enquiry-card";
import { refusal } from "./stay-test-data";

const mockPush = jest.fn();
const mockCancel = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  cancelStayEnquiry: (id: string) => mockCancel(id),
}));

function enquiry(overrides: Partial<StayEnquiry> = {}): StayEnquiry {
  return {
    id: "enq-1",
    property: "prop-1",
    property_title: "Green Villa PG",
    property_slug: "green-villa",
    unit_name: "Double sharing",
    status: "SUBMITTED",
    check_in: "2026-12-20",
    check_out: "2027-01-20",
    stay_length: 1,
    price_period: "MONTH",
    total_quote_paise: 900_000,
    guest_count: 2,
    message: "",
    host_response: "",
    responded_at: null,
    created_at: "2026-12-10T08:00:00Z",
    host_name: "Ramesh Rao",
    host_phone: "+919876500003",
    ...overrides,
  } as StayEnquiry;
}

let client: QueryClient;

async function renderCard(overrides: Partial<StayEnquiry> = {}) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = jest.spyOn(client, "invalidateQueries");
  await render(
    <QueryClientProvider client={client}>
      <StayEnquiryCard enquiry={enquiry(overrides)} />
    </QueryClientProvider>,
  );
  return invalidate;
}

async function withdraw() {
  await fireEvent.press(screen.getByText("Withdraw"));
  await fireEvent.press(screen.getAllByText("Withdraw").at(-1)!);
}

beforeEach(() => {
  mockPush.mockReset();
  mockCancel.mockReset();
});
afterEach(() => client.clear());

describe("StayEnquiryCard", () => {
  it("shows the property, room, guests, estimate, length and dates", async () => {
    await renderCard();
    expect(screen.getByText("Green Villa PG")).toBeTruthy();
    expect(screen.getByText("Double sharing")).toBeTruthy();
    expect(screen.getByText(/2\s+Guests/)).toBeTruthy();
    expect(screen.getByText("Estimate")).toBeTruthy();
    expect(screen.getByText("₹9,000")).toBeTruthy();
    expect(screen.getByText("20/12/2026")).toBeTruthy();
    expect(screen.getByText("20/01/2027")).toBeTruthy();
    expect(screen.getByText("10/12/2026")).toBeTruthy();
  });

  it("says 1 Guest for one guest", async () => {
    await renderCard({ guest_count: 1 });
    expect(screen.getByText(/1\s+Guest$/)).toBeTruthy();
  });

  it("opens the property from its title", async () => {
    await renderCard();
    await fireEvent.press(screen.getByLabelText("View Green Villa PG"));
    expect(mockPush).toHaveBeenCalledWith("/stays/green-villa");
  });

  it("SUBMITTED with the owner's number: says it was sent, shows the owner and the payment note", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue();
    await renderCard({ status: "SUBMITTED" });
    expect(screen.getByText("Sent · The host will call you")).toBeTruthy();
    expect(screen.getByText("Your details have been sent to the owner. They will contact you shortly.")).toBeTruthy();
    expect(screen.getByText("Ramesh Rao")).toBeTruthy();
    expect(screen.getByText("Direct payment to owner.")).toBeTruthy();
    expect(screen.queryByText("The owner will call you shortly.")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Call"));
    expect(open).toHaveBeenCalledWith("tel:+919876500003");
    await fireEvent.press(screen.getByLabelText("View Property"));
    expect(mockPush).toHaveBeenCalledWith("/stays/green-villa");
  });

  it("SUBMITTED before unlocking: says the number is hidden and offers no call", async () => {
    await renderCard({ status: "SUBMITTED", host_phone: "", host_name: "Verified owner" });
    expect(screen.getByText("Owner's number is hidden")).toBeTruthy();
    expect(screen.getByText("The owner has your number and can call you.")).toBeTruthy();
    expect(screen.queryByLabelText("Call")).toBeNull();
  });

  it("RESPONDED: shows the host's message with its date and can be withdrawn", async () => {
    await renderCard({ status: "RESPONDED", host_response: "Room is free from the 20th.", responded_at: "2026-12-11T09:00:00Z" });
    expect(screen.getByText("Host Responded")).toBeTruthy();
    expect(screen.getByText("Host Message (11/12/2026):")).toBeTruthy();
    expect(screen.getByText("Room is free from the 20th.")).toBeTruthy();
    expect(screen.queryByText("The owner will call you shortly.")).toBeNull();
    expect(screen.getByText("Withdraw")).toBeTruthy();
  });

  it("shows the guest's own note", async () => {
    await renderCard({ message: "Moving in with a friend" });
    expect(screen.getByText(/Your Note: Moving in with a friend/)).toBeTruthy();
  });

  it("CONFIRMED: says Booked, can be withdrawn, and offers a review", async () => {
    await renderCard({ status: "CONFIRMED" });
    expect(screen.getByText("Booked")).toBeTruthy();
    expect(screen.getByText("Withdraw")).toBeTruthy();
    await fireEvent.press(screen.getByText("Review your stay"));
    expect(mockPush).toHaveBeenCalledWith("/stays/green-villa?review=1");
  });

  it.each([
    ["DECLINED", "Not available"],
    ["CANCELLED", "Cancelled"],
    ["WITHDRAWN", "Withdrawn"],
    ["EXPIRED", "Expired"],
  ])("%s: shows %s with no withdraw and no review link", async (status, label) => {
    await renderCard({ status: status as StayEnquiry["status"] });
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText("Withdraw")).toBeNull();
    expect(screen.queryByText("Review your stay")).toBeNull();
  });

  it("asks before withdrawing, and Keep enquiry changes nothing", async () => {
    await renderCard();
    await fireEvent.press(screen.getByText("Withdraw"));
    expect(screen.getByText("Withdraw this enquiry?")).toBeTruthy();
    await fireEvent.press(screen.getByText("Keep enquiry"));
    expect(mockCancel).not.toHaveBeenCalled();
    expect(screen.queryByText("Withdraw this enquiry?")).toBeNull();
  });

  it.each(["SUBMITTED", "RESPONDED", "CONFIRMED"] as const)(
    "%s: withdrawing calls the API and refreshes the enquiries list",
    async (status) => {
      mockCancel.mockResolvedValue({});
      const invalidate = await renderCard({ status });
      await withdraw();
      await waitFor(() => expect(mockCancel).toHaveBeenCalledWith("enq-1"));
      await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["my-stay-enquiries"] }));
      await waitFor(() => expect(screen.queryByText("Withdraw this enquiry?")).toBeNull());
    },
  );

  it("keeps the card and shows the server's reason when withdrawing fails", async () => {
    mockCancel.mockRejectedValue(refusal("enquiry_not_cancellable", 409, "This enquiry can no longer be withdrawn."));
    await renderCard();
    await withdraw();
    await waitFor(() => expect(screen.getByText("This enquiry can no longer be withdrawn.")).toBeTruthy());
    expect(screen.getByText("Withdraw this enquiry?")).toBeTruthy();
  });

  it("withdrawing refreshes a paged list under the key Activity and My Stays share", async () => {
    let status: StayEnquiry["status"] = "SUBMITTED";
    const fetchPage = jest.fn(async () => ({ next: null, previous: null, results: [enquiry({ status })] }));
    mockCancel.mockImplementation(async () => {
      status = "WITHDRAWN";
      return {};
    });
    function List() {
      const list = usePagedList(["my-stay-enquiries"], () => fetchPage());
      return <View>{list.items.map((row) => <StayEnquiryCard key={row.id} enquiry={row} />)}</View>;
    }
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <List />
      </QueryClientProvider>,
    );
    await screen.findByText("Sent · The host will call you");
    await withdraw();
    await screen.findByText("Withdrawn");
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Withdraw")).toBeNull();
  });
});
