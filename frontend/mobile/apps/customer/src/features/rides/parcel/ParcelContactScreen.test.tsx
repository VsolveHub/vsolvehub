import { fireEvent, render } from "@testing-library/react-native";
import { Text } from "@vsolve/mobile-ui";
import { useEffect } from "react";

import { ParcelDraftProvider, useParcelDraft } from "./draft";
import { ParcelContactScreen } from "./ParcelContactScreen";

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
const mockTitles: string[] = [];
let mockParams: Record<string, string>;
let mockSaved: unknown;

jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack, canGoBack: () => mockCanGoBack, replace: mockReplace }),
  useLocalSearchParams: () => mockParams,
  Stack: {
    Screen: ({ options }: { options: { headerTitle: string } }) => {
      mockTitles.push(options.headerTitle);
      return null;
    },
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/account/queries", () => ({
  useCustomerProfile: () => ({
    isError: false,
    data: { full_name: "Priya Sharma", display_name: "Priya", phone_number: "+919123456780" },
  }),
}));

/** Shows what the draft holds, so a test can see what Save and continue stored. */
function Probe() {
  const { draft } = useParcelDraft();
  useEffect(() => {
    mockSaved = draft;
  });
  return <Text>draft</Text>;
}

async function renderContact() {
  return render(
    <ParcelDraftProvider>
      <Probe />
      <ParcelContactScreen />
    </ParcelDraftProvider>,
  );
}

beforeEach(() => {
  mockBack.mockClear();
  mockReplace.mockClear();
  mockCanGoBack = true;
  mockTitles.length = 0;
  mockParams = { side: "drop", address: "Hitec City" };
  mockSaved = null;
});

describe("the heading and the address", () => {
  it("is the receiver's page at the drop, with the delivery address", async () => {
    const view = await renderContact();

    expect(mockTitles.at(-1)).toBe("Receiver details");
    expect(view.getByText("Contact")).toBeTruthy();
    expect(view.getByText("Delivery address")).toBeTruthy();
    expect(view.getByText("Hitec City")).toBeTruthy();
    expect(view.getByText("Where to meet")).toBeTruthy();
  });

  it("asks who is sending at the pickup, with the booker already filled in", async () => {
    mockParams = { side: "pickup", address: "Gachibowli Stadium" };
    const view = await renderContact();

    expect(mockTitles.at(-1)).toBe("Sender details");
    expect(view.getByText("Pickup address")).toBeTruthy();
    expect(view.getByLabelText("Full name").props.placeholder).toBe("Sender's name");
    expect(view.getByLabelText("Full name").props.value).toBe("Priya Sharma");
    expect(view.getByLabelText("Mobile number").props.value).toBe("9123456780");
    expect(view.getByText("+91")).toBeTruthy(); // inside the mobile number field
  });

  it("marks the building, unit and instructions optional, and not the name or number", async () => {
    const view = await renderContact();

    expect(view.getByLabelText("Building or store").props.placeholder).toBe("Optional");
    expect(view.getByLabelText("Unit or floor").props.placeholder).toBe("Optional");
    expect(view.getByLabelText("Instructions for captain").props.placeholder).toBe(
      "Gate number, landmark or directions (optional)",
    );
    expect(view.getByLabelText("Full name").props.placeholder).toBe("Receiver's name");
    expect(view.getByLabelText("Mobile number").props.placeholder).toBe("10-digit number");
  });
});

describe("Save and continue (D8)", () => {
  it("needs a name and a 10-digit phone", async () => {
    const view = await renderContact();
    await fireEvent.press(view.getByText("Save and continue"));
    expect(mockBack).not.toHaveBeenCalled(); // empty

    await fireEvent.changeText(view.getByLabelText("Full name"), "Asha Rao");
    await fireEvent.press(view.getByText("Save and continue"));
    expect(mockBack).not.toHaveBeenCalled(); // no phone yet

    await fireEvent.changeText(view.getByLabelText("Mobile number"), "98765");
    await fireEvent.press(view.getByText("Save and continue"));
    expect(mockBack).not.toHaveBeenCalled(); // too short
  });

  it("says what is wrong with a short phone, and keeps only digits", async () => {
    const view = await renderContact();

    await fireEvent.changeText(view.getByLabelText("Mobile number"), "98a76 5");

    expect(view.getByLabelText("Mobile number").props.value).toBe("98765");
    expect(view.getByText("Enter a 10-digit number starting with 6, 7, 8 or 9.")).toBeTruthy();
  });

  it("never lets the phone run past 10 digits", async () => {
    const view = await renderContact();

    await fireEvent.changeText(view.getByLabelText("Mobile number"), "987654321012345");

    expect(view.getByLabelText("Mobile number").props.value).toBe("9876543210");
  });

  it("saves everything, trimmed, into the draft and goes back to Review", async () => {
    const view = await renderContact();

    await fireEvent.changeText(view.getByLabelText("Full name"), "  Asha Rao ");
    await fireEvent.changeText(view.getByLabelText("Mobile number"), "9876543210");
    await fireEvent.changeText(view.getByLabelText("Building or store"), " Green Villas ");
    await fireEvent.changeText(view.getByLabelText("Unit or floor"), "2nd floor");
    await fireEvent.press(view.getByLabelText("At curb"));
    await fireEvent.changeText(view.getByLabelText("Instructions for captain"), " Ring twice ");
    await fireEvent.press(view.getByText("Save and continue"));

    expect(mockBack).toHaveBeenCalled();
    expect((mockSaved as { drop: unknown }).drop).toEqual({
      name: "Asha Rao",
      phone: "9876543210",
      building: "Green Villas",
      unit: "2nd floor",
      meet_at: "CURB",
      instructions: "Ring twice",
    });
  });

  it("opened by its address, with no Review before it, saves and opens the parcel search", async () => {
    mockCanGoBack = false;
    const view = await renderContact();

    await fireEvent.changeText(view.getByLabelText("Full name"), "Asha Rao");
    await fireEvent.changeText(view.getByLabelText("Mobile number"), "9876543210");
    await fireEvent.press(view.getByText("Save and continue"));

    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/rides/parcel");
    expect((mockSaved as { drop: { name: string } }).drop.name).toBe("Asha Rao");
  });

  it("starts the drop meeting at the door, and the pickup at the curb", async () => {
    const drop = await renderContact();
    expect(drop.getByLabelText("At door").props.accessibilityState.selected).toBe(true);

    mockParams = { side: "pickup" };
    const pickup = await renderContact();
    expect(pickup.getByLabelText("At curb").props.accessibilityState.selected).toBe(true);
  });

  it("stops the instructions at 120 characters and counts them", async () => {
    const view = await renderContact();

    expect(view.getByLabelText("Instructions for captain").props.maxLength).toBe(120);
    expect(view.getByText("0/120")).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText("Instructions for captain"), "Ring twice");

    expect(view.getByText("10/120")).toBeTruthy();
  });
});
