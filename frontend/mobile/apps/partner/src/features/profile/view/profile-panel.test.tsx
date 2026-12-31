import { fireEvent, render, screen } from "@testing-library/react-native";

import { ProfilePanel } from "./profile-panel";

const mockPush = jest.fn();
const mockProfile = jest.fn();
const mockMutate = jest.fn();
const mockOpenCall = jest.fn();

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: ({ children }: { children: unknown }) => children }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("@/features/earnings/view/payout-account-card", () => ({ BANK_ACCOUNT_ROUTE: "/money/bank-account" }));
jest.mock("@/features/support/contact", () => ({
  PARTNER_SUPPORT_PHONE_DISPLAY: "+91 879 056 4634",
  PARTNER_SUPPORT_HOURS_KEY: "workspaces.support.hours",
  openSupportCall: () => mockOpenCall(),
}));
jest.mock("../queries", () => ({
  isNoProfileYet: (error: { status?: number }) => error?.status === 404,
  usePartnerProfile: () => mockProfile(),
  useUpdatePartnerProfile: () => ({ mutate: mockMutate, isPending: false, isError: false }),
}));
// An approved Services partner also sees their starting point, distance and bio.
jest.mock("../../application/queries", () => ({
  usePartnerApplication: () => ({ data: { track: "SERVICES" } }),
}));

const skills = ["AC repair", "AC installation", "Refrigerator service", "Deep cleaning", "Facial", "Plumbing", "Wifi setup", "Carpentry", "Hair spa", "Sofa cleaning", "Geyser repair", "Painting", "Termite control"];
const profile = {
  id: "p1",
  display_name: "Ravi Kumar",
  phone_number: "+919999900000",
  biography: "",
  experience_years: 6,
  approval_status: "APPROVED",
  skills,
  service_areas: ["Madhapur", "Gachibowli"],
  member_since: "2024-03-05T10:00:00Z",
  has_payout_account: true,
  default_location_text: "Madhapur, Hyderabad",
  instant_paused_until: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockProfile.mockReturnValue({ isPending: false, isError: false, data: profile });
});

it("renders every section of the website profile", async () => {
  await render(<ProfilePanel />);
  expect(screen.getByText("Back to Account")).toBeTruthy();
  expect(screen.getAllByText("Verified Partner").length).toBeGreaterThan(0);
  expect(screen.getByText("Ravi Kumar")).toBeTruthy();
  expect(screen.getByText("+919999900000")).toBeTruthy();
  expect(screen.getByText("Primary ID")).toBeTruthy();
  expect(screen.getAllByText("AC repair").length).toBeGreaterThan(0);
  // The hero chip and the experience card both use the website's shared experience label.
  expect(screen.getAllByText("6 years")).toHaveLength(2);
  expect(screen.getByText("Edit starting point, distance and bio")).toBeTruthy();
  expect(screen.getByText("You can take jobs")).toBeTruthy();
  expect(screen.getByText("05/03/2024")).toBeTruthy();
  expect(screen.getByText("Linked & Ready")).toBeTruthy();
  expect(screen.getByText("Madhapur, Hyderabad")).toBeTruthy();
  expect(screen.getByText("Where you work")).toBeTruthy();
  expect(screen.getByText("Partner Helpline & Updates")).toBeTruthy();
  expect(screen.getByText(/\+91 879 056 4634/)).toBeTruthy();
  // The name is fixed: the screen offers no way to change it.
  expect(screen.queryByText("Change your name")).toBeNull();
});

it("leaves out the home-services parts for somebody who only shares rides", async () => {
  await render(<ProfilePanel sharing />);
  expect(screen.getByText("Ravi Kumar")).toBeTruthy();
  for (const text of ["Edit starting point, distance and bio", "You can take jobs", "Where you work", "AC installation", "Madhapur, Hyderabad"]) {
    expect(screen.queryByText(text)).toBeNull();
  }
  await fireEvent.press(screen.getByText("Open Money"));
  expect(mockPush).toHaveBeenCalledWith("/shared-rides/earnings");
});

it("filters and paginates skills the way the website does", async () => {
  await render(<ProfilePanel />);
  expect(screen.getByText("Showing 1–12 of 13 skills")).toBeTruthy();
  expect(screen.queryByText("Termite control")).toBeNull();
  await fireEvent.press(screen.getByLabelText("Next page"));
  expect(screen.getByText("Showing 13–13 of 13 skills")).toBeTruthy();
  expect(screen.getByText("Termite control")).toBeTruthy();
  await fireEvent.changeText(screen.getByPlaceholderText(/Filter skills or services/), "zzz");
  expect(screen.getByText("No skills matching “zzz”")).toBeTruthy();
  await fireEvent.press(screen.getByText("Clear all filters"));
  expect(screen.getByText("Showing 1–12 of 13 skills")).toBeTruthy();
});

it("opens the location editor and saves only default_location_text", async () => {
  await render(<ProfilePanel />);
  await fireEvent.press(screen.getByText("Edit"));
  const input = screen.getByDisplayValue("Madhapur, Hyderabad");
  await fireEvent.changeText(input, "Kondapur, Hyderabad");
  await fireEvent.press(screen.getByText("Save"));
  expect(mockMutate).toHaveBeenCalledWith({ default_location_text: "Kondapur, Hyderabad" }, expect.anything());
});

it("links to the application, Money and the bank form, and calls support", async () => {
  mockProfile.mockReturnValue({ isPending: false, isError: false, data: { ...profile, approval_status: "CHANGES_REQUIRED", has_payout_account: false } });
  await render(<ProfilePanel />);
  expect(screen.getByText("We need something from you")).toBeTruthy();
  expect(screen.getByText("Action Needed: Bank Account Missing")).toBeTruthy();
  await fireEvent.press(screen.getByText("View Application"));
  expect(mockPush).toHaveBeenCalledWith("/me/documents");
  await fireEvent.press(screen.getByText("Add bank account"));
  expect(mockPush).toHaveBeenCalledWith("/money/bank-account");
  await fireEvent.press(screen.getByText("My bookings"));
  expect(mockPush).toHaveBeenCalledWith("/work/all");
  await fireEvent.press(screen.getByText("Back to Account"));
  expect(mockPush).toHaveBeenCalledWith("/me");
  await fireEvent.press(screen.getAllByText("Call Support")[1]);
  expect(mockOpenCall).toHaveBeenCalled();
});

it("shows a loading state without invented values", async () => {
  mockProfile.mockReturnValue({ isPending: true });
  await render(<ProfilePanel />);
  expect(screen.queryByText("Not added yet")).toBeNull();
  expect(screen.queryByText("Ravi Kumar")).toBeNull();
});

it("offers a retry after a load failure and an application link when there is no profile", async () => {
  const refetch = jest.fn();
  mockProfile.mockReturnValue({ isPending: false, isError: true, error: new Error("boom"), refetch });
  const { unmount } = await render(<ProfilePanel />);
  await fireEvent.press(screen.getByText("Try again"));
  expect(refetch).toHaveBeenCalled();
  await unmount();

  mockProfile.mockReturnValue({ isPending: false, isError: true, error: { status: 404 }, refetch });
  await render(<ProfilePanel />);
  await fireEvent.press(screen.getByText("Open my application"));
  expect(mockPush).toHaveBeenCalledWith("/apply");
});
