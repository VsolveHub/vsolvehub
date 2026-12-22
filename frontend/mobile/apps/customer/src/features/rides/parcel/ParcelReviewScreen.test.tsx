import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { useEffect } from "react";

import { ParcelDraftProvider, useParcelDraft } from "./draft";
import { emptyEnd, type ParcelEnd } from "./model";
import { ParcelReviewScreen } from "./ParcelReviewScreen";

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
let mockCanGoBack = true;
const mockBook = jest.fn();
const mockFindOpenRide = jest.fn();
const mockQuoteRefetch = jest.fn();
const mockRulesRefetch = jest.fn();
let mockQuotes: Record<string, unknown>;
let mockRules: Record<string, unknown>;

class MockApiError extends Error {
  readonly api = true;
  constructor(
    readonly code: string,
    message = "",
  ) {
    super(message || code);
  }
}

jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
    canGoBack: () => mockCanGoBack,
    replace: mockReplace,
    dismissTo: mockDismissTo,
  }),
  useLocalSearchParams: () => ({
    pickupLat: "17.440000",
    pickupLng: "78.350000",
    pickupLabel: "Gachibowli Stadium",
    dropLat: "17.450000",
    dropLng: "78.380000",
    dropLabel: "Hitec City",
    vehicle: "BIKE",
  }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/api-client", () => ({
  ...jest.requireActual("@vsolve/api-client"),
  isApiRequestError: (error: unknown) => (error as { api?: boolean } | null)?.api === true,
}));
jest.mock("@/features/account/queries", () => ({
  useCustomerProfile: () => ({
    isError: false,
    data: { full_name: "Priya Sharma", display_name: "Priya", phone_number: "+919123456780" },
  }),
}));
jest.mock("../queries", () => ({
  useFareQuotes: () => mockQuotes,
  useAvailability: () => mockRules,
  bookParcel: (...args: unknown[]) => mockBook(...args),
  findOpenRide: () => mockFindOpenRide(),
}));

const QUOTES = [
  { id: "q-bike", vehicle_type: "BIKE", fare_paise: 5100, max_weight_grams: 10_000, size_label: "40 x 30 x 20 cm", distance_m: 4200, duration_s: 900 },
  { id: "q-auto", vehicle_type: "AUTO", fare_paise: 8100, max_weight_grams: 50_000, size_label: "1.3 x 3.5 x 3.3 ft", distance_m: 4200, duration_s: 900 },
];
const AVAILABILITY = {
  parcel: [
    { vehicle_type: "BIKE", max_weight_grams: 10_000, size_label: "40 x 30 x 20 cm" },
    { vehicle_type: "AUTO", max_weight_grams: 50_000, size_label: "1.3 x 3.5 x 3.3 ft" },
  ],
  parcel_rules: { value_cap_paise: 500_000, prohibited_items: ["Alcohol", "Live animals"] },
};
const RECEIVER: ParcelEnd = { ...emptyEnd("drop"), name: "Asha Rao", phone: "9876543210", building: "Green Villas" };
const CONFIRM = "Confirm parcel · ₹51";

/** Fills the drop end as if the details screen had been used. */
function Seed({ end }: { end: ParcelEnd }) {
  const { setEnd } = useParcelDraft();
  useEffect(() => setEnd("drop", end), [end, setEnd]);
  return null;
}

async function renderReview(end?: ParcelEnd) {
  const { QueryClient, QueryClientProvider } = jest.requireActual("@tanstack/react-query");
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ParcelDraftProvider>
        {end ? <Seed end={end} /> : null}
        <ParcelReviewScreen />
      </ParcelDraftProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  for (const fn of [mockPush, mockBack, mockReplace, mockDismissTo, mockBook, mockFindOpenRide, mockQuoteRefetch, mockRulesRefetch]) {
    fn.mockReset();
  }
  mockCanGoBack = true;
  mockQuotes = { isPending: false, isError: false, refetch: mockQuoteRefetch, data: { quotes: QUOTES } };
  mockRules = { isPending: false, isError: false, refetch: mockRulesRefetch, data: AVAILABILITY };
});

describe("what Review shows", () => {
  it("starts as sending, the booker as the sender and the receiver still to add", async () => {
    const view = await renderReview();

    expect(view.getByLabelText("I'm sending").props.accessibilityState.selected).toBe(true);
    expect(view.getByText("Trip details")).toBeTruthy();
    // Each end: who and where to meet, the address, then the saved contact.
    expect(view.getByText("Sender · At curb")).toBeTruthy();
    expect(view.getByText("Gachibowli Stadium")).toBeTruthy();
    expect(view.getByText("Priya Sharma · +91 9123456780")).toBeTruthy();
    expect(view.getByText("Receiver · At door")).toBeTruthy();
    expect(view.getByText("Hitec City")).toBeTruthy();
    expect(view.getByText("Edit")).toBeTruthy(); // the booker's own end is already complete
    expect(view.getByText("Add")).toBeTruthy();
    expect(view.getByLabelText("Edit sender details. At curb, Gachibowli Stadium, Priya Sharma, +91 9123456780")).toBeTruthy();
    expect(view.getByLabelText("Add receiver details. At door, Hitec City")).toBeTruthy();
  });

  it("lists the building, unit and note for the captain under the address", async () => {
    const view = await renderReview({ ...RECEIVER, unit: "2nd floor", instructions: "Ring twice" });

    expect(view.getByText("Asha Rao · +91 9876543210")).toBeTruthy();
    expect(view.getByText("Green Villas · 2nd floor · Ring twice")).toBeTruthy();
    expect(view.getAllByText("Edit")).toHaveLength(2);
  });

  it("shows the chosen vehicle with its limits, and the row goes back to change it", async () => {
    const view = await renderReview();

    expect(view.getByText("Bike")).toBeTruthy();
    expect(view.getByText("Up to 10 kg · 40 x 30 x 20 cm")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Change vehicle. Bike, Up to 10 kg · 40 x 30 x 20 cm"));
    expect(mockBack).toHaveBeenCalled();
  });

  it("opened by its address, with no vehicles before it, the row opens them for this trip", async () => {
    mockCanGoBack = false;
    const view = await renderReview();

    await fireEvent.press(view.getByLabelText("Change vehicle. Bike, Up to 10 kg · 40 x 30 x 20 cm"));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/rides/parcel/choose",
      params: {
        pickupLat: "17.440000",
        pickupLng: "78.350000",
        pickupLabel: "Gachibowli Stadium",
        dropLat: "17.450000",
        dropLng: "78.380000",
        dropLabel: "Hitec City",
      },
    });
  });

  it("goes back to the parcel search to edit the route, with the pickup", async () => {
    const view = await renderReview();

    await fireEvent.press(view.getByText("Edit route"));

    expect(mockDismissTo).toHaveBeenCalledWith({
      pathname: "/rides/parcel",
      params: { pickupLat: "17.440000", pickupLng: "78.350000", pickupLabel: "Gachibowli Stadium" },
    });
  });

  it("says who pays and where, with the server's fare beside it, and Sender is the start", async () => {
    const view = await renderReview();

    expect(view.getByText("Who pays?")).toBeTruthy();
    expect(view.getByText("₹51")).toBeTruthy();
    expect(view.getByLabelText("Sender").props.accessibilityState.selected).toBe(true);
    expect(view.getByText("Sender pays at pickup · Cash or UPI")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("Receiver"));
    expect(view.getByText("Receiver pays at drop · Cash or UPI")).toBeTruthy();
  });

  it("has the delivery PIN on by default, and says what turning it off means", async () => {
    const view = await renderReview();

    expect(view.getByLabelText("Delivery PIN").props.value).toBe(true);
    expect(view.getByText("Receiver confirms with a 4-digit PIN")).toBeTruthy();
    await fireEvent(view.getByLabelText("Delivery PIN"), "valueChange", false);
    expect(view.getByText("No PIN needed at delivery")).toBeTruthy();
  });

  it("sums up the guidelines with the server's value limit, and says which details are missing", async () => {
    const view = await renderReview();

    expect(view.getByText("Value limit ₹5,000 · Prohibited items")).toBeTruthy();
    expect(view.getByText("Add receiver details to continue.")).toBeTruthy();
    expect(view.queryByRole("checkbox")).toBeNull(); // there is no tick box (D6)
  });

  it("says what confirming means once both contacts are in", async () => {
    const view = await renderReview(RECEIVER);

    expect(
      await view.findByText(
        "By confirming, you agree your package follows the guidelines and contains no prohibited items. Items are not insured.",
      ),
    ).toBeTruthy();
    expect(view.queryByText(/details to continue\.$/)).toBeNull();
  });

  it("opens the server's guidelines, with the prohibited items a tap away", async () => {
    const view = await renderReview();

    await fireEvent.press(view.getByText("Package guidelines"));

    expect(view.getByText("Up to 50 kg · 1.3 x 3.5 x 3.3 ft")).toBeTruthy();
    expect(
      view.getByText("Seal the package securely and have it ready at pickup. Its value must be ₹5,000 or less."),
    ).toBeTruthy();
    expect(view.queryByText("• Alcohol")).toBeNull();
    await fireEvent.press(view.getByText("Prohibited items"));
    expect(view.getByText("• Alcohol")).toBeTruthy();
    expect(view.getByText("• Live animals")).toBeTruthy();
  });

  it("says so, and offers a retry, when the guidelines cannot be loaded", async () => {
    mockRules = { isPending: false, isError: true, error: new Error("offline"), refetch: mockRulesRefetch, data: undefined };
    const view = await renderReview();

    expect(view.getByText("Prohibited items")).toBeTruthy(); // no value limit without the server
    await fireEvent.press(view.getByText("Package guidelines"));
    expect(view.getByText("Package rules unavailable")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));

    expect(mockRulesRefetch).toHaveBeenCalled();
  });

  it("says when no parcel vehicle serves the pickup, and still lists the rules", async () => {
    mockRules = { isPending: false, isError: false, refetch: mockRulesRefetch, data: { ...AVAILABILITY, parcel: [] } };
    const view = await renderReview();

    await fireEvent.press(view.getByText("Package guidelines"));

    expect(view.getByText("No parcel vehicles are available at this pickup.")).toBeTruthy();
    expect(
      view.getByText("Seal the package securely and have it ready at pickup. Its value must be ₹5,000 or less."),
    ).toBeTruthy();
  });
});

describe("sending or receiving, and who pays (D7, D9)", () => {
  it("moves the booker's details to the drop when receiving, and the payer follows", async () => {
    const view = await renderReview();

    await fireEvent.press(view.getByLabelText("I'm receiving"));

    expect(view.getByLabelText(/^Add sender details\. At curb, Gachibowli Stadium$/)).toBeTruthy(); // now to fill in
    expect(view.getByLabelText(/^Edit receiver details\. At door, Hitec City, Priya Sharma, \+91 9123456780$/)).toBeTruthy();
    expect(view.getByText("Receiver pays at drop · Cash or UPI")).toBeTruthy();
    expect(view.getByText("Add sender details to continue.")).toBeTruthy();
  });

  it("keeps the payer the booker chose, whatever they toggle after", async () => {
    const view = await renderReview();

    await fireEvent.press(view.getByLabelText("Receiver"));
    await fireEvent.press(view.getByLabelText("I'm receiving"));
    await fireEvent.press(view.getByLabelText("I'm sending"));

    expect(view.getByText("Receiver pays at drop · Cash or UPI")).toBeTruthy();
  });

  it("opens the details screen for the end that was tapped", async () => {
    const view = await renderReview();

    await fireEvent.press(view.getByText("Add"));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: "/rides/parcel/contact",
      params: { side: "drop", address: "Hitec City" },
    });

    await fireEvent.press(view.getByText("Gachibowli Stadium"));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: "/rides/parcel/contact",
      params: { side: "pickup", address: "Gachibowli Stadium" },
    });
  });
});

describe("Confirm (D8)", () => {
  it("carries the fare and stays off until both ends have a name and phone", async () => {
    const view = await renderReview();

    expect(view.getByText(CONFIRM)).toBeTruthy();
    await fireEvent.press(view.getByText(CONFIRM));
    expect(mockBook).not.toHaveBeenCalled();
  });

  it("books the parcel with both ends and every choice, then opens the tracking screen", async () => {
    mockBook.mockResolvedValue({ id: "ride-1" });
    const view = await renderReview(RECEIVER);

    await fireEvent.press(view.getByLabelText("Receiver"));
    await fireEvent(view.getByLabelText("Delivery PIN"), "valueChange", false);
    await fireEvent.press(view.getByText(CONFIRM));

    await waitFor(() => expect(mockBook).toHaveBeenCalled());
    const [quoteId, parcel] = mockBook.mock.calls[0] as [string, Record<string, unknown>];
    expect(quoteId).toBe("q-bike");
    expect(parcel).toMatchObject({
      mode: "SEND",
      payer: "RECEIVER",
      pin_required: false,
      pickup: { name: "Priya Sharma", phone: "9123456780", meet_at: "CURB" },
      drop: { name: "Asha Rao", phone: "9876543210", building: "Green Villas", meet_at: "DOOR" },
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/rides/ride/ride-1"));
  });

  it("asks for fresh prices when the quote has expired", async () => {
    mockBook.mockRejectedValue(new MockApiError("quote_expired"));
    const view = await renderReview(RECEIVER);

    await fireEvent.press(view.getByText(CONFIRM));

    expect(await view.findByText("The price changed. Check the new price and confirm again.")).toBeTruthy();
    expect(mockQuoteRefetch).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("takes the customer to the parcel already going", async () => {
    mockBook.mockRejectedValue(new MockApiError("ride_already_open"));
    mockFindOpenRide.mockResolvedValue("ride-9");
    const view = await renderReview(RECEIVER);

    await fireEvent.press(view.getByText(CONFIRM));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/rides/ride/ride-9"));
  });

  it("shows an honest message for any other refusal, never a blank one", async () => {
    mockBook.mockRejectedValue(new MockApiError("parcel_details_required", "Add a name and phone number for the pickup and the drop."));
    const view = await renderReview(RECEIVER);

    await fireEvent.press(view.getByText(CONFIRM));

    // The app's own wording for the error, from describeError, is what the customer sees.
    expect(await view.findByRole("alert")).toBeTruthy();
    expect(view.queryByText(CONFIRM)).toBeTruthy();
  });
});

describe("when the prices cannot be shown", () => {
  it("shows a loading state, an error with a retry, and a missing vehicle", async () => {
    mockQuotes = { isPending: true, isError: false, refetch: mockQuoteRefetch, data: undefined };
    expect((await renderReview()).getByText("Getting prices…")).toBeTruthy();

    mockQuotes = { isPending: false, isError: true, error: new Error("offline"), refetch: mockQuoteRefetch, data: undefined };
    const failed = await renderReview();
    expect(failed.getByText("Price unavailable")).toBeTruthy();
    await fireEvent.press(failed.getByText("Refresh price"));
    expect(mockQuoteRefetch).toHaveBeenCalled();

    mockQuotes = { isPending: false, isError: false, refetch: mockQuoteRefetch, data: { quotes: [QUOTES[1]] } };
    const missing = await renderReview();
    expect(missing.getByText("This vehicle isn't available for this trip. Go back and choose another.")).toBeTruthy();
    await fireEvent.press(missing.getByText("Choose another"));
    expect(mockBack).toHaveBeenCalled();
  });
});
